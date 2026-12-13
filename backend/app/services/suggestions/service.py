"""A week of dinners suggested into the Picks tray, around what is planned.

The owner presses "Suggest dinners" for a week. Every open night gets a
suggestion: a pick the app chose, placed by the owner like any other. What
the owner has decided stays put and is planned around - dinners on the plan
that week, and dinners picked by hand - so the suggestions share their fresh
food, avoid repeating their protein, and keep the week's cost down.

Pressing again replaces the open suggestions. Each one replaced is passed
over: it is left out of that press where the box allows, and counts against
itself for the rest of the week, so presses move on through the box rather
than trading back and forth between the two weeks that fit best.

`week.py` says how good a week is and why each dinner is in it; `search.py`
finds a good week. This module reads the box and the plan into the values
those two work on, and writes the picks.

Prices come only from stored product picks, waited on briefly (as the sale
ribbon does), so a slow Kroger never holds suggesting up: without prices the
week is chosen on freshness and variety.
"""

import asyncio
import random
import statistics
from collections import defaultdict
from dataclasses import dataclass, replace
from datetime import date, timedelta

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from ...models import PantryItem, PlanPick, Recipe, RecipeMeal, SuggestionShown
from ...schemas import SuggestionNote, SuggestionReason, SuggestionsOut
from ..grocery import scale_factor
from ..identity import Identity
from ..kroger import costing
from ..plan import last_planned, planned_meals
from .search import fill
from .week import NEAR_DAYS, WHIM, Dish, Use, cost, cuisine_of, protein_of, reasons

DAYS = 7

# A week's suggestions are read, chosen and written as one step: two at once
# (✕ pressed on two suggestions in quick succession) would each see the same
# open night and fill it with the same dinner. The app runs as one process,
# so a lock per week in memory is enough to take them in turn.
_week_locks: defaultdict[date, asyncio.Lock] = defaultdict(asyncio.Lock)


@dataclass
class _Week:
    """A week as the suggestions see it."""

    week_start: date
    offered: bool
    open_nights: int
    # Dinners the owner chose: on the plan in the dinner slot, or picked by
    # hand for dinner and not yet placed.
    fixed: list[Dish]
    # Every dinner the week could still take, by recipe id.
    candidates: dict[int, Dish]
    picks: list[PlanPick]
    # Recipes on the plan that week, in any slot.
    planned: set[int]
    # Suggestions not on the plan anywhere that week.
    open_suggestions: list[PlanPick]
    fill_cost: float
    turned_down: set[int]
    # Of each recipe's ingredient lines, how many are priced and how many
    # there are, by recipe id; absent when prices could not be had.
    coverage: dict[int, tuple[int, int]]


def _week_days(week_start: date) -> list[date]:
    return [week_start + timedelta(days=offset) for offset in range(DAYS)]


async def _staples(session: AsyncSession, identity: Identity) -> set[str]:
    rows = await session.execute(select(PantryItem.name).where(PantryItem.in_stock))
    return {key for (name,) in rows.all() if (key := identity.key(name))}


async def _near(session: AsyncSession, week_start: date) -> set[int]:
    """Recipes planned within NEAR_DAYS of the week, either side of it."""
    before = await planned_meals(
        session, week_start - timedelta(days=NEAR_DAYS), week_start - timedelta(days=1)
    )
    end = week_start + timedelta(days=DAYS - 1)
    after = await planned_meals(session, end + timedelta(days=1), end + timedelta(days=NEAR_DAYS))
    return {meal.recipe.id for meal in [*before, *after]}


async def _gather(session: AsyncSession, week_start: date, today: date) -> _Week:
    identity = await Identity.of(session)
    end = week_start + timedelta(days=DAYS - 1)
    meals = await planned_meals(session, week_start, end)
    planned = {meal.recipe.id for meal in meals}
    dinners = [meal for meal in meals if meal.meal == "dinner"]

    picks = list(
        (
            await session.execute(
                select(PlanPick).where(PlanPick.week_start == week_start).order_by(PlanPick.id)
            )
        ).scalars()
    )
    hand_dinners = [
        p
        for p in picks
        if not p.suggested and p.recipe_id not in planned and "dinner" in p.recipe.meals
    ]
    open_suggestions = [p for p in picks if p.suggested and p.recipe_id not in planned]

    offered = end >= today
    nights_left = [d for d in _week_days(week_start) if d >= today] if offered else []
    dinner_days = {meal.plan_date for meal in dinners}
    open_nights = max(len([d for d in nights_left if d not in dinner_days]) - len(hand_dinners), 0)

    box = list(
        (
            await session.execute(
                select(Recipe).where(Recipe.meal_rows.any(RecipeMeal.meal == "dinner"))
            )
        ).scalars()
    )
    involved = {r.id: r for r in box}
    for meal in dinners:
        involved.setdefault(meal.recipe.id, meal.recipe)
    used = await costing.recipe_uses(session, list(involved.values()))
    staples = await _staples(session, identity)
    last = await last_planned(session, today)
    near = await _near(session, week_start)
    shown = list(
        (
            await session.execute(
                select(SuggestionShown).where(SuggestionShown.week_start == week_start)
            )
        ).scalars()
    )
    passed = {row.recipe_id: row.passed_over for row in shown}

    def dish_of(recipe: Recipe, fixed: bool, factor: float = 1.0) -> Dish:
        found = used.get(recipe.id) if used else None
        uses = tuple(
            Use(u.key, u.share * factor, u.price, u.regular, u.loose)
            for u in (found.uses if found else ())
            if u.key not in staples
        )
        keys = [k for ing in recipe.ingredients if (k := identity.key(ing.name))]
        return Dish(
            recipe_id=recipe.id,
            title=recipe.title,
            uses=uses,
            protein=protein_of(recipe.title, keys),
            cuisine=cuisine_of(recipe.tags),
            last=last.get(recipe.id),
            near=recipe.id in near,
            priced=bool(
                found
                and found.total_lines
                and found.priced / found.total_lines >= costing.PRICED_COVERAGE
            ),
            fixed=fixed,
            passed=0 if fixed else passed.get(recipe.id, 0),
        )

    fixed = [dish_of(meal.recipe, True, scale_factor(meal)) for meal in dinners]
    fixed += [dish_of(p.recipe, True) for p in hand_dinners]
    hand_picked = {p.recipe_id for p in picks if not p.suggested}
    candidates = {
        r.id: dish_of(r, False) for r in box if r.id not in planned and r.id not in hand_picked
    }
    priced_costs = [cost(d) for d in candidates.values() if d.priced]
    return _Week(
        week_start=week_start,
        offered=offered,
        open_nights=open_nights,
        fixed=fixed,
        candidates=candidates,
        picks=picks,
        planned=planned,
        open_suggestions=open_suggestions,
        fill_cost=statistics.median(priced_costs) if priced_costs else 0.0,
        turned_down={row.recipe_id for row in shown if row.turned_down},
        coverage={r: (u.priced, u.total_lines) for r, u in (used or {}).items()},
    )


async def _record_shown(
    session: AsyncSession,
    week_start: date,
    recipe_ids: list[int],
    turned_down: bool = False,
    passed_over: bool = False,
) -> None:
    for recipe_id in recipe_ids:
        row = await session.get(SuggestionShown, (week_start, recipe_id))
        if row is None:
            row = SuggestionShown(
                week_start=week_start, recipe_id=recipe_id, turned_down=False, passed_over=0
            )
            session.add(row)
        if turned_down:
            row.turned_down = True
        if passed_over:
            row.passed_over += 1


async def _add_suggestions(session: AsyncSession, week_start: date, chosen: list[Dish]) -> None:
    for dish in chosen:
        session.add(PlanPick(week_start=week_start, recipe_id=dish.recipe_id, suggested=True))
    await _record_shown(session, week_start, [dish.recipe_id for dish in chosen])


async def suggest(
    session: AsyncSession, week_start: date, today: date, rng: random.Random | None = None
) -> None:
    """Suggest dinners for the week's open nights, in place of the open
    suggestions it had, avoiding those where the box allows."""
    async with _week_locks[week_start]:
        await _suggest(session, week_start, today, rng)


async def _suggest(
    session: AsyncSession, week_start: date, today: date, rng: random.Random | None
) -> None:
    week = await _gather(session, week_start, today)
    if not week.offered:
        return
    replaced = [p.recipe_id for p in week.open_suggestions]
    if replaced:
        await session.execute(
            delete(PlanPick).where(PlanPick.id.in_([p.id for p in week.open_suggestions]))
        )
    await _record_shown(session, week_start, replaced, passed_over=True)
    rng = rng or random.Random()
    pool = [
        replace(d, passed=d.passed + (d.recipe_id in replaced), whim=rng.uniform(0, WHIM))
        for d in week.candidates.values()
        if d.recipe_id not in week.turned_down
    ]
    chosen = fill(
        week.fixed,
        pool,
        week.open_nights,
        week_start,
        week.fill_cost,
        rng,
        avoid=frozenset(replaced),
    )
    await _add_suggestions(session, week_start, chosen)
    await session.commit()


async def turn_down(
    session: AsyncSession, pick: PlanPick, today: date, rng: random.Random | None = None
) -> None:
    """Remove a pick. An open suggestion is turned down for its week, and the
    next best takes its place while there is a night for it."""
    async with _week_locks[pick.week_start]:
        await _turn_down(session, pick, today, rng)


async def _turn_down(
    session: AsyncSession, pick: PlanPick, today: date, rng: random.Random | None
) -> None:
    week = await _gather(session, pick.week_start, today)
    is_open = pick.suggested and pick.recipe_id not in week.planned
    await session.delete(pick)
    if is_open:
        await _record_shown(session, pick.week_start, [pick.recipe_id], turned_down=True)
        staying = [p for p in week.open_suggestions if p.id != pick.id]
        if week.offered and week.open_nights > len(staying):
            kept = {p.recipe_id for p in staying}
            fixed = [*week.fixed, *(week.candidates[r] for r in kept if r in week.candidates)]
            pool = [
                d
                for d in week.candidates.values()
                if d.recipe_id not in kept
                and d.recipe_id != pick.recipe_id
                and d.recipe_id not in week.turned_down
            ]
            chosen = fill(fixed, pool, 1, pick.week_start, week.fill_cost, rng or random.Random())
            await _add_suggestions(session, pick.week_start, chosen)
    await session.commit()


async def notes(session: AsyncSession, week_start: date, today: date) -> SuggestionsOut:
    """Whether the week can be suggested for, how many nights are open, and
    why each suggestion is in the week as it now stands."""
    week = await _gather(session, week_start, today)
    open_ids = {p.recipe_id for p in week.open_suggestions}
    in_week = [*week.fixed, *(d for r, d in week.candidates.items() if r in open_ids)]
    by_recipe = {d.recipe_id: d for d in in_week}
    found: dict[int, SuggestionNote] = {}
    for pick in week.picks:
        if not pick.suggested:
            continue
        dish = week.candidates.get(pick.recipe_id) or by_recipe.get(pick.recipe_id)
        if dish is None:
            continue
        # Reasons for a placed suggestion read the week it is part of. Its
        # cost is the dish as the week has it: an open suggestion at the
        # recipe's own servings, a placed one at its planned servings.
        member = by_recipe.get(pick.recipe_id, dish)
        own = replace(dish, fixed=False)
        # Shown as the planner shows a cost: whatever is priced, with the
        # count beside it, so a partial estimate reads as one. Ranking holds
        # a recipe to PRICED_COVERAGE; the owner only needs to know.
        priced, total_lines = week.coverage.get(pick.recipe_id, (0, 0))
        found[pick.id] = SuggestionNote(
            cost=round(cost(own), 2) if priced else None,
            priced=priced,
            total_lines=total_lines,
            reasons=[
                SuggestionReason(kind=r.kind, text=r.text)
                for r in reasons(member, in_week, week_start)
            ],
        )
    return SuggestionsOut(offered=week.offered, open_nights=week.open_nights, notes=found)
