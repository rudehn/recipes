"""What earlier sends already cover of a grocery line (ADR 15).

`services.coverage` is pure, so its rules are tried here on plain values: a
planned use is a day, a meal and an amount, and a sent line is the meals it
was for. The same questions are asked of the real list, through the API, in
`test_sends_cover_meals.py`.
"""

from datetime import date, datetime, timedelta

from app.schemas import GroceryRecipeUse
from app.services.coverage import Covered, SentLine, SentUse, cover
from app.services.kroger.units import need_of

LB = 453.59237
MON = date(2026, 10, 19)
SUN = MON + timedelta(days=6)
NEXT_MON = MON + timedelta(days=7)
SENT_AT = datetime(2026, 10, 18, 12, 0)


def day(n: int) -> date:
    """The nth day of the week of `MON`, Monday being 0."""
    return MON + timedelta(days=n)


def need(uses):
    return need_of("chicken", uses, None)


def planned(
    n: int, quantity: float | None = 1, unit: str | None = "lb", recipe: int = 1, meal: str = ""
) -> GroceryRecipeUse:
    """A use on day `n` of the week, for the meal named by its day."""
    return GroceryRecipeUse(
        recipe_id=recipe,
        recipe_title="Chicken",
        ingredient_id=n,
        quantity=quantity,
        unit=unit,
        plan_date=day(n),
        meal_key=meal or f"e{n}",
    )


def used(
    n: int, quantity: float | None = 1, unit: str | None = "lb", recipe: int = 1, meal: str = ""
):
    return SentUse(meal or f"e{n}", day(n), recipe, unit, quantity)


_ids = iter(range(1, 1000))


def line(*uses: SentUse, spare_lb: float = 0.0, pending=False, received=True, **more) -> SentLine:
    more.setdefault("send_start", MON - timedelta(days=3))
    more.setdefault("send_end", MON - timedelta(days=1))
    n = next(_ids)
    return SentLine(
        id=n,
        key="chicken",
        description="Chicken",
        quantity=1,
        sent_at=SENT_AT + timedelta(minutes=n),
        pending=pending,
        received=received,
        uses=tuple(uses),
        spare=("weight", spare_lb * LB) if spare_lb else None,
        **more,
    )


def ask(uses, sent, start=MON, end=SUN, moved=frozenset()) -> Covered:
    return cover(uses, sent, moved=moved, start=start, end=end, need_of=need)


def left(covered: Covered) -> list[tuple[int, float | None]]:
    return [((u.plan_date - MON).days, u.quantity) for u in covered.remaining]


# -------------------------------------------------------------- rule 1 ---


def test_a_sent_use_covers_the_meal_it_names():
    covered = ask([planned(1), planned(3)], [line(used(1))])

    assert left(covered) == [(3, 1)]
    assert len(covered.lines) == 1


def test_nothing_sent_leaves_every_use_to_buy_and_every_use_itself():
    uses = [planned(1), planned(3)]

    covered = ask(uses, [])

    assert covered.remaining == uses
    assert covered.lines == []


def test_chicken_sent_for_monday_does_not_cover_chicken_for_next_monday():
    covered = ask([planned(0, meal="e0"), planned(7, meal="e7")], [line(used(0, meal="e0"))],
                  start=NEXT_MON, end=NEXT_MON + timedelta(days=6))

    assert [(u.meal_key, u.quantity) for u in covered.remaining] == [("e7", 1)]
    assert covered.lines == []


def test_servings_doubled_after_a_send_leave_half_to_buy():
    covered = ask([planned(1, quantity=2)], [line(used(1, quantity=1))])

    assert left(covered) == [(1, 1)]
    assert len(covered.lines) == 1


def test_an_unmeasured_sent_use_covers_the_meal_whole():
    covered = ask([planned(1, quantity=3)], [line(used(1, quantity=None, unit=None))])

    assert left(covered) == []


def test_a_unit_the_recipe_has_changed_since_covers_the_meal_whole():
    covered = ask([planned(1, quantity=2, unit="lb")], [line(used(1, quantity=500, unit="g"))])

    assert left(covered) == []


def test_an_unmeasured_extra_meal_leaves_the_line_to_buy_at_one():
    """The sent meal is covered; the one with no amount was never sent for."""
    covered = ask(
        [planned(1), planned(3, quantity=None, unit=None)], [line(used(1))]
    )

    assert left(covered) == [(3, None)]
    assert need(covered.remaining) is None


def test_two_sends_for_one_meal_add_up():
    covered = ask(
        [planned(1, quantity=3)], [line(used(1, quantity=1)), line(used(1, quantity=2))]
    )

    assert left(covered) == []
    assert len(covered.lines) == 2


def test_a_line_that_did_not_arrive_covers_nothing():
    covered = ask([planned(1)], [line(used(1), received=False)])

    assert left(covered) == [(1, 1)]
    assert covered.lines == []


def test_a_pending_send_covers_like_a_sent_one():
    covered = ask([planned(1)], [line(used(1), pending=True)])

    assert left(covered) == []
    assert covered.lines[0].pending


# -------------------------------------------------------------- rule 2 ---


def test_a_use_whose_meal_is_gone_covers_the_nearest_meal_of_its_recipe():
    """Taken off the plan and put back a day later."""
    covered = ask([planned(3, meal="e9")], [line(used(2, meal="e8"))])

    assert left(covered) == []
    assert len(covered.lines) == 1


def test_a_replanned_meal_is_covered_within_seven_days_and_not_after_eight():
    near = ask([planned(5, meal="e9")], [line(used(5 - 7, meal="e8"))])
    far = ask([planned(5, meal="e9")], [line(used(5 - 8, meal="e8"))])

    assert left(near) == []
    assert left(far) == [(5, 1)]


def test_an_orphan_covers_one_meal_once():
    covered = ask(
        [planned(2, meal="e8"), planned(3, meal="e9")], [line(used(1, meal="e7"))]
    )

    # The nearer of the two.
    assert left(covered) == [(3, 1)]


def test_an_orphan_does_not_cover_another_recipes_meal():
    covered = ask(
        [planned(2, recipe=2)], [line(used(1, quantity=None, unit=None, meal="e7", recipe=1))]
    )

    assert left(covered) == [(2, 1)]


def test_an_orphan_covers_only_the_amount_it_was_sent_for():
    covered = ask([planned(2, quantity=3, meal="e9")], [line(used(2, quantity=1, meal="e8"))])

    assert left(covered) == [(2, 2)]


def test_a_meal_that_moved_far_away_is_not_an_orphan():
    """It still exists, so its food is its own and is nobody else's."""
    covered = ask(
        [planned(2, meal="e9")], [line(used(1, meal="e7"))], moved=frozenset({"e7"})
    )

    assert left(covered) == [(2, 1)]
    assert covered.lines == []


# -------------------------------------------------------------- rule 3 ---


def test_three_pounds_sent_for_one_cover_a_need_of_two_and_a_half_that_week():
    """Spare is what the packages hold beyond what the meal needed: 2 lb."""
    sent = [line(used(1, quantity=1), spare_lb=2)]

    this_week = ask([planned(1, quantity=2.5)], sent)
    next_week = ask(
        [planned(1), planned(8, quantity=2.5, meal="e8")],
        sent,
        start=NEXT_MON,
        end=NEXT_MON + timedelta(6),
    )

    assert left(this_week) == []
    assert [(u.meal_key, u.quantity) for u in next_week.remaining] == [("e8", 2.5)]
    assert next_week.lines == []


def test_spare_covers_only_what_it_holds():
    covered = ask([planned(2, quantity=3, meal="e9")], [line(used(1, meal="e8"), spare_lb=1.5)])

    # The orphan covers 1 lb, and its line's 1.5 lb of spare the rest but 0.5.
    assert left(covered) == [(2, 0.5)]


def test_spare_is_spent_once_over_the_meals_of_the_week_in_date_order():
    sent = [line(used(0), spare_lb=1)]
    meals = [planned(0, quantity=2, meal="e0"), planned(2, quantity=1, meal="e2"),
             planned(4, quantity=1, meal="e4")]

    covered = ask(meals, sent)

    # Monday's own meal needs 1 lb more than was sent and takes the spare;
    # the others find none.
    assert [(u.meal_key, u.quantity) for u in covered.remaining] == [("e2", 1), ("e4", 1)]


def test_a_list_for_part_of_the_week_agrees_with_the_whole_week():
    """Meals outside the list's days spend spare first when they come first."""
    sent = [line(used(0), spare_lb=1)]
    meals = [
        planned(0, quantity=2, meal="e0"),
        planned(2, quantity=1, meal="e2"),
        planned(4, quantity=1, meal="e4"),
    ]
    whole = ask(meals, sent)

    mid_week = ask(meals, sent, start=day(2), end=day(3))
    weekend = ask(meals, sent, start=day(4), end=SUN)

    assert [(u.meal_key, u.quantity) for u in whole.remaining] == [("e2", 1), ("e4", 1)]
    # Monday is not on either list, and still took the spare.
    assert [(u.meal_key, u.quantity) for u in mid_week.remaining] == [("e2", 1)]
    assert [(u.meal_key, u.quantity) for u in weekend.remaining] == [("e4", 1)]


def test_a_meal_outside_the_list_that_uses_its_own_sent_food_lends_nothing():
    """Its use is covered whole, and what is covered is not spare."""
    sent = [line(used(0, quantity=1), used(1, quantity=1), spare_lb=0)]
    meals = [planned(0, meal="e0"), planned(1, meal="e1"), planned(3, meal="e3")]

    covered = ask(meals, sent, start=day(3), end=SUN)

    assert [(u.meal_key, u.quantity) for u in covered.remaining] == [("e3", 1)]
    assert covered.lines == []


def test_spare_does_not_reach_a_line_with_no_use_that_week():
    sent = [line(used(8, meal="e8", recipe=2), spare_lb=5)]

    covered = ask([planned(2, quantity=2, meal="e2")], sent)

    assert left(covered) == [(2, 2)]


def test_spare_in_another_dimension_is_not_compared():
    sent = [line(used(1), spare_lb=0)]
    sent[0] = SentLine(
        **{**sent[0].__dict__, "spare": ("volume", 5000.0)}
    )

    covered = ask([planned(1, quantity=3, meal="e1"), planned(3, quantity=2, meal="e3")], sent)

    assert [(u.meal_key, u.quantity) for u in covered.remaining] == [("e1", 2), ("e3", 2)]


def test_an_orphan_that_finds_no_meal_adds_its_amount_to_its_lines_spare():
    """Sent for a meal since taken off the plan: the food is still bought, and
    another meal that week can use it."""
    sent = [line(used(0, quantity=2, meal="e7"), used(1, quantity=1, meal="e1"))]

    covered = ask([planned(1, meal="e1"), planned(4, quantity=2, meal="e4")], sent)

    assert left(covered) == []


def test_an_orphan_found_a_week_away_does_not_give_its_spare_to_this_week():
    sent = [line(used(8, quantity=2, meal="e7", recipe=2))]

    covered = ask([planned(1, quantity=2, meal="e1")], sent)

    assert left(covered) == [(1, 2)]


def test_spare_is_not_promised_to_two_weeks():
    """A line with a use in each of two weeks has one spare, not two."""
    sent = [line(used(6, meal="e6"), used(7, meal="e7"), spare_lb=1)]
    meals = [
        planned(6, meal="e6"),
        planned(7, meal="e7"),
        planned(8, quantity=1, meal="e8"),
        planned(5, quantity=1, meal="e5"),
    ]

    this_week = ask(meals, sent)
    next_week = ask(meals, sent, start=NEXT_MON, end=NEXT_MON + timedelta(6))

    assert [m.meal_key for m in this_week.remaining] == []
    assert [m.meal_key for m in next_week.remaining] == ["e8"]


# -------------------------------------------------------------- rule 4 ---


def test_a_line_with_no_uses_covers_the_key_on_lists_that_share_a_day_with_its_send():
    old = line(send_start=MON, send_end=SUN)

    shared = ask([planned(1)], [old], start=day(5), end=NEXT_MON)
    apart = ask([planned(8, meal="e8")], [old], start=NEXT_MON, end=NEXT_MON + timedelta(6))

    assert left(shared) == []
    assert len(shared.lines) == 1
    assert left(apart) == [(8, 1)]
    assert apart.lines == []


def test_a_line_with_no_uses_covers_a_key_the_list_has_no_meal_for():
    old = line(send_start=MON, send_end=SUN)

    covered = ask([], [old])

    assert covered.remaining == []
    assert covered.lines == [old]


# -------------------------------------- a second row, a merged name, a unit ---


def test_a_unit_nobody_sent_for_while_the_sent_one_is_still_planned_is_still_to_buy():
    """Two names merged, or a second row added: nothing was sent for the cups."""
    covered = ask(
        [planned(1, quantity=1, unit="lb"), planned(1, quantity=6, unit="cup")],
        [line(used(1, quantity=1, unit="lb"))],
    )

    assert left(covered) == [(1, 6)]


def test_an_orphan_comes_off_every_row_of_its_recipe_in_the_meal():
    """The recipe lists the ingredient twice: 2 lb sent covers both 1 lb rows."""
    covered = ask(
        [planned(1, meal="e9"), planned(1, meal="e9")],
        [line(used(1, quantity=2, meal="e8"))],
    )

    assert left(covered) == []


def test_an_orphan_larger_than_the_meal_is_ignored_beyond_it():
    covered = ask(
        [planned(1, meal="e9"), planned(1, meal="e9")],
        [line(used(1, quantity=5, meal="e8"))],
    )

    assert left(covered) == []


def test_an_orphan_smaller_than_the_rows_leaves_the_rest_of_them():
    covered = ask(
        [planned(1, meal="e9"), planned(1, meal="e9")],
        [line(used(1, quantity=1.5, meal="e8"))],
    )

    assert left(covered) == [(1, 0.5)]


def test_an_orphan_in_two_units_leaves_each_unit_what_it_was_not_sent_for():
    """Half sent, the meal replanned at double: half of each unit is still to buy."""
    covered = ask(
        [
            planned(1, quantity=2, unit="tbsp", meal="e9"),
            planned(1, quantity=0.5, unit="cup", meal="e9"),
        ],
        [
            line(
                used(1, quantity=1, unit="tbsp", meal="e8"),
                used(1, quantity=0.25, unit="cup", meal="e8"),
            )
        ],
    )

    assert [(u.unit, u.quantity) for u in covered.remaining] == [("tbsp", 1), ("cup", 0.25)]


def test_orphans_of_two_lines_for_one_meal_are_one_group_with_one_target():
    covered = ask(
        [
            planned(1, quantity=2, unit="tbsp", meal="e9"),
            planned(1, quantity=0.5, unit="cup", meal="e9"),
            planned(4, quantity=2, unit="tbsp", meal="e10"),
            planned(4, quantity=0.5, unit="cup", meal="e10"),
        ],
        [
            line(used(1, quantity=1, unit="tbsp", meal="e8")),
            line(used(1, quantity=0.25, unit="cup", meal="e8")),
        ],
    )

    assert [(u.meal_key, u.unit, u.quantity) for u in covered.remaining] == [
        ("e9", "tbsp", 1),
        ("e9", "cup", 0.25),
        ("e10", "tbsp", 2),
        ("e10", "cup", 0.5),
    ]
    assert len(covered.lines) == 2


def test_an_orphan_of_a_recipe_planned_on_two_days_covers_only_one_of_them():
    covered = ask(
        [
            planned(2, quantity=2, unit="tbsp", meal="e9"),
            planned(2, quantity=0.5, unit="cup", meal="e9"),
            planned(5, quantity=2, unit="tbsp", meal="e10"),
            planned(5, quantity=0.5, unit="cup", meal="e10"),
        ],
        [
            line(
                used(1, quantity=2, unit="tbsp", meal="e8"),
                used(1, quantity=0.5, unit="cup", meal="e8"),
            )
        ],
    )

    assert [(u.meal_key, u.unit, u.quantity) for u in covered.remaining] == [
        ("e10", "tbsp", 2),
        ("e10", "cup", 0.5),
    ]
