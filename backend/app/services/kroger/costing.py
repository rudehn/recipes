"""What a recipe costs to cook, and what a week of them costs.

The grocery list prices whole packages, because that is what gets bought. A
recipe uses two cups of the five pound bag, so this prices the share - the
other half of the arithmetic in `units`, reading the same `Fit` so the two
cannot disagree about what a cup of flour weighs.

Two rules from the grocery list carry over unchanged. Coverage travels with
every figure, because a total that quietly omits the ingredients it could not
price reads exactly like a complete one. And nothing here searches: products
come from `matching.picks`, the same remembered answers the grocery list
uses, so a recipe costs one batched lookup and a week of them costs one too.

Where an amount cannot be related to its package - "1 bunch parsley" against
a bunch, "2 sprigs" against the same bunch - the line is costed as the whole
package and says so. Whole is right for the bunch and ten times too much for
the sprigs, and nothing here can tell them apart, so the figure is shown with
its reason rather than folded silently into the total. An ingredient with no
amount at all ("salt, to taste") is not priced: a package of salt would be
wrong by a factor of a thousand.

A recipe that names one product on two lines - cayenne in the batter and in
the sauce - uses one package of it, as the grocery list buys one. Shares add
up on their own; a whole package is charged once for all the lines of that
product that cannot be related to it, on the first of them, and the others
say whose package they are in.

What an amount weighs is the food it is counted as: the owner's choice for
the nutrition panel, else the ingredient's default (`services.weights`). So
a teaspoon of a spice the owner has named weighs on the recipe's cost what it
weighs on its nutrition.
"""

import logging
import math
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ...models import Recipe
from ...schemas import (
    CostLine,
    DayCost,
    EntryCost,
    PlanCost,
    RecipeCost,
    ServingCost,
    StoreOut,
)
from .. import settings as settings_service
from .. import weights
from ..grocery import build_grocery_list, scale_factor
from ..identity import Identity
from ..plan import planned_meals
from ..suggestions.week import Use
from . import matching, pricing, products
from .client import KrogerError, enabled
from .products import Product
from .units import fit, measure_of, to_cents

log = logging.getLogger(__name__)

# How much of a recipe has to be priced before its cost per serving is
# trusted enough to rank it against the others, or to call it on sale. A
# recipe with half its ingredients unpriced is not cheap, it is half-costed.
PRICED_COVERAGE = 0.8

# How much of a recipe's cost the offers have to take off before the recipe
# is called on sale. A few cents off one ingredient in twenty is a coupon, not
# a reason to cook something.
SALE_THRESHOLD = 0.15

# How long listing recipes waits on Kroger for the prices its sale figures
# need. Finding a recipe must not hang on a grocery store's API, and sale
# data is a garnish: past this the list is answered without it.
SALE_LOOKUP_SECONDS = 1.5


@dataclass(frozen=True)
class _Costed:
    """One recipe line set against its product at some price.

    `cost` is None when it could not be priced. `whole` says the figure is a
    whole package, and `in_package_of` names the line already charged the
    whole package this one shares, in which case `cost` is nothing.
    """

    cost: float | None = None
    whole: bool = False
    in_package_of: int | None = None


def _cost_lines(
    recipe: Recipe,
    found: dict[str, Product],
    factor: float,
    price_of: Callable[[Product], float | None],
    identity: Identity,
    picks: dict[str, int | None],
) -> list[_Costed]:
    """Every line of `recipe` costed at `price_of` its product, in order.

    `price_of` is passed rather than read off the product so the same
    arithmetic can cost a recipe at today's prices and at regular ones, which
    is how its discount is measured. Lines of one product are costed
    together: see the module note.
    """
    costed: list[_Costed] = []
    # Product id -> the line already charged its whole package.
    whole_package: dict[str, int] = {}
    for ing in recipe.ingredients:
        key = identity.key(ing.name)
        product = found.get(key)
        price = price_of(product) if product is not None else None
        if product is None or price is None or ing.quantity is None:
            costed.append(_Costed())
            continue
        quantity = ing.quantity * factor
        ingredient = weights.of(identity.nutrition_key(ing.name), picks, ing.name)
        # An amount in a unit nothing can read - "1 bunch", "2 sprigs" - is
        # still an amount, and is costed whole for want of anything better.
        share = fit(product, measure_of(quantity, ing.unit), key, ingredient).share(price)
        if share is not None:
            costed.append(_Costed(share))
        elif product.product_id in whole_package:
            costed.append(_Costed(0.0, True, whole_package[product.product_id]))
        else:
            whole_package[product.product_id] = ing.id
            costed.append(_Costed(price, True))
    return costed


async def _picks_of(
    session: AsyncSession, recipes: list[Recipe], identity: Identity
) -> dict[str, int | None]:
    """The foods the owner chose for the ingredients of `recipes`, which say
    what an amount of each weighs."""
    keys = {identity.nutrition_key(ing.name) for r in recipes for ing in r.ingredients}
    return await weights.hand_picks(session, keys - {""})


async def _picks_for(
    session: AsyncSession, recipes: list[Recipe], location_id: str, resolve: bool
) -> dict[str, str]:
    """The product id each ingredient across `recipes` means, by canonical key.

    `resolve` says whether unseen ingredients may be searched for. A single
    recipe's page may: it is a handful of searches, once. Ranking the whole
    box may not, or the first visit to the recipes page would be hundreds of
    searches - it uses what earlier lists and pages already decided, and
    recipes nothing has priced yet are simply not ranked.
    """
    identity = await Identity.of(session)
    keys = sorted({k for r in recipes for ing in r.ingredients if (k := identity.key(ing.name))})
    if not keys:
        return {}
    if resolve:
        picked = await matching.picks(session, keys, location_id)
    else:
        picked = await matching.stored_picks(session, keys, location_id)
    return {key: pick.product_id for key, pick in picked.items() if pick.product_id}


def _by_key(ids: dict[str, str], found: dict[str, Product]) -> dict[str, Product]:
    return {key: product for key, pid in ids.items() if (product := found.get(pid)) is not None}


async def _products_for(
    session: AsyncSession, recipes: list[Recipe], location_id: str, resolve: bool
) -> dict[str, Product]:
    """The product each ingredient across `recipes` means, by canonical key.

    See `_picks_for` for what `resolve` allows.
    """
    ids = await _picks_for(session, recipes, location_id, resolve)
    wanted = sorted(set(ids.values()))
    return _by_key(ids, await products.by_ids(wanted, location_id) if wanted else {})


def _cost_recipe(
    recipe: Recipe,
    found: dict[str, Product],
    factor: float = 1.0,
    *,
    identity: Identity,
    picks: dict[str, int | None],
) -> tuple[list[CostLine], float, int]:
    """Every line of a recipe costed, with the total and how many priced."""
    lines: list[CostLine] = []
    total = 0.0
    priced = 0
    costed = _cost_lines(recipe, found, factor, lambda p: p.price, identity, picks)
    for ing, line_cost in zip(recipe.ingredients, costed, strict=True):
        key = identity.key(ing.name)
        product = found.get(key)
        line = CostLine(ingredient_id=ing.id, name=ing.name, key=key)
        if product is not None:
            line.product = pricing.as_item_price(product)
        if line_cost.cost is not None:
            line.cost = to_cents(line_cost.cost)
            line.whole_package = line_cost.whole
            line.in_package_of = line_cost.in_package_of
            total += line_cost.cost
            priced += 1
        lines.append(line)
    return lines, total, priced


@dataclass(frozen=True)
class RecipeUses:
    """What one recipe uses of each product, for the week's suggestions.

    `uses` has one entry per priced line; `priced` against `total_lines` is
    the coverage the ADR 6 rule is judged on.
    """

    uses: tuple[Use, ...]
    priced: int
    total_lines: int


async def recipe_uses(
    session: AsyncSession, recipes: list[Recipe], factors: dict[int, float] | None = None
) -> dict[int, RecipeUses] | None:
    """What each recipe uses of its products, by recipe id, from stored picks.

    Like the sale ribbon, nothing is searched and prices are waited on only
    briefly: suggesting a week must not hang on Kroger. None says there is
    nothing to price with (pricing off, no store, Kroger slow or down).

    A sized line's share is its cost over the package price; a line costed
    whole is one package; a line in another's package adds nothing.
    `factors` scales a recipe's amounts, for a meal planned at other servings.
    """
    store = await settings_service.selected_store(session)
    if not enabled() or store is None:
        return None
    recipes = [r for r in recipes if r.ingredients]
    ids = await _picks_for(session, recipes, store.location_id, resolve=False)
    wanted = sorted(set(ids.values()))
    prices = (
        await products.by_ids_promptly(wanted, store.location_id, SALE_LOOKUP_SECONDS)
        if wanted
        else {}
    )
    if prices is None:
        return None
    found = _by_key(ids, prices)
    identity = await Identity.of(session)
    picks = await _picks_of(session, recipes, identity)
    result: dict[int, RecipeUses] = {}
    for recipe in recipes:
        factor = (factors or {}).get(recipe.id, 1.0)
        costed = _cost_lines(recipe, found, factor, lambda p: p.price, identity, picks)
        uses: list[Use] = []
        priced = 0
        for ing, line in zip(recipe.ingredients, costed, strict=True):
            if line.cost is None:
                continue
            priced += 1
            if line.in_package_of is not None:
                continue
            key = identity.key(ing.name)
            product = found[key]
            price = product.price
            share = 1.0 if line.whole or not price else line.cost / price
            uses.append(Use(key, share, price, product.regular, product.sold_by == "WEIGHT"))
        result[recipe.id] = RecipeUses(tuple(uses), priced, len(recipe.ingredients))
    return result


async def recipe_cost(session: AsyncSession, recipe: Recipe) -> RecipeCost | None:
    """What one recipe costs, or None when there is nothing to price it with."""
    store = await settings_service.selected_store(session)
    if not enabled() or store is None:
        return None
    try:
        found = await _products_for(session, [recipe], store.location_id, resolve=True)
    except KrogerError as exc:
        log.warning("Could not cost recipe %s: %s", recipe.id, exc)
        return None

    identity = await Identity.of(session)
    picks = await _picks_of(session, [recipe], identity)
    lines, total, priced = _cost_recipe(recipe, found, identity=identity, picks=picks)
    # Already decided by the lookup above, so this reads the rows it wrote and
    # searches for nothing.
    decided = await matching.stored_picks(
        session, sorted({line.key for line in lines if line.key}), store.location_id
    )
    for line in lines:
        line.hand_picked = line.key in decided and decided[line.key].hand_picked
    return RecipeCost(
        store=StoreOut.model_validate(store),
        total=to_cents(total),
        per_serving=to_cents(total / recipe.servings) if recipe.servings else None,
        priced=priced,
        total_lines=len(lines),
        lines=lines,
    )


async def plan_cost(
    session: AsyncSession, start: date, end: date, shop_start: date | None = None
) -> PlanCost | None:
    """What the meals planned between two dates cost, meal by meal and day by day.

    Each entry is scaled to its planned servings the same way the grocery
    list scales it, and is answered on its own as well as summed into its
    day, so the planner can put a figure on each meal. The grocery total for
    the same days rides along so the two can be read against each other: the
    difference is what is left in the cupboard after the week. That total is
    for the list as it opens, from `shop_start` and without what sends cover,
    so it reads as what is left to shop for; the meals are costed whole.
    """
    store = await settings_service.selected_store(session)
    if not enabled() or store is None:
        return None

    meals = await planned_meals(session, start, end)
    recipes = list({m.recipe.id: m.recipe for m in meals}.values())
    try:
        found = await _products_for(session, recipes, store.location_id, resolve=True)
        grocery_list = await pricing.attach_prices(
            session, await build_grocery_list(session, shop_start or start, end)
        )
    except KrogerError as exc:
        log.warning("Could not cost the meal plan: %s", exc)
        return None

    identity = await Identity.of(session)
    picks = await _picks_of(session, recipes, identity)
    by_day: dict[date, DayCost] = {}
    per_entry: list[EntryCost] = []
    total = 0.0
    priced = 0
    total_lines = 0
    for meal in meals:
        _, meal_total, meal_priced = _cost_recipe(
            meal.recipe, found, scale_factor(meal), identity=identity, picks=picks
        )
        per_entry.append(
            EntryCost(
                key=meal.key,
                total=to_cents(meal_total),
                priced=meal_priced,
                total_lines=len(meal.recipe.ingredients),
            )
        )
        day = by_day.setdefault(
            meal.plan_date, DayCost(plan_date=meal.plan_date, total=0.0, priced=0, total_lines=0)
        )
        day.total = to_cents(day.total + meal_total)
        day.priced += meal_priced
        day.total_lines += len(meal.recipe.ingredients)
        total += meal_total
        priced += meal_priced
        total_lines += len(meal.recipe.ingredients)

    return PlanCost(
        store=StoreOut.model_validate(store),
        total=to_cents(total),
        priced=priced,
        total_lines=total_lines,
        days=list(by_day.values()),
        entries=per_entry,
        grocery_total=grocery_list.pricing.total if grocery_list.pricing else None,
    )


@dataclass(frozen=True)
class BoxPrices:
    """What the whole box costs, worked out in one pass over stored picks.

    `sales` is the whole percent off for each recipe that is on sale.
    `serving_costs` is what a serving of each recipe costs at today's prices,
    for the recipes that can be given one. Both are keyed by recipe id.
    """

    sales: dict[int, int]
    serving_costs: dict[int, ServingCost]


async def box_prices(session: AsyncSession) -> BoxPrices | None:
    """Sale percentages and the cost of a serving, for every recipe in the box.

    A recipe is on sale when the offers take at least `SALE_THRESHOLD` off
    what it costs at regular prices, both costed over the recipe's share of
    each package. Only recipes with `PRICED_COVERAGE` of their lines priced
    are judged: a discount on the two ingredients that could be priced says
    nothing about a recipe whose other half is unknown. The percent is
    rounded down, so a ribbon never promises more than the shelf gives.

    A serving is the priced lines at today's prices over the recipe's
    servings. It is given for any recipe with servings and a priced line,
    whatever the coverage, because the coverage travels with it (ADR 6): the
    page says "7 of 8 priced" rather than this refusing a figure it could
    qualify.

    Nothing is searched for - products come from stored picks - and the
    prices are asked for promptly or not at all, since this runs on every
    request that lists recipes. None says there is no price data (pricing
    off, no store, Kroger down or slow), which is not the same as nothing
    being on sale; either way the recipe list still loads.
    """
    store = await settings_service.selected_store(session)
    if not enabled() or store is None:
        return None
    box = (await session.execute(select(Recipe))).scalars().unique().all()
    recipes = [r for r in box if r.ingredients]
    ids = await _picks_for(session, recipes, store.location_id, resolve=False)
    wanted = sorted(set(ids.values()))
    prices = (
        await products.by_ids_promptly(wanted, store.location_id, SALE_LOOKUP_SECONDS)
        if wanted
        else {}
    )
    if prices is None:
        return None
    found = _by_key(ids, prices)

    identity = await Identity.of(session)
    picks = await _picks_of(session, recipes, identity)
    sales: dict[int, int] = {}
    serving_costs: dict[int, ServingCost] = {}
    for recipe in recipes:
        regular = _cost_lines(recipe, found, 1.0, lambda p: p.regular, identity, picks)
        today = _cost_lines(recipe, found, 1.0, lambda p: p.price, identity, picks)

        costs = [t.cost for t in today if t.cost is not None]
        if recipe.servings and costs:
            serving_costs[recipe.id] = ServingCost(
                per_serving=to_cents(sum(costs) / recipe.servings),
                priced=len(costs),
                total_lines=len(recipe.ingredients),
            )

        both = [
            (r.cost, t.cost)
            for r, t in zip(regular, today, strict=True)
            if r.cost is not None and t.cost is not None
        ]
        regular_total = sum(r for r, _ in both)
        today_total = sum(t for _, t in both)
        priced = len(both)
        if priced / len(recipe.ingredients) < PRICED_COVERAGE or regular_total <= 0:
            continue
        off = (regular_total - today_total) / regular_total
        if off >= SALE_THRESHOLD:
            sales[recipe.id] = math.floor(off * 100)
    return BoxPrices(sales=sales, serving_costs=serving_costs)
