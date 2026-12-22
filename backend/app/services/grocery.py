"""Builds the aggregated grocery list for a date range of planned meals.

Ingredients are merged across recipes by normalized name. Quantities are
summed per normalized unit, so "2 cups flour" + "1 cup flour" becomes
"3 cups", while mixed units are listed side by side ("1 cup + 2 tbsp").
Totals are rendered as cooking fractions rather than decimals by
services.amount, so a scaled half-batch reads "1½ cups", not "1.5 cups".
Ingredients already in the pantry are set aside rather than bought, and
out-of-stock pantry items are added, so a single list covers the whole
shopping list.

Each line carries the mark the shopper has put on it for these days, if any:
"have it", already at home. It does not move the line. A row that vanishes
the moment it is tapped cannot be un-tapped, so the mark is rendered in place
and gone once the days it was made for are past (ADR 15).

A line is "sent" when what earlier sends put in the cart covers every meal on
the list that needs it, and "partly" covered lines say what is left. What
covers what is `services.coverage`'s to say; this module loads the rows it
reads: the plan for whole calendar weeks around the list, and the sent lines
that name those meals (ADR 15).
"""

import re
from collections import defaultdict
from dataclasses import replace
from datetime import date, timedelta
from typing import Any, Protocol

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..models import (
    CartSend,
    CartSentLine,
    CartSentUse,
    GroceryMarkRow,
    MealPlanEntry,
    PantryItem,
    Recipe,
)
from ..schemas import (
    GroceryItem,
    GroceryList,
    GroceryRecipeUse,
    GroceryStatus,
    LineIssue,
    SentInfo,
)
from . import amount, coverage, notes, weights
from .canonical import best_display
from .identity import Identity
from .kroger.units import need_of
from .plan import planned_meals


def normalize_name(name: str) -> str:
    return re.sub(r"\s+", " ", name.strip()).casefold()


class Scaled(Protocol):
    """Anything planned for some servings of a recipe."""

    servings: int | None
    recipe: Recipe


def scale_factor(meal: Scaled) -> float:
    """How much to scale this meal's ingredient quantities: planned servings
    over the recipe's own serving count. 1.0 when either side is unset."""
    if meal.servings and meal.recipe.servings:
        return meal.servings / meal.recipe.servings
    return 1.0


def _format_amounts(per_unit: dict[str | None, float], unitless_uses: int) -> list[str]:
    amounts = amount.written_all(per_unit)
    if not amounts and unitless_uses:
        amounts.append("as needed")
    return amounts


def _amounts_of(uses: list[GroceryRecipeUse]) -> list[str]:
    """What some uses call for, written as a line's amounts are."""
    per_unit: dict[str | None, float] = defaultdict(float)
    unmeasured = 0
    for use in uses:
        if use.quantity is None:
            unmeasured += 1
        else:
            per_unit[use.unit] += use.quantity
    return _format_amounts(per_unit, unmeasured)


def _needs_buying(pantry: PantryItem | None, status: GroceryStatus) -> bool:
    """Whether a pantry-tracked line belongs in the "to buy" section.

    An in-stock staple is nothing to buy, so it is normally set aside. But
    marking an item is itself what restocks it (routes.grocery.mark_item flips
    in_stock), so treating every in-stock staple as set aside would move the
    row out from under the user the instant they tapped it, with no way to
    untap it. A marked staple therefore stays in "to buy" and renders as
    marked, until the mark is taken off. A staple sent is the same: sending it
    put it in stock, and the row stays to say so.
    """
    return pantry is None or not pantry.in_stock or status != "to_buy"


_SENT = (
    CartSentLine.id,
    CartSentLine.key,
    CartSentLine.description,
    CartSentLine.quantity,
    CartSentLine.spare_dimension,
    CartSentLine.spare_base,
    CartSend.sent_at,
    CartSend.start,
    CartSend.end,
    CartSend.state,
)


def _as_sent(row) -> coverage.SentLine:
    return coverage.SentLine(
        id=row.id,
        key=row.key,
        description=row.description,
        quantity=row.quantity,
        sent_at=row.sent_at,
        send_start=row.start,
        send_end=row.end,
        pending=row.state == "pending",
        spare=(row.spare_dimension, row.spare_base)
        if row.spare_dimension is not None and row.spare_base
        else None,
    )


async def _sent_lines(
    session: AsyncSession,
    keys: set[str],
    meal_keys: set[str],
    low: date,
    high: date,
    start: date,
    end: date,
) -> tuple[dict[str, list[coverage.SentLine]], set[str], tuple[date, date] | None]:
    """The received sent lines of these ingredients that can cover the list,
    by key, the meal keys their uses name, and the days those uses reach.

    A line is wanted when any meal it names falls on `low` to `high` or is on
    the plan there, and then *all* its uses are read, wherever they fall: the
    spare of its packages is spent over the weeks it was bought for, so the
    caller reads the plan for those weeks too. The lines that name no meal at
    all, from before sends knew theirs, are those whose send shares a day with
    the list.
    """
    base = select(*_SENT).join(CartSend, CartSend.id == CartSentLine.send_id)
    found: dict[int, coverage.SentLine] = {}
    uses: dict[int, list[coverage.SentUse]] = defaultdict(list)
    named = (
        base.add_columns(
            CartSentUse.meal_key,
            CartSentUse.plan_date,
            CartSentUse.recipe_id,
            CartSentUse.unit,
            CartSentUse.quantity.label("amount"),
        )
        .join(CartSentUse, CartSentUse.line_id == CartSentLine.id)
        .where(
            CartSentLine.key.in_(keys),
            CartSentLine.received.is_(True),
            CartSentLine.id.in_(
                select(CartSentUse.line_id).where(
                    CartSentUse.plan_date.between(low, high)
                    | CartSentUse.meal_key.in_(meal_keys)
                )
            ),
        )
    )
    seen: set[str] = set()
    days: list[date] = []
    for row in (await session.execute(named)).all():
        found.setdefault(row.id, _as_sent(row))
        uses[row.id].append(
            coverage.SentUse(row.meal_key, row.plan_date, row.recipe_id, row.unit, row.amount)
        )
        seen.add(row.meal_key)
        days.append(row.plan_date)
    bare = base.where(
        CartSentLine.key.in_(keys),
        CartSentLine.received.is_(True),
        CartSend.start <= end,
        CartSend.end >= start,
        ~select(CartSentUse.id).where(CartSentUse.line_id == CartSentLine.id).exists(),
    )
    for row in (await session.execute(bare)).all():
        found.setdefault(row.id, _as_sent(row))

    by_key: dict[str, list[coverage.SentLine]] = defaultdict(list)
    for line_id, line in found.items():
        by_key[line.key].append(replace(line, uses=tuple(uses[line_id])))

    return by_key, seen, (min(days), max(days)) if days else None


async def _moved(session: AsyncSession, seen: set[str], meal_keys: set[str]) -> set[str]:
    """The one-off meals a sent use names that are not on the plan within the
    window but still exist: they moved further than it, so a sent use for one
    is that meal's and nobody else's."""
    ids = {int(k[1:]) for k in seen - meal_keys if k[0] == "e" and k[1:].isdigit()}
    if not ids:
        return set()
    existing = await session.scalars(select(MealPlanEntry.id).where(MealPlanEntry.id.in_(ids)))
    return {f"e{i}" for i in existing}


def _sent_info(lines: list[coverage.SentLine]) -> SentInfo | None:
    if not lines:
        return None
    latest = max(lines, key=lambda line: (line.sent_at, line.id))
    return SentInfo(
        line_ids=[line.id for line in lines],
        description=latest.description,
        quantity=sum(line.quantity for line in lines),
        sent_at=latest.sent_at,
        uncertain=any(line.pending for line in lines),
    )


async def build_grocery_list(
    session: AsyncSession, start: date, end: date
) -> GroceryList:
    # The calendar weeks the list touches, and a week either side: spare is
    # spent over a whole week, and a meal that was taken off and put back looks
    # for the one it replaces a week around. Only the meals on the list make
    # lines; the rest are read for what they leave of the sends (ADR 15).
    low = start - timedelta(days=start.weekday() + 7)
    high = end + timedelta(days=13 - end.weekday())
    around = await planned_meals(session, low, high)
    identity = await Identity.of(session)

    pantry_items = (await session.execute(select(PantryItem))).scalars().all()
    pantry_by_key = {identity.key(p.name): p for p in pantry_items}

    # Only marks made on days this list shares: a mark is true of its own days.
    marks = (
        (
            await session.execute(
                select(GroceryMarkRow).where(
                    GroceryMarkRow.start <= end, GroceryMarkRow.end >= start
                )
            )
        )
        .scalars()
        .all()
    )
    status_of: dict[str, GroceryStatus] = {m.key: m.status for m in marks}  # type: ignore[misc]

    # key -> aggregation state
    name_variants: dict[str, list[str]] = defaultdict(list)
    quantities: dict[str, dict[str | None, float]] = defaultdict(lambda: defaultdict(float))
    no_quantity_uses: dict[str, int] = defaultdict(int)
    uses: dict[str, list[GroceryRecipeUse]] = defaultdict(list)
    around_uses: dict[str, list[GroceryRecipeUse]] = defaultdict(list)
    # The first recipe-side problem seen among a line's uses. A line merges
    # several recipes' rows, and one bad row is enough to doubt the total.
    issues: dict[str, LineIssue] = {}

    def read(meals) -> None:
        for meal in meals:
            on_list = start <= meal.plan_date <= end
            factor = scale_factor(meal)
            for ing in meal.recipe.ingredients:
                key = identity.key(ing.name)
                if not key:
                    continue
                unit = amount.unit(ing.unit)
                scaled = ing.quantity * factor if ing.quantity is not None else None
                use = GroceryRecipeUse(
                    recipe_id=meal.recipe.id,
                    recipe_title=meal.recipe.title,
                    ingredient_id=ing.id,
                    quantity=round(scaled, 2) if scaled is not None else None,
                    unit=unit,
                    plan_date=meal.plan_date,
                    meal_key=meal.cover_key,
                )
                around_uses[key].append(use)
                if not on_list:
                    continue
                name_variants[key].append(ing.name.strip())
                if key not in issues and (issue := ing.issue) is not None:
                    issues[key] = issue
                if scaled is not None:
                    quantities[key][unit] += scaled
                else:
                    no_quantity_uses[key] += 1
                uses[key].append(use)

    read(around)

    # Out of stock staples are always to buy: what was sent for them is
    # in the pantry's own fact, which sending puts right.
    sendable = {
        key
        for key in {*name_variants, *(identity.key(p.name) for p in pantry_items)}
        if (pantry := pantry_by_key.get(key)) is None or pantry.in_stock
    }
    sent_by_key, seen, reach = await _sent_lines(
        session, sendable, {meal.cover_key for meal in around}, low, high, start, end
    )
    # The weeks the matched lines were bought for, read in full. A line spends
    # its spare only in weeks it has a use in, so once every such week is on
    # the plan the demands on its spare are all in view; a list that left one
    # out would promise the spare again, and a list for a week and a list for
    # the range around it would disagree. The sent lines are then read again
    # over the widened range, so a meal in the extra weeks that another send
    # covers does not take spare. One round is the bound: the weeks of a line
    # that only these extra weeks match are not read in turn, as that would
    # need its own weeks read and so on, and it shares weeks with a matched
    # line only through sends overlapping in a staggered chain.
    if reach is not None:
        wider_low = min(low, reach[0] - timedelta(days=reach[0].weekday()))
        wider_high = max(high, reach[1] + timedelta(days=6 - reach[1].weekday()))
        if wider_low < low:
            more = await planned_meals(session, wider_low, low - timedelta(days=1))
            around = [*more, *around]
            read(more)
        if wider_high > high:
            more = await planned_meals(session, high + timedelta(days=1), wider_high)
            around = [*around, *more]
            read(more)
        sent_by_key, seen, _ = await _sent_lines(
            session,
            sendable,
            {meal.cover_key for meal in around},
            wider_low,
            wider_high,
            start,
            end,
        )
    moved = await _moved(session, seen, {meal.cover_key for meal in around})
    wanted = {*around_uses, *sent_by_key}
    picks = await weights.hand_picks(session, wanted)
    ingredients = {key: weights.of(key, picks) for key in wanted}

    def cover(key: str) -> coverage.Covered | None:
        if key not in sent_by_key:
            return None
        return coverage.cover(
            around_uses.get(key, []),
            sent_by_key[key],
            moved=moved,
            start=start,
            end=end,
            need_of=lambda found: need_of(key, found, ingredients[key]),
        )

    def judge(
        key: str, pantry: PantryItem | None
    ) -> tuple[GroceryStatus, coverage.Covered | None]:
        covered = cover(key)
        status = status_of.get(key, "to_buy")
        # An in-stock staple with any covering line is sent. Anything else is
        # once nothing of it is left to buy.
        if (
            status == "to_buy"
            and covered
            and covered.lines
            and (pantry is not None or not covered.remaining)
        ):
            status = "sent"
        return status, covered

    def answer(
        key: str, covered: coverage.Covered | None, held: list[GroceryRecipeUse]
    ) -> dict[str, Any]:
        """What a line says of its sends, and what it still needs."""
        left = held if covered is None else covered.remaining
        fields: dict[str, Any] = {
            "remaining_uses": left,
            "remaining": need_of(key, left, ingredients.get(key)),
        }
        if covered is not None and covered.lines:
            fields["sent"] = _sent_info(covered.lines)
            if left:
                fields["still"] = _amounts_of(left)
        return fields

    items: list[GroceryItem] = []
    in_pantry: list[GroceryItem] = []
    for key, variants in name_variants.items():
        pantry = pantry_by_key.get(key)
        status, covered = judge(key, pantry)
        item = GroceryItem(
            key=key,
            name=best_display(variants),
            amounts=_format_amounts(quantities.get(key, {}), no_quantity_uses[key]),
            uses=uses[key],
            status=status,
            from_pantry=pantry is not None,
            pantry_item_id=pantry.id if pantry is not None else None,
            issue=issues.get(key),
            **answer(key, covered, uses[key]),
        )
        # An ingredient already in the pantry is set aside, not dropped: "in
        # stock" says nothing about whether there is enough for the week being
        # planned, and an ingredient that silently never appears is only
        # discovered at the stove. The amounts travel with it so the cook can
        # weigh what the meals need against what the jar holds.
        if _needs_buying(pantry, item.status):
            items.append(item)
        else:
            in_pantry.append(item)
    items.sort(key=lambda i: normalize_name(i.name))
    in_pantry.sort(key=lambda i: normalize_name(i.name))

    covered_keys = {i.key for i in items} | {i.key for i in in_pantry}
    restock: list[GroceryItem] = []
    for pantry in pantry_items:
        key = identity.key(pantry.name)
        if key in covered_keys:
            continue
        status, covered = judge(key, pantry)
        if not _needs_buying(pantry, status):
            continue
        restock.append(
            GroceryItem(
                key=key,
                name=pantry.name,
                amounts=[],
                uses=[],
                status=status,
                from_pantry=True,
                pantry_item_id=pantry.id,
                **answer(key, covered, []),
            )
        )
    restock.sort(key=lambda i: normalize_name(i.name))

    every = [*items, *in_pantry, *restock]
    kept = await notes.notes_for(session, (item.key for item in every))
    for item in every:
        item.note = kept.get(item.key)

    return GroceryList(
        start=start,
        end=end,
        items=items,
        in_pantry=in_pantry,
        pantry_restock=restock,
        sent_at=max((i.sent.sent_at for i in every if i.sent), default=None),
    )
