from collections.abc import Iterator
from contextlib import contextmanager
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..db import get_session
from ..models import MealPlanEntry, MealRepeat, PlanPick, Recipe
from ..schemas import (
    MealPlanEntryIn,
    MealPlanEntryUpdate,
    MoveRepeatDay,
    PickIn,
    PickOut,
    PlanCost,
    PlannedMealOut,
    RepeatDayChange,
    RepeatOut,
    StartRepeat,
    StopRepeat,
    SuggestIn,
    SuggestionsOut,
    TurnDownIn,
)
from ..services import labels, plan, repeats
from ..services.kroger import costing
from ..services.suggestions import service as suggestions

router = APIRouter(prefix="/meal-plan", tags=["meal-plan"])


@router.get("", response_model=list[PlannedMealOut])
async def list_entries(
    start: date, end: date, session: AsyncSession = Depends(get_session)
):
    if end < start:
        raise HTTPException(status_code=422, detail="end must be on or after start")
    return await plan.planned_meals(session, start, end)


@router.get("/cost", response_model=PlanCost | None)
async def plan_cost(
    start: date,
    end: date,
    shop_start: date | None = None,
    session: AsyncSession = Depends(get_session),
):
    """What the meals in a date range cost to cook, meal by meal and day by day.

    `shop_start` is the first day still to be shopped for, today in the current
    week: the shop figure prices the list from there, as the list itself does,
    and leaves out what a send covers (ADR 15). It defaults to `start`.

    Declared above /{entry_id} so that path does not swallow it. Null when
    pricing is off or no store is set, which is the ordinary planner.
    """
    if end < start:
        raise HTTPException(status_code=422, detail="end must be on or after start")
    if shop_start is not None and not start <= shop_start <= end:
        raise HTTPException(status_code=422, detail="shop_start must be within the range")
    return await costing.plan_cost(session, start, end, shop_start)


@router.get("/picks", response_model=list[PickOut])
async def list_picks(week: date, session: AsyncSession = Depends(get_session)):
    """The recipes picked for a week, in the order they were added."""
    _require_monday(week)
    result = await session.execute(
        select(PlanPick).where(PlanPick.week_start == week).order_by(PlanPick.id)
    )
    return result.scalars().all()


@router.post("/picks", response_model=PickOut, status_code=201)
async def add_pick(
    data: PickIn, response: Response, session: AsyncSession = Depends(get_session)
):
    """Pick a recipe for a week; picking it again returns the pick it has."""
    _require_monday(data.week_start)
    if await session.get(Recipe, data.recipe_id) is None:
        raise HTTPException(status_code=404, detail="Recipe not found")
    existing = await session.scalar(
        select(PlanPick).where(
            PlanPick.week_start == data.week_start, PlanPick.recipe_id == data.recipe_id
        )
    )
    if existing is not None:
        response.status_code = 200
        # Picking a suggestion by hand makes it the owner's: a different week
        # of suggestions keeps it.
        if existing.suggested:
            existing.suggested = False
            await session.commit()
            await session.refresh(existing)
        return existing
    pick = PlanPick(week_start=data.week_start, recipe_id=data.recipe_id)
    session.add(pick)
    await session.commit()
    await session.refresh(pick)
    return pick


@router.delete("/picks/{pick_id}", status_code=204)
async def delete_pick(pick_id: int, session: AsyncSession = Depends(get_session)):
    pick = await session.get(PlanPick, pick_id)
    if pick is None:
        raise HTTPException(status_code=404, detail="Pick not found")
    await session.delete(pick)
    await session.commit()


async def _week_picks(session: AsyncSession, week: date) -> list[PlanPick]:
    result = await session.execute(
        select(PlanPick).where(PlanPick.week_start == week).order_by(PlanPick.id)
    )
    return list(result.scalars().all())


@router.post("/suggestions", response_model=list[PickOut])
async def suggest_dinners(data: SuggestIn, session: AsyncSession = Depends(get_session)):
    """Suggest dinners for the week's open nights, in place of the open
    suggestions it had. Answers with the week's picks."""
    _require_monday(data.week_start)
    await suggestions.suggest(session, data.week_start, data.today)
    return await _week_picks(session, data.week_start)


@router.get("/suggestions", response_model=SuggestionsOut)
async def suggestion_notes(
    week: date, today: date, session: AsyncSession = Depends(get_session)
):
    """Whether the week can be suggested for, its open nights, and why each
    suggestion is in it."""
    _require_monday(week)
    return await suggestions.notes(session, week, today)


@router.post("/picks/{pick_id}/turn-down", response_model=list[PickOut])
async def turn_down_pick(
    pick_id: int, data: TurnDownIn, session: AsyncSession = Depends(get_session)
):
    """Remove a pick; an open suggestion is turned down for its week and the
    next best takes its place while a night is open. Answers with the week's
    picks."""
    pick = await session.get(PlanPick, pick_id)
    if pick is None:
        raise HTTPException(status_code=404, detail="Pick not found")
    week = pick.week_start
    await suggestions.turn_down(session, pick, data.today)
    return await _week_picks(session, week)


def _require_monday(week: date) -> None:
    if week.weekday() != 0:
        raise HTTPException(status_code=422, detail="A week starts on a Monday.")


@router.post("", response_model=PlannedMealOut, status_code=201)
async def create_entry(
    data: MealPlanEntryIn, session: AsyncSession = Depends(get_session)
):
    if await session.get(Recipe, data.recipe_id) is None:
        raise HTTPException(status_code=404, detail="Recipe not found")
    with _plan_errors():
        chosen = await labels.get_labels(session, data.label_ids)
    entry = await plan.add_meal(
        session, data.plan_date, data.meal, data.recipe_id, servings=data.servings, labels=chosen
    )
    await session.commit()
    await session.refresh(entry)
    return plan.from_entry(entry)


@router.patch("/{entry_id}", response_model=PlannedMealOut)
async def update_entry(
    entry_id: int,
    data: MealPlanEntryUpdate,
    session: AsyncSession = Depends(get_session),
):
    entry = await session.get(MealPlanEntry, entry_id)
    if entry is None:
        raise HTTPException(status_code=404, detail="Meal plan entry not found")
    given = data.model_fields_set
    # Only what was sent changes; null servings are the recipe's own count.
    changes = {name: getattr(data, name) for name in given & {"plan_date", "meal", "servings"}}
    with _plan_errors():
        if "label_ids" in given:
            changes["labels"] = await labels.get_labels(session, data.label_ids)
        await plan.change_meal(session, entry, **changes)
    await session.commit()
    await session.refresh(entry)
    return plan.from_entry(entry)


@router.post("/{entry_id}/repeat", response_model=RepeatOut, status_code=201)
async def start_repeat(
    entry_id: int, data: StartRepeat, session: AsyncSession = Depends(get_session)
):
    """Make a planned meal repeat on the given weekdays, from its day on."""
    entry = await session.get(MealPlanEntry, entry_id)
    if entry is None:
        raise HTTPException(status_code=404, detail="Meal plan entry not found")
    with _plan_errors():
        repeat = await repeats.start_repeat(session, entry, data.weekdays, data.today)
    await session.commit()
    await session.refresh(repeat)
    return repeat


@router.patch("/repeats/{repeat_id}/days/{day}", status_code=204)
async def change_repeat_day(
    repeat_id: int, day: date, data: RepeatDayChange, session: AsyncSession = Depends(get_session)
):
    """Change a repeated meal on just this day, or from this day on."""
    repeat = await _get_repeat(session, repeat_id)
    given = data.model_fields_set
    if not given & {"servings", "label_ids", "weekdays"}:
        raise HTTPException(status_code=422, detail="Nothing to change.")
    servings = data.servings if "servings" in given else repeats.UNSET
    weekdays = data.weekdays if "weekdays" in given else repeats.UNSET
    with _plan_errors():
        chosen = (
            await labels.get_labels(session, data.label_ids)
            if "label_ids" in given
            else repeats.UNSET
        )
        if data.scope == "day":
            await repeats.override_day(
                session, repeat, day, servings=servings, labels=chosen
            )
        else:
            await repeats.change_from(
                session, repeat, day, data.today,
                servings=servings, weekdays=weekdays, labels=chosen,
            )
    await session.commit()


@router.delete("/repeats/{repeat_id}/days/{day}", status_code=204)
async def remove_repeat_day(
    repeat_id: int,
    day: date,
    scope: Literal["day", "from"],
    today: date,
    session: AsyncSession = Depends(get_session),
):
    """Remove a repeated meal on just this day, or from this day on."""
    repeat = await _get_repeat(session, repeat_id)
    with _plan_errors():
        if scope == "day":
            await repeats.remove_day(session, repeat, day)
        else:
            await repeats.remove_from(session, repeat, day, today)
    await session.commit()


@router.post("/repeats/{repeat_id}/days/{day}/stop", response_model=PlannedMealOut)
async def stop_repeat(
    repeat_id: int, day: date, data: StopRepeat, session: AsyncSession = Depends(get_session)
):
    """Stop repeating after this day, which keeps its meal as a one-off."""
    repeat = await _get_repeat(session, repeat_id)
    with _plan_errors():
        entry = await repeats.stop_after(session, repeat, day, data.today)
    await session.commit()
    await session.refresh(entry)
    return plan.from_entry(entry)


@router.post("/repeats/{repeat_id}/days/{day}/move", response_model=PlannedMealOut)
async def move_repeat_day(
    repeat_id: int, day: date, data: MoveRepeatDay, session: AsyncSession = Depends(get_session)
):
    """Move a repeated meal's day to another cell, where it is a one-off."""
    repeat = await _get_repeat(session, repeat_id)
    with _plan_errors():
        entry = await repeats.move_day(session, repeat, day, data.plan_date, data.meal)
    await session.commit()
    await session.refresh(entry)
    return plan.from_entry(entry)


async def _get_repeat(session: AsyncSession, repeat_id: int) -> MealRepeat:
    repeat = await session.get(MealRepeat, repeat_id)
    if repeat is None:
        raise HTTPException(status_code=404, detail="Repeat not found")
    return repeat


@contextmanager
def _plan_errors() -> Iterator[None]:
    """The plan and repeat services' refusals, as the responses a client acts on."""
    try:
        yield
    except repeats.NoMeal as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    except repeats.PastDay as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@router.delete("/{entry_id}", status_code=204)
async def delete_entry(entry_id: int, session: AsyncSession = Depends(get_session)):
    entry = await session.get(MealPlanEntry, entry_id)
    if entry is None:
        raise HTTPException(status_code=404, detail="Meal plan entry not found")
    await plan.remove_meal(session, entry)
    await session.commit()
