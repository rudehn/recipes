"""What is planned: read one way for everyone who asks, and changed only here.

The planner, the grocery list, the plan's cost and the Recipes page all want
"the meals on these days". They read them here, so a meal that exists is the
same meal to each of them. Every meal carries a key that names it for a
client; a row's key is `e<id>`, and a repeat's day that has no row of its
own is `r<repeat id>-<date>`. `cover_key` names the meal to what was sent for
it, and stays when the meal moves or its row appears.

The writes are here too, for a one-off meal and for what the plan holds of a
recipe; a repeat's own are in `services.repeats`. As there, they flush and
leave the commit to the caller. How the plan is stored is for these two
modules to know, not the routes.
"""

from dataclasses import dataclass, field
from datetime import date, timedelta

from sqlalchemy import delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..models import (
    MealPlanEntry,
    MealRepeat,
    MealRepeatSkip,
    PlanLabel,
    PlanPick,
    Recipe,
    SuggestionShown,
)
from . import repeats
from .labels import unlabel_entries, unlabel_repeats
from .repeats import UNSET, Unset, occurs_on


class RepeatedMeal(ValueError):
    """A change of day or meal was asked of a repeat's own day."""


@dataclass(frozen=True)
class PlannedMeal:
    """One recipe planned for one meal of one day.

    `entry_id` is the row behind the meal, for the writes that need one; a
    repeat's day with no row of its own has none. `repeat` is the repeat the
    meal belongs to, if any. `labels` are the owner's markers on the meal,
    by name.
    """

    key: str
    plan_date: date
    meal: str
    recipe: Recipe
    servings: int | None
    entry_id: int | None
    repeat: MealRepeat | None = None
    labels: list[PlanLabel] = field(default_factory=list)

    @property
    def cover_key(self) -> str:
        """What names the meal to what was sent for it (ADR 15).

        A one-off is `e<id>`. A repeat's day is `r<origin id>-<date>`, with or
        without a row of its own: the row only appears when the day is changed,
        and a change from a day on makes a new repeat row, so neither may
        change the name of a day that already has food sent for it.
        """
        if self.repeat is None:
            return self.key
        return repeats.cover_key(self.repeat, self.plan_date)


def from_entry(entry: MealPlanEntry) -> PlannedMeal:
    """The meal a stored row stands for. The one place a PlannedMeal is built."""
    return PlannedMeal(
        key=f"e{entry.id}",
        plan_date=entry.plan_date,
        meal=entry.meal,
        recipe=entry.recipe,
        servings=entry.servings,
        entry_id=entry.id,
        repeat=entry.repeat,
        labels=list(entry.labels),
    )


def _from_repeat(repeat: MealRepeat, day: date) -> PlannedMeal:
    """A repeat's meal on one of its days, when nothing changes it."""
    return PlannedMeal(
        key=f"r{repeat.id}-{day.isoformat()}",
        plan_date=day,
        meal=repeat.meal,
        recipe=repeat.recipe,
        servings=repeat.servings,
        entry_id=None,
        repeat=repeat,
        labels=list(repeat.labels),
    )


async def planned_meals(session: AsyncSession, start: date, end: date) -> list[PlannedMeal]:
    """Every meal planned from `start` to `end`, both included.

    Ordered by day; within a day the repeats come first (by repeat), then the
    one-off meals in the order they were planned.
    """
    rows = (
        await session.execute(
            select(MealPlanEntry).where(
                MealPlanEntry.plan_date >= start, MealPlanEntry.plan_date <= end
            )
        )
    ).scalars().all()
    repeats = (
        await session.execute(
            select(MealRepeat)
            .where(
                MealRepeat.starts_on <= end,
                or_(MealRepeat.ends_on.is_(None), MealRepeat.ends_on >= start),
            )
            .order_by(MealRepeat.id)
        )
    ).scalars().all()

    # A row linked to a repeat stands in for the repeat's meal on its day.
    replaced = {(r.from_repeat_id, r.plan_date) for r in rows if r.from_repeat_id}
    ranked: list[tuple[tuple[date, int, int], PlannedMeal]] = []
    for row in rows:
        group, order = (0, row.from_repeat_id) if row.from_repeat_id else (1, row.id)
        ranked.append(((row.plan_date, group, order), from_entry(row)))
    for repeat in repeats:
        skipped = {skip.plan_date for skip in repeat.skips}
        day = max(start, repeat.starts_on)
        last = end if repeat.ends_on is None else min(end, repeat.ends_on)
        while day <= last:
            if occurs_on(repeat, day) and day not in skipped and (repeat.id, day) not in replaced:
                ranked.append(((day, 0, repeat.id), _from_repeat(repeat, day)))
            day += timedelta(days=1)
    ranked.sort(key=lambda pair: pair[0])
    return [meal for _, meal in ranked]


async def last_planned(session: AsyncSession, today: date) -> dict[int, date]:
    """Each recipe's latest planned day on or before `today`.

    Plans in the future are intentions, not history, so they do not count.
    A recipe never planned by then is absent. A repeat counts for its latest
    day that actually happened.
    """
    rows = await session.execute(
        select(MealPlanEntry.recipe_id, func.max(MealPlanEntry.plan_date))
        .where(MealPlanEntry.plan_date <= today)
        .group_by(MealPlanEntry.recipe_id)
    )
    latest = dict(rows.all())
    repeats = (
        await session.execute(select(MealRepeat).where(MealRepeat.starts_on <= today))
    ).scalars().all()
    for repeat in repeats:
        skipped = {skip.plan_date for skip in repeat.skips}
        day = today if repeat.ends_on is None else min(today, repeat.ends_on)
        while day >= repeat.starts_on:
            if occurs_on(repeat, day) and day not in skipped:
                if day > latest.get(repeat.recipe_id, date.min):
                    latest[repeat.recipe_id] = day
                break
            day -= timedelta(days=1)
    return latest


async def add_meal(
    session: AsyncSession,
    plan_date: date,
    meal: str,
    recipe_id: int,
    *,
    servings: int | None = None,
    labels: list[PlanLabel],
) -> MealPlanEntry:
    """Plan a recipe once. Null servings are the recipe's own count."""
    entry = MealPlanEntry(
        plan_date=plan_date, meal=meal, recipe_id=recipe_id, servings=servings, labels=labels
    )
    session.add(entry)
    await session.flush()
    return entry


async def change_meal(
    session: AsyncSession,
    entry: MealPlanEntry,
    *,
    plan_date: date | Unset = UNSET,
    meal: str | Unset = UNSET,
    servings: int | Unset | None = UNSET,
    labels: list[PlanLabel] | Unset = UNSET,
) -> MealPlanEntry:
    """Change a planned meal; a field left out stays.

    A row that stands in for a repeat's day cannot move here: moved with its
    link, the repeat would lose the day and gain a meal where it never goes.
    `repeats.move_day` moves it.
    """
    if entry.from_repeat_id is not None and not (plan_date is UNSET and meal is UNSET):
        raise RepeatedMeal("A repeated meal moves through its repeat.")
    if plan_date is not UNSET:
        entry.plan_date = plan_date
        await repeats.rekey_sent_uses(session, f"e{entry.id}", f"e{entry.id}", plan_date)
    if meal is not UNSET:
        entry.meal = meal
    if servings is not UNSET:
        entry.servings = servings
    if labels is not UNSET:
        entry.labels = labels
    await session.flush()
    return entry


async def remove_meal(session: AsyncSession, entry: MealPlanEntry) -> None:
    """Take a planned meal off the plan. A repeat's day stays empty after it."""
    await session.delete(entry)
    await session.flush()


async def forget_recipe(session: AsyncSession, recipe_id: int) -> None:
    """Drop everything the plan holds of a recipe, before the recipe goes.

    SQLite does not enforce foreign keys, so it all goes explicitly: its
    one-off meals, its repeats with their skips and the rows standing in for
    their days, the label links of each, its picks, and that it was suggested.
    """
    repeat_ids = select(MealRepeat.id).where(MealRepeat.recipe_id == recipe_id)
    meals = or_(
        MealPlanEntry.recipe_id == recipe_id, MealPlanEntry.from_repeat_id.in_(repeat_ids)
    )
    await unlabel_entries(session, meals)
    await unlabel_repeats(session, MealRepeat.recipe_id == recipe_id)
    await session.execute(delete(MealPlanEntry).where(meals))
    await session.execute(delete(MealRepeatSkip).where(MealRepeatSkip.repeat_id.in_(repeat_ids)))
    for held in (MealRepeat, PlanPick, SuggestionShown):
        await session.execute(delete(held).where(held.recipe_id == recipe_id))
