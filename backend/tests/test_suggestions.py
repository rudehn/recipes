"""A week of dinners suggested into the Picks tray, around what is planned."""

import asyncio
from datetime import date, timedelta
from itertools import pairwise

import pytest
from test_grocery_pricing import catalog, fetch, seed  # noqa: F401  (fixture)
from test_picks import pick, picks

MONDAY = "2026-12-14"
BEFORE = "2026-12-12"  # A Saturday: every night of the next week is ahead.


def day(offset: int) -> str:
    return (date.fromisoformat(MONDAY) + timedelta(days=offset)).isoformat()


async def recipe(client, title, meals=("dinner",), ingredients=None, tags=()) -> int:
    resp = await client.post(
        "/api/recipes",
        json={
            "title": title,
            "meals": list(meals),
            "tags": list(tags),
            "servings": 4,
            "ingredients": ingredients or [{"name": "onion", "quantity": 1, "unit": None}],
        },
    )
    assert resp.status_code == 201, resp.text
    return resp.json()["id"]


async def dinners(client, n: int, first: int = 0) -> list[int]:
    return [await recipe(client, f"Dinner {i}") for i in range(first, first + n)]


async def plan(client, plan_date: str, recipe_id: int, meal: str = "dinner") -> dict:
    resp = await client.post(
        "/api/meal-plan",
        json={"plan_date": plan_date, "meal": meal, "recipe_id": recipe_id},
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


async def suggest(client, today: str = BEFORE, week: str = MONDAY) -> list[dict]:
    resp = await client.post(
        "/api/meal-plan/suggestions", json={"week_start": week, "today": today}
    )
    assert resp.status_code == 200, resp.text
    return resp.json()


async def turn_down(client, pick_id: int, today: str = BEFORE) -> list[dict]:
    resp = await client.post(f"/api/meal-plan/picks/{pick_id}/turn-down", json={"today": today})
    assert resp.status_code == 200, resp.text
    return resp.json()


async def notes(client, today: str = BEFORE, week: str = MONDAY) -> dict:
    resp = await client.get("/api/meal-plan/suggestions", params={"week": week, "today": today})
    assert resp.status_code == 200, resp.text
    return resp.json()


def suggested(week_picks: list[dict]) -> list[dict]:
    return [p for p in week_picks if p["suggested"]]


def ids(week_picks: list[dict]) -> set[int]:
    return {p["recipe"]["id"] for p in week_picks}


async def test_suggesting_fills_each_open_night(client):
    box = await dinners(client, 10)
    await plan(client, day(0), box[0])
    await plan(client, day(1), box[1])

    week = await suggest(client)

    assert len(suggested(week)) == 5
    assert not ids(week) & {box[0], box[1]}
    assert all(p["suggested"] for p in week)


async def test_only_dinners_are_suggested(client):
    await dinners(client, 3)
    oats = await recipe(client, "Oats", meals=["breakfast"])
    untold = await recipe(client, "Untold", meals=[])

    week = await suggest(client)

    assert len(week) == 3
    assert not ids(week) & {oats, untold}


async def test_hand_picks_hold_a_night_and_are_kept(client):
    box = await dinners(client, 12)
    await plan(client, day(0), box[0])
    await plan(client, day(1), box[1])
    mine = (await pick(client, MONDAY, box[2])).json()

    first = await suggest(client)
    assert len(suggested(first)) == 4
    assert mine["id"] in {p["id"] for p in first}

    again = await suggest(client)
    assert mine["id"] in {p["id"] for p in again}
    assert len(suggested(again)) == 4


async def test_a_hand_picked_side_holds_no_night(client):
    await dinners(client, 10)
    salad = await recipe(client, "Side salad", meals=["lunch"])
    await pick(client, MONDAY, salad)

    week = await suggest(client)

    assert len(suggested(week)) == 7


async def test_a_dinner_planned_in_another_slot_is_not_suggested(client):
    box = await dinners(client, 8)
    await plan(client, day(2), box[0], meal="lunch")

    week = await suggest(client)

    assert box[0] not in ids(week)
    assert len(suggested(week)) == 7


async def test_a_different_week_keeps_placed_suggestions_and_replaces_the_rest(client):
    await dinners(client, 15)
    first = await suggest(client)
    placed = first[0]
    await plan(client, day(1), placed["recipe"]["id"])

    again = await suggest(client)

    assert placed["id"] in {p["id"] for p in again}
    replaced = ids(first) - {placed["recipe"]["id"]}
    fresh = ids(again) - {placed["recipe"]["id"]}
    assert len(fresh) == 6
    assert not fresh & replaced


async def test_turning_down_brings_the_next_best_and_it_never_returns(client):
    await dinners(client, 9)
    first = await suggest(client)
    gone = first[0]

    after = await turn_down(client, gone["id"])

    assert len(after) == 7
    assert gone["recipe"]["id"] not in ids(after)
    assert gone["recipe"]["id"] not in ids(await suggest(client))
    assert gone["recipe"]["id"] not in ids(await suggest(client))


async def test_turning_down_with_no_night_left_brings_nothing(client):
    box = await dinners(client, 12)
    first = await suggest(client)
    # Nate plans a night himself: one suggestion more than open nights now.
    other = next(r for r in box if r not in ids(first))
    await plan(client, day(6), other)

    after = await turn_down(client, first[0]["id"])

    assert len(after) == 6


async def test_turning_down_a_placed_suggestion_only_removes_the_pick(client):
    await dinners(client, 9)
    first = await suggest(client)
    placed = first[0]
    entry = await plan(client, day(3), placed["recipe"]["id"])

    after = await turn_down(client, placed["id"])

    assert placed["id"] not in {p["id"] for p in after}
    assert len(after) == 6
    planned = (await client.get(f"/api/meal-plan?start={day(3)}&end={day(3)}")).json()
    assert [m["entry_id"] for m in planned] == [entry["entry_id"]]


async def test_turning_down_a_hand_pick_removes_it(client):
    box = await dinners(client, 3)
    mine = (await pick(client, MONDAY, box[0])).json()
    after = await turn_down(client, mine["id"])
    assert mine["id"] not in {p["id"] for p in after}


async def test_picking_a_suggestion_by_hand_makes_it_yours(client):
    await dinners(client, 12)
    first = await suggest(client)
    chosen = first[0]

    resp = await pick(client, MONDAY, chosen["recipe"]["id"])

    assert resp.status_code == 200
    assert resp.json()["suggested"] is False
    again = await suggest(client)
    assert chosen["id"] in {p["id"] for p in again}
    assert len(suggested(again)) == 6


async def test_the_current_week_counts_from_today(client):
    await dinners(client, 10)
    wednesday = day(2)

    assert (await notes(client, today=wednesday))["open_nights"] == 5
    assert len(await suggest(client, today=wednesday)) == 5


async def test_a_past_week_is_not_offered(client):
    await dinners(client, 10)
    later = day(7)

    body = await notes(client, today=later)

    assert body["offered"] is False
    assert await suggest(client, today=later) == []


async def test_a_week_must_start_on_monday(client):
    resp = await client.post(
        "/api/meal-plan/suggestions", json={"week_start": day(1), "today": BEFORE}
    )
    assert resp.status_code == 422


async def test_suggestions_work_without_prices(client):
    await dinners(client, 8)
    assert len(await suggest(client)) == 7
    body = await notes(client)
    assert len(body["notes"]) == 7
    assert all(n["cost"] is None for n in body["notes"].values())


async def test_suggestions_work_when_kroger_is_down(client, catalog):  # noqa: F811
    await seed(["flour"])
    catalog.error = True
    await dinners(client, 8)
    assert len(await suggest(client)) == 7
    assert all(n["cost"] is None for n in (await notes(client))["notes"].values())


async def test_notes_explain_each_suggestion(client, catalog):  # noqa: F811
    await seed(["flour", "sugar"])
    await fetch(client)
    cake = await recipe(
        client,
        "Cake",
        ingredients=[
            {"name": "flour", "quantity": 2, "unit": "cup"},
            {"name": "sugar", "quantity": 1, "unit": "cup"},
        ],
    )
    mine = await recipe(client, "Mine")
    await pick(client, MONDAY, mine)

    week = await suggest(client)
    body = await notes(client)

    [cake_pick] = [p for p in week if p["recipe"]["id"] == cake]
    note = body["notes"][str(cake_pick["id"])]
    assert note["cost"] == pytest.approx(0.55, abs=0.01)
    assert (note["priced"], note["total_lines"]) == (2, 2)
    assert {"kind": "sale", "text": "sugar 25% off"} in note["reasons"]
    assert note["reasons"][-1] == {"kind": "fresh", "text": "not planned before"}
    hand = next(p for p in week if p["recipe"]["id"] == mine)
    assert str(hand["id"]) not in body["notes"]


async def test_a_partly_priced_suggestion_still_shows_what_is_priced(client, catalog):  # noqa: F811
    # As the planner does: the priced part is an estimate to build on, marked
    # as partial, rather than nothing at all.
    await seed(["flour", "saffron"])
    await fetch(client)
    bread = await recipe(
        client,
        "Saffron bread",
        ingredients=[
            {"name": "flour", "quantity": 2, "unit": "cup"},
            {"name": "saffron", "quantity": 1, "unit": "pinch"},
        ],
    )

    week = await suggest(client)
    body = await notes(client)

    [bread_pick] = [p for p in week if p["recipe"]["id"] == bread]
    note = body["notes"][str(bread_pick["id"])]
    assert note["cost"] == pytest.approx(0.29, abs=0.01)
    assert (note["priced"], note["total_lines"]) == (1, 2)


async def test_a_recent_dinner_is_suggested_last(client):
    box = await dinners(client, 8)
    await plan(client, (date.fromisoformat(MONDAY) - timedelta(days=5)).isoformat(), box[0])

    week = await suggest(client)

    assert box[0] not in ids(week)


async def test_deleting_a_suggested_recipe_takes_its_pick_and_history(client):
    await dinners(client, 8)
    first = await suggest(client)
    gone = first[0]["recipe"]["id"]
    await turn_down(client, first[1]["id"])

    assert (await client.delete(f"/api/recipes/{gone}")).status_code == 204
    assert gone not in ids(await picks(client, MONDAY))


async def test_turning_down_two_at_once_turns_both_down(client):
    await dinners(client, 12)
    first = await suggest(client)

    a, b = await asyncio.gather(
        client.post(f"/api/meal-plan/picks/{first[0]['id']}/turn-down", json={"today": BEFORE}),
        client.post(f"/api/meal-plan/picks/{first[1]['id']}/turn-down", json={"today": BEFORE}),
    )

    assert (a.status_code, b.status_code) == (200, 200), (a.text, b.text)
    week = await suggest(client)
    gone = {first[0]["recipe"]["id"], first[1]["recipe"]["id"]}
    assert not ids(week) & gone
    assert len(week) == 7


async def test_suggesting_again_and_again_moves_on_rather_than_cycling(client):
    """Each press passes over what it replaces. With a few nights pinned and
    a box with more to offer, the third press must not bring the first
    press's dinners straight back."""
    box = await dinners(client, 20)
    await plan(client, day(0), box[0])
    await plan(client, day(1), box[1])
    await plan(client, day(2), box[2])

    first = ids(suggested(await suggest(client)))
    second = ids(suggested(await suggest(client)))
    third = ids(suggested(await suggest(client)))

    assert len(first) == len(second) == len(third) == 4
    assert not second & first
    assert not third & (first | second)


async def test_suggesting_past_the_end_of_the_box_keeps_filling_the_nights(client):
    """Once every dinner has been passed over, the least passed over come
    back first, and no press leaves a night empty."""
    box = await dinners(client, 12)
    for offset in range(3):
        await plan(client, day(offset), box[offset])

    presses = [ids(suggested(await suggest(client))) for _ in range(5)]

    assert all(len(press) == 4 for press in presses)
    for before, after in pairwise(presses):
        assert not before & after
