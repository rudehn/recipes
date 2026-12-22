"""The plan module's own writes, called as a route calls them.

The HTTP tests cover the same rules from outside; these pin what only the
module can promise: that nothing of a forgotten recipe stays behind, and that
nothing of another recipe goes with it.
"""

from datetime import date

import pytest
from sqlalchemy import func, select

from app.db import session_factory
from app.models import (
    MealPlanEntry,
    MealRepeat,
    MealRepeatSkip,
    PlanLabel,
    PlanPick,
    Recipe,
    SuggestionShown,
    meal_plan_entry_labels,
    meal_repeat_labels,
)
from app.services import plan, repeats

MONDAY = date(2026, 10, 26)
TUESDAY = date(2026, 10, 27)
WEDNESDAY = date(2026, 10, 28)

HELD = (
    MealPlanEntry,
    MealRepeat,
    MealRepeatSkip,
    PlanPick,
    SuggestionShown,
    meal_plan_entry_labels,
    meal_repeat_labels,
)


async def counts(session) -> list[int]:
    return [await session.scalar(select(func.count()).select_from(table)) for table in HELD]


async def plan_everything(session, title: str, label: PlanLabel) -> tuple[Recipe, MealPlanEntry]:
    """A recipe in every place the plan can hold one. Answers with a repeat's day of it."""
    recipe = Recipe(title=title)
    session.add(recipe)
    await session.flush()
    await plan.add_meal(session, MONDAY, "lunch", recipe.id, labels=[label])
    first = await plan.add_meal(session, MONDAY, "dinner", recipe.id, labels=[label])
    repeat = await repeats.start_repeat(session, first, [0, 1, 2], MONDAY)
    await repeats.remove_day(session, repeat, TUESDAY)
    changed = await repeats.override_day(session, repeat, WEDNESDAY, servings=2)
    session.add(PlanPick(week_start=MONDAY, recipe_id=recipe.id))
    session.add(SuggestionShown(week_start=MONDAY, recipe_id=recipe.id))
    await session.flush()
    return recipe, changed


async def test_forgetting_a_recipe_leaves_nothing_of_it_and_all_of_the_others(client):
    async with session_factory() as session:
        label = PlanLabel(name="Kids", key="kids")
        session.add(label)
        await plan_everything(session, "Kept", label)
        before = await counts(session)
        assert all(before)
        gone, _ = await plan_everything(session, "Gone", label)
        assert await counts(session) == [2 * n for n in before]

        await plan.forget_recipe(session, gone.id)
        assert await counts(session) == before


async def test_a_repeats_day_changes_here_but_does_not_move(client):
    async with session_factory() as session:
        label = PlanLabel(name="Kids", key="kids")
        session.add(label)
        _, day = await plan_everything(session, "Oats", label)
        await plan.change_meal(session, day, servings=None, labels=[])
        assert (day.servings, day.labels) == (None, [])
        with pytest.raises(plan.RepeatedMeal):
            await plan.change_meal(session, day, meal="lunch")
        assert day.meal == "dinner"
