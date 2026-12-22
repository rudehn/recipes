"""A send covers meals, not a trip (ADR 15), read through the grocery list.

Sends are written straight to the database, as the cart would leave them, so
what is under test is how the list reads them against the plan: which lines
are sent, what is still to get, and what a change to the plan does to what was
sent for it. `test_coverage.py` holds the rules on plain values.
"""

import uuid
from datetime import date, datetime, timedelta

from sqlalchemy import update
from test_meal_plan_and_grocery import grocery, make_recipe, plan
from test_repeats import change_from, move, ok, remove, start_repeat, stop

from app.db import session_factory
from app.models import (
    CartSend,
    CartSentLine,
    CartSentUse,
    MealPlanEntry,
    PantryItem,
)

LB = 453.59237
MON = date(2026, 10, 19)
NEXT_MON = MON + timedelta(days=7)
AT = datetime(2026, 10, 18, 12, 0)


def day(n: int) -> str:
    return (MON + timedelta(days=n)).isoformat()


def week(start: int = 0) -> dict[str, str]:
    return {"start": day(start), "end": day(start + 6)}


async def chicken(client, quantity=1, name="Chicken") -> int:
    recipe = await make_recipe(
        client, "Roast", [{"name": name, "quantity": quantity, "unit": "lb"}]
    )
    return recipe["id"]


async def sent(
    uses: list[tuple[str, int, int, float | None, str | None]],
    *,
    key="chicken",
    start=-3,
    end=-1,
    state="sent",
    spare_lb=0.0,
    received=True,
    at=AT,
    uses_for_line=True,
) -> int:
    """A send of one line, for `uses` as (meal key, day, recipe, amount, unit)."""
    async with session_factory() as session:
        row = CartSentLine(
            key=key,
            upc="0001",
            description="Kroger Chicken",
            quantity=2,
            received=received,
            spare_dimension="weight" if spare_lb else None,
            spare_base=spare_lb * LB if spare_lb else None,
            uses=[
                CartSentUse(
                    meal_key=meal, plan_date=MON + timedelta(days=n), recipe_id=recipe,
                    quantity=quantity, unit=unit,
                )
                for meal, n, recipe, quantity, unit in (uses if uses_for_line else [])
            ],
        )
        session.add(
            CartSend(
                id=str(uuid.uuid4()),
                start=MON + timedelta(days=start),
                end=MON + timedelta(days=end),
                modality="PICKUP",
                state=state,
                sent_at=at,
                lines=[row],
            )
        )
        await session.commit()
        await session.refresh(row)
        return row.id


async def line_of(client, key="chicken", **range_):
    data = await grocery(client, **(range_ or {"start": day(0), "end": day(6)}))
    return next(i for i in [*data["items"], *data["in_pantry"], *data["pantry_restock"]]
                if i["key"] == key)


async def status(client, start=0, end=6, key="chicken") -> str | None:
    data = await grocery(client, start=day(start), end=day(end))
    found = [i for i in [*data["items"], *data["in_pantry"], *data["pantry_restock"]]
             if i["key"] == key]
    return found[0]["status"] if found else None


# ----------------------------------------------------------- the answer ---


async def test_a_meal_sent_for_reads_as_sent_and_says_when(client):
    recipe = await chicken(client)
    meal = (await plan(client, day(1), "dinner", recipe))["entry_id"]
    await sent([(f"e{meal}", 1, recipe, 1, "lb")])

    data = await grocery(client, **week())
    (item,) = data["items"]

    assert item["status"] == "sent"
    assert item["still"] == []
    assert item["sent"]["quantity"] == 2
    assert item["sent"]["description"] == "Kroger Chicken"
    assert item["sent"]["uncertain"] is False
    assert item["sent"]["sent_at"].startswith("2026-10-18")
    assert data["sent_at"] == item["sent"]["sent_at"]
    # What the line still needs is for the estimate and the cart, not the page.
    assert "remaining_uses" not in item
    assert "remaining" not in item


async def test_a_list_nothing_was_sent_for_has_no_sent_at(client):
    await plan(client, day(1), "dinner", await chicken(client))

    data = await grocery(client, **week())

    assert data["sent_at"] is None
    assert data["items"][0]["sent"] is None
    assert data["items"][0]["status"] == "to_buy"


async def test_servings_doubled_after_a_send_leave_half_to_buy(client):
    recipe = (
        await client.post(
            "/api/recipes",
            json={
                "title": "Roast",
                "servings": 4,
                "ingredients": [{"name": "Chicken", "quantity": 1, "unit": "lb"}],
            },
        )
    ).json()["id"]
    meal = (await plan(client, day(1), "dinner", recipe))["entry_id"]
    await sent([(f"e{meal}", 1, recipe, 1, "lb")])
    resp = await client.patch(f"/api/meal-plan/{meal}", json={"servings": 8})
    assert resp.status_code == 200, resp.text

    item = await line_of(client)

    assert item["status"] == "to_buy"
    assert item["amounts"] == ["2 lb"]
    assert item["still"] == ["1 lb"]


async def test_a_meal_with_no_amount_is_left_to_buy_when_the_other_was_sent(client):
    measured = await chicken(client)
    unmeasured = (
        await make_recipe(client, "Stew", [{"name": "Chicken", "quantity": None, "unit": None}])
    )["id"]
    one = (await plan(client, day(1), "dinner", measured))["entry_id"]
    await plan(client, day(3), "dinner", unmeasured)
    await sent([(f"e{one}", 1, measured, 1, "lb")])

    item = await line_of(client)

    assert item["status"] == "to_buy"
    assert item["still"] == ["as needed"]
    assert item["sent"] is not None


async def test_a_pending_send_holds_its_lines_and_says_it_is_uncertain(client):
    recipe = await chicken(client)
    meal = (await plan(client, day(1), "dinner", recipe))["entry_id"]
    await sent([(f"e{meal}", 1, recipe, 1, "lb")], state="pending")

    item = await line_of(client)

    assert item["status"] == "sent"
    assert item["sent"]["uncertain"] is True


async def test_a_line_that_did_not_arrive_is_to_buy_again(client):
    recipe = await chicken(client)
    meal = (await plan(client, day(1), "dinner", recipe))["entry_id"]
    await sent([(f"e{meal}", 1, recipe, 1, "lb")], received=False)

    assert await status(client) == "to_buy"


async def test_have_wins_over_sent(client):
    recipe = await chicken(client)
    meal = (await plan(client, day(1), "dinner", recipe))["entry_id"]
    await sent([(f"e{meal}", 1, recipe, 1, "lb")])
    resp = await client.post(
        "/api/grocery-list/mark", json={"key": "chicken", "status": "have", **week()}
    )
    assert resp.status_code == 204

    assert await status(client) == "have"


# ---------------------------------------------------------- review focus ---


async def test_shopping_on_friday_for_next_week_leaves_this_weekend_to_buy(client):
    recipe = await chicken(client)
    await plan(client, day(5), "dinner", recipe)
    next_tuesday = (await plan(client, day(8), "dinner", recipe))["entry_id"]
    # Friday's send, for next week's list.
    await sent([(f"e{next_tuesday}", 8, recipe, 1, "lb")], start=7, end=13, at=AT)

    assert await status(client, 0, 6) == "to_buy"
    assert await status(client, 7, 13) == "sent"
    # And the weekend's own list, which includes Friday's days, is the same.
    assert await status(client, 4, 6) == "to_buy"


async def test_a_send_for_this_weekend_does_not_cover_next_weeks_chicken(client):
    recipe = await chicken(client)
    weekend = (await plan(client, day(5), "dinner", recipe))["entry_id"]
    await plan(client, day(8), "dinner", recipe)
    await sent([(f"e{weekend}", 5, recipe, 1, "lb")], start=0, end=6)

    assert await status(client, 0, 6) == "sent"
    assert await status(client, 7, 13) == "to_buy"


async def test_a_list_across_a_monday_orders_nothing_twice_from_either_week(client):
    recipe = await chicken(client)
    sunday = (await plan(client, day(6), "dinner", recipe))["entry_id"]
    monday = (await plan(client, day(7), "dinner", recipe))["entry_id"]
    await sent(
        [(f"e{sunday}", 6, recipe, 1, "lb"), (f"e{monday}", 7, recipe, 1, "lb")],
        start=4,
        end=8,
    )

    assert await status(client, 0, 6) == "sent"
    assert await status(client, 7, 13) == "sent"
    assert await status(client, 4, 8) == "sent"


# -------------------------------------------------- what the plan changes ---


async def test_a_meal_moved_to_another_day_keeps_what_was_sent_for_it(client):
    recipe = await chicken(client)
    meal = (await plan(client, day(1), "dinner", recipe))["entry_id"]
    await sent([(f"e{meal}", 1, recipe, 1, "lb")])

    resp = await client.patch(f"/api/meal-plan/{meal}", json={"plan_date": day(3)})
    assert resp.status_code == 200, resp.text

    assert await status(client) == "sent"


async def test_a_meal_moved_into_the_list_from_a_far_week_keeps_it_too(client):
    recipe = await chicken(client)
    meal = (await plan(client, day(30), "dinner", recipe))["entry_id"]
    await sent([(f"e{meal}", 30, recipe, 1, "lb")])

    await client.patch(f"/api/meal-plan/{meal}", json={"plan_date": day(2)})

    assert await status(client) == "sent"


async def test_a_one_off_that_moved_out_of_sight_lends_its_food_to_nobody(client):
    """It still exists, so what was sent is its own wherever it went."""
    recipe = await chicken(client)
    away = (await plan(client, day(1), "dinner", recipe))["entry_id"]
    await plan(client, day(2), "dinner", recipe)
    await sent([(f"e{away}", 1, recipe, 1, "lb")])
    async with session_factory() as session:
        await session.execute(
            update(MealPlanEntry)
            .where(MealPlanEntry.id == away)
            .values(plan_date=MON + timedelta(days=60))
        )
        await session.commit()

    assert await status(client) == "to_buy"


async def _later_id(client, recipe) -> int:
    """A meal planned after another, so that taking it off leaves its id unused
    even on SQLite, which hands the id of a deleted last row out again."""
    meal = (await plan(client, day(1), "dinner", recipe))["entry_id"]
    await plan(client, day(20), "dinner", recipe)
    return meal


async def test_a_meal_taken_off_and_planned_again_within_seven_days_is_covered(client):
    recipe = await chicken(client)
    meal = await _later_id(client, recipe)
    await sent([(f"e{meal}", 1, recipe, 1, "lb")])
    assert (await client.delete(f"/api/meal-plan/{meal}")).status_code == 204
    await plan(client, day(1 + 7), "dinner", recipe)

    assert await status(client, 7, 13) == "sent"


async def test_a_meal_planned_again_after_eight_days_is_not(client):
    recipe = await chicken(client)
    meal = await _later_id(client, recipe)
    await sent([(f"e{meal}", 1, recipe, 1, "lb")])
    assert (await client.delete(f"/api/meal-plan/{meal}")).status_code == 204
    await plan(client, day(1 + 8), "dinner", recipe)

    assert await status(client, 7, 13) == "to_buy"


async def repeated(client, quantity=1):
    """Chicken every day from Monday 26 Oct, and the repeat's id."""
    recipe = await chicken(client, quantity)
    entry = await plan(client, day(7), "dinner", recipe)
    resp = await start_repeat(client, entry["entry_id"], [0, 1, 2, 3, 4, 5, 6], "2026-10-21")
    assert resp.status_code == 201, resp.text
    return recipe, resp.json()["id"]


async def test_a_repeats_day_is_covered_whether_or_not_it_has_a_row(client):
    recipe, rid = await repeated(client)
    await sent([(f"r{rid}-{day(9)}", 9, recipe, 1, "lb")])

    data = await grocery(client, start=day(9), end=day(9))

    assert data["items"][0]["status"] == "sent"
    # The next day is a different meal.
    assert await status(client, 10, 10) == "to_buy"


async def test_a_repeats_day_stays_covered_once_it_is_changed_on_its_own(client):
    recipe, rid = await repeated(client)
    await sent([(f"r{rid}-{day(9)}", 9, recipe, 1, "lb")])
    resp = await client.patch(
        f"/api/meal-plan/repeats/{rid}/days/{day(9)}",
        json={"scope": "day", "today": "2026-10-21", "servings": 4},
    )
    assert resp.status_code == 204, resp.text

    assert await status(client, 9, 9) == "sent"


async def test_a_repeat_changed_from_this_day_on_stays_covered(client):
    recipe, rid = await repeated(client)
    await sent([(f"r{rid}-{day(9)}", 9, recipe, 1, "lb")])
    await ok(await change_from(client, rid, day(8), servings=4))

    assert await status(client, 9, 9) == "sent"
    assert await status(client, 10, 10) == "to_buy"


async def test_a_repeats_day_moved_elsewhere_stays_covered(client):
    recipe, rid = await repeated(client)
    await sent([(f"r{rid}-{day(9)}", 9, recipe, 1, "lb")])
    await ok(await move(client, rid, day(9), day(4), "lunch"), 200)

    assert await status(client, 4, 4) == "sent"
    # And what it was is empty, not covered by something else.
    assert await status(client, 9, 9) is None


async def test_a_repeats_day_kept_as_a_one_off_stays_covered(client):
    recipe, rid = await repeated(client)
    await sent([(f"r{rid}-{day(9)}", 9, recipe, 1, "lb")])
    await ok(await stop(client, rid, day(9)), 200)

    assert await status(client, 9, 9) == "sent"
    # The repeat ended there, and nothing is sent for the days it no longer has.
    assert await status(client, 10, 10) is None


async def test_a_repeats_day_removed_and_replanned_is_covered_like_any_meal(client):
    recipe, rid = await repeated(client)
    await sent([(f"r{rid}-{day(9)}", 9, recipe, 1, "lb")])
    await ok(await remove(client, rid, day(9), "day"))
    await plan(client, day(9), "dinner", recipe)

    assert await status(client, 9, 9) == "sent"


# ---------------------------------------------------------------- spare ---


async def test_spare_covers_the_rest_of_the_week_and_not_the_next(client):
    recipe = await chicken(client)
    first = (await plan(client, day(1), "dinner", recipe))["entry_id"]
    await plan(client, day(3), "dinner", await chicken(client, 2))
    await plan(client, day(8), "dinner", await chicken(client, 2))
    await sent([(f"e{first}", 1, recipe, 1, "lb")], spare_lb=2)

    assert await status(client, 0, 6) == "sent"
    assert await status(client, 7, 13) == "to_buy"


async def test_spare_is_spent_once_across_a_week_and_a_part_of_it(client):
    recipe = await chicken(client)
    first = (await plan(client, day(0), "dinner", recipe))["entry_id"]
    wed = await chicken(client, 2)
    await plan(client, day(2), "dinner", wed)
    await plan(client, day(4), "dinner", wed)
    await sent([(f"e{first}", 0, recipe, 1, "lb")], spare_lb=2)

    whole = await line_of(client)
    friday = await line_of(client, start=day(4), end=day(6))

    # 2 lb spare covers Wednesday's 2 lb, so Friday's remains: for the whole
    # week and for the weekend alone.
    assert whole["still"] == ["2 lb"]
    assert friday["status"] == "to_buy"
    assert friday["sent"] is None
    assert friday["uses"][0]["quantity"] == 2


# ---------------------------------------------------------------- staples ---


async def staple(name="Chicken", in_stock=True):
    async with session_factory() as session:
        session.add(PantryItem(name=name, in_stock=in_stock))
        await session.commit()


async def test_an_out_of_stock_staple_is_never_covered(client):
    recipe = await chicken(client)
    meal = (await plan(client, day(1), "dinner", recipe))["entry_id"]
    await staple(in_stock=False)
    await sent([(f"e{meal}", 1, recipe, 1, "lb")])

    item = await line_of(client)

    assert item["status"] == "to_buy"
    assert item["sent"] is None


async def test_an_in_stock_staple_with_a_covering_line_is_sent(client):
    recipe = await chicken(client)
    meal = (await plan(client, day(1), "dinner", recipe))["entry_id"]
    await staple()
    await sent([(f"e{meal}", 1, recipe, 1, "lb")])
    await plan(client, day(3), "dinner", recipe)  # a second meal, not sent for

    data = await grocery(client, **week())

    # Sent, and kept among the lines as a marked staple is, not set aside.
    assert [i["status"] for i in data["items"]] == ["sent"]
    assert data["in_pantry"] == []


async def test_a_staple_with_no_meal_is_sent_by_a_line_with_no_uses(client):
    await staple("Salt")
    await sent([], key="salt", start=0, end=6, uses_for_line=False)

    data = await grocery(client, **week())

    assert [(i["key"], i["status"]) for i in data["pantry_restock"]] == [("salt", "sent")]
    assert await status(client, 7, 13, "salt") is None


async def test_an_in_stock_staple_no_send_names_is_set_aside_as_before(client):
    recipe = await chicken(client)
    await plan(client, day(1), "dinner", recipe)
    await staple()

    data = await grocery(client, **week())

    assert data["items"] == []
    assert [i["status"] for i in data["in_pantry"]] == ["to_buy"]


# ----------------------------------------------------------- old sends ---


async def test_a_line_from_before_sends_knew_their_meals_covers_the_lists_it_shares_days_with(
    client,
):
    await plan(client, day(1), "dinner", await chicken(client))
    await plan(client, day(8), "dinner", await chicken(client))
    await sent([], start=0, end=6, uses_for_line=False)

    assert await status(client, 0, 6) == "sent"
    assert await status(client, 7, 13) == "to_buy"


async def test_unmarking_a_staple_forgets_its_marks_on_other_days_too(client):
    async with session_factory() as session:
        session.add(PantryItem(name="Chicken", in_stock=True))
        await session.commit()
    recipe = await chicken(client)
    await plan(client, day(1), "dinner", recipe)
    await plan(client, day(8), "dinner", recipe)
    for status_, first in (("have", 0), ("have", 7), ("to_buy", 7)):
        resp = await client.post(
            "/api/grocery-list/mark",
            json={"key": "chicken", "status": status_, "start": day(first), "end": day(first + 6)},
        )
        assert resp.status_code == 204

    assert await status(client, 0, 6) == "to_buy"
    assert await status(client, 7, 13) == "to_buy"


async def test_spare_is_not_promised_twice_on_a_long_range(client):
    """One send for three weeks, whose spare week 0 uses up. A list for the
    last week alone must see that, though week 0 is two weeks away from it."""
    one = await chicken(client, 1)
    extra = await chicken(client, 3)
    meals = [(await plan(client, day(d), "dinner", one))["entry_id"] for d in (1, 8, 15)]
    for d in (2, 16):
        await plan(client, day(d), "dinner", extra)
    await sent(
        [(f"e{e}", d, one, 1, "lb") for e, d in zip(meals, (1, 8, 15), strict=True)],
        start=0, end=20, spare_lb=3,
    )

    whole = await line_of(client, start=day(0), end=day(20))
    last = await line_of(client, start=day(14), end=day(20))
    first = await line_of(client, start=day(0), end=day(6))

    assert first["status"] == "sent"
    assert whole["still"] == ["3 lb"]
    assert (last["status"], last["still"]) == (whole["status"], whole["still"])


async def test_a_meal_in_the_extra_weeks_that_another_send_covers_takes_no_spare(client):
    """The weeks read around a list for the spare must also read the sends that
    cover their meals, or those meals ask for spare that is not theirs to take."""
    one = await chicken(client, 1)
    extra = await chicken(client, 3)
    early, late = [(await plan(client, day(d), "dinner", one))["entry_id"] for d in (1, 29)]
    covered = (await plan(client, day(2), "dinner", extra))["entry_id"]
    await plan(client, day(30), "dinner", extra)
    await sent([(f"e{covered}", 2, extra, 3, "lb")])
    await sent(
        [(f"e{early}", 1, one, 1, "lb"), (f"e{late}", 29, one, 1, "lb")],
        start=0, end=34, spare_lb=3,
    )

    part = await line_of(client, start=day(28), end=day(34))
    whole = await line_of(client, start=day(0), end=day(34))

    assert (part["status"], part["still"]) == (whole["status"], whole["still"])
