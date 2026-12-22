"""What earlier sends already cover of a grocery line (ADR 15).

Pure: no Kroger call and no database read. `services.grocery` loads the rows
and hands them over as the plain values below, and the list, its prices, the
cart review and the send all read the answer it builds from this.

A send records, for each line, the meals it was for and how much each
needed. A planned use is covered when a sent use names its meal, so what was
sent follows the meal when the meal moves. The rules, for one ingredient:

1. A sent use covers the planned use with its meal key, up to the amount sent
   in the same unit. An unmeasured sent use covers it whole, and so does a
   unit the recipe has since changed.
2. A sent use whose meal no longer exists covers the nearest uncovered
   planned use of the same recipe within seven days, once. That is a meal
   taken off the plan and put back a day later.
3. What remains is less the spare of the sent lines that have a use in the
   same Monday to Sunday week: the packages bought for a meal usually hold
   more than it needed. Spare is spent on the remaining uses of the week in
   date order, those outside the list's own days included, and only once, so
   a list for the week and a list for a part of it say the same thing about
   the days they share. It is compared only in the dimension of what is
   needed, and a sent use left without a meal adds its own amount to its
   line's spare.
4. A sent line with no uses, from before sends knew their meals, covers the
   ingredient on every list that shares a day with its send.

Leftovers are not carried into another calendar week: a wrong guess there
leaves something out, which is the failure this replaces.
"""

from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta

from ..schemas import GroceryRecipeUse
from .amount import Measure

# An orphaned sent use looks for its meal this far either way.
REPLAN_DAYS = 7

# Amounts are floats; anything under this is rounding, not food.
_EPS = 1e-6

NeedOf = Callable[[Sequence[GroceryRecipeUse]], Measure | None]


def monday(day: date) -> date:
    """The Monday of the calendar week `day` is in."""
    return day - timedelta(days=day.weekday())


@dataclass(frozen=True)
class SentUse:
    """One meal a sent line was for. A null quantity is an unmeasured use."""

    meal_key: str
    plan_date: date
    recipe_id: int
    unit: str | None
    quantity: float | None


@dataclass(frozen=True)
class SentLine:
    """A line a send put in the cart, with the meals it was for.

    `pending` is a send Kroger has not answered: it holds its lines back all
    the same. `spare` is what the packages left over, as the dimension and the
    amount in its base unit, in the dimension of the need it was sent for.
    """

    id: int
    key: str
    description: str
    quantity: int
    sent_at: datetime
    send_start: date
    send_end: date
    pending: bool = False
    received: bool = True
    uses: tuple[SentUse, ...] = ()
    spare: tuple[str, float] | None = None


@dataclass(frozen=True)
class Covered:
    """What is left of a line on a list, and which sent lines covered the rest.

    `remaining` are the uses on the list's days still to order, with amounts
    cut down to what is left. `lines` are the sent lines that covered any of
    it, oldest first.
    """

    remaining: list[GroceryRecipeUse]
    lines: list[SentLine]


def _cut(use: GroceryRecipeUse, left: float) -> GroceryRecipeUse:
    return use.model_copy(update={"quantity": round(left, 6)})


def cover(
    uses: Sequence[GroceryRecipeUse],
    sent: Sequence[SentLine],
    *,
    moved: frozenset[str] | set[str] = frozenset(),
    start: date,
    end: date,
    need_of: NeedOf,
) -> Covered:
    """The uses of one ingredient on `start` to `end` that sends leave to buy.

    `uses` are the ingredient's planned uses on the days around the list as
    well, whole calendar weeks of them, because the spare of a week is spent
    over all of it. `moved` are meal keys that still exist but not among
    `uses`: a sent use for one of them is neither orphaned nor available.
    """
    lines = sorted(
        (line for line in sent if line.received), key=lambda line: (line.sent_at, line.id)
    )

    # Rule 4.
    whole = [
        line
        for line in lines
        if not line.uses and line.send_start <= end and line.send_end >= start
    ]
    if whole:
        return Covered([], whole)

    meals: dict[str, list[GroceryRecipeUse]] = {}
    for use in sorted(uses, key=lambda u: (u.plan_date, u.meal_key)):
        meals.setdefault(use.meal_key, []).append(use)
    day_of = {key: group[0].plan_date for key, group in meals.items()}

    sent_for: dict[str, list[tuple[SentLine, SentUse]]] = {}
    orphans: list[tuple[SentLine, SentUse]] = []
    for line in lines:
        for use in line.uses:
            if use.meal_key in meals:
                sent_for.setdefault(use.meal_key, []).append((line, use))
            elif use.meal_key not in moved:
                orphans.append((line, use))

    covering: dict[str, dict[int, SentLine]] = {key: {} for key in meals}
    weeks: dict[int, set[date]] = {line.id: set() for line in lines}
    spare: dict[int, dict[str, float]] = {
        line.id: ({line.spare[0]: line.spare[1]} if line.spare else {}) for line in lines
    }

    # Rule 1.
    remaining: dict[str, list[GroceryRecipeUse]] = {}
    for key, planned in meals.items():
        given = sent_for.get(key)
        if not given:
            remaining[key] = list(planned)
            continue
        for line, _ in given:
            covering[key][line.id] = line
            weeks[line.id].add(monday(day_of[key]))
        remaining[key] = _after_sent(planned, [use for _, use in given])

    # Rule 2.
    leftover: list[tuple[SentLine, SentUse]] = []
    for line, orphan in sorted(orphans, key=lambda o: (o[1].plan_date, o[0].id)):
        target = _nearest(orphan, remaining, day_of)
        if target is None:
            leftover.append((line, orphan))
            continue
        key, at = target
        left = _after_orphan(remaining[key][at], orphan)
        if left is None:
            del remaining[key][at]
        else:
            remaining[key][at] = left
        covering[key][line.id] = line
        weeks[line.id].add(monday(day_of[key]))
    for line, orphan in leftover:
        weeks[line.id].add(monday(orphan.plan_date))
        if orphan.quantity is None:
            continue
        asked = GroceryRecipeUse(
            recipe_id=orphan.recipe_id,
            recipe_title="",
            ingredient_id=0,
            quantity=orphan.quantity,
            unit=orphan.unit,
            plan_date=orphan.plan_date,
            meal_key=orphan.meal_key,
        )
        measured = need_of([asked])
        if measured is not None:
            held = spare[line.id]
            held[measured.dimension] = held.get(measured.dimension, 0.0) + measured.base

    # Rule 3.
    for key in meals:
        left_to_buy = remaining[key]
        if not left_to_buy:
            continue
        need = need_of(left_to_buy)
        if need is None or need.base <= _EPS:
            continue
        week = monday(day_of[key])
        still = need.base
        for line in lines:
            if week not in weeks[line.id]:
                continue
            held = spare[line.id].get(need.dimension, 0.0)
            if held <= _EPS:
                continue
            take = min(held, still)
            spare[line.id][need.dimension] = held - take
            still -= take
            covering[key][line.id] = line
            if still <= _EPS:
                break
        if still < need.base:
            ratio = max(still, 0.0) / need.base
            remaining[key] = (
                []
                if ratio <= _EPS
                else [
                    use if use.quantity is None else _cut(use, use.quantity * ratio)
                    for use in left_to_buy
                ]
            )

    in_range = [key for key, day in day_of.items() if start <= day <= end]
    used: dict[int, SentLine] = {}
    for key in in_range:
        used.update(covering[key])
    return Covered(
        [use for key in in_range for use in remaining[key]],
        sorted(used.values(), key=lambda line: (line.sent_at, line.id)),
    )


def _after_sent(
    planned: list[GroceryRecipeUse], given: list[SentUse]
) -> list[GroceryRecipeUse]:
    """A meal's uses less what was sent for it (rule 1)."""
    if any(use.quantity is None for use in given):
        return []
    sent_by_unit: dict[str | None, float] = {}
    for use in given:
        sent_by_unit[use.unit] = sent_by_unit.get(use.unit, 0.0) + (use.quantity or 0.0)
    measured: dict[str | None, list[GroceryRecipeUse]] = {}
    for use in planned:
        if use.quantity is not None:
            measured.setdefault(use.unit, []).append(use)
    left: list[GroceryRecipeUse] = []
    for unit, group in measured.items():
        if unit not in sent_by_unit:
            # A unit the recipe has changed since: the meal was sent for.
            continue
        short = sum(u.quantity or 0.0 for u in group) - sent_by_unit[unit]
        if short > _EPS:
            left.append(_cut(group[0], short))
    return left


def _nearest(
    orphan: SentUse,
    remaining: dict[str, list[GroceryRecipeUse]],
    day_of: dict[str, date],
) -> tuple[str, int] | None:
    """The remaining use of the orphan's recipe nearest its day, if one is
    within a week. The earlier day wins a tie, and so does the earlier use."""
    best: tuple[int, date, str, int] | None = None
    for key, group in remaining.items():
        away = abs((day_of[key] - orphan.plan_date).days)
        if away > REPLAN_DAYS:
            continue
        for at, use in enumerate(group):
            if use.recipe_id != orphan.recipe_id:
                continue
            found = (away, day_of[key], key, at)
            if best is None or found < best:
                best = found
    return None if best is None else (best[2], best[3])


def _after_orphan(use: GroceryRecipeUse, orphan: SentUse) -> GroceryRecipeUse | None:
    """A planned use less what a sent use left without a meal covers of it,
    or None when it covers the use whole."""
    if orphan.quantity is None or use.quantity is None or orphan.unit != use.unit:
        return None
    short = use.quantity - orphan.quantity
    return _cut(use, short) if short > _EPS else None
