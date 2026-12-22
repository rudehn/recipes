"""Whether a grocery line's product could be had for less.

The pick a line carries is pinned (see `matching`): chosen once, by the rules
of the day, and kept so the price holds still between page loads. Prices do
not hold still. Another brand goes on offer, a bigger bag drops in price, and
a hand pick was never chosen for its price at all. So this looks again,
separately, and only says so - it never changes a pick by itself.

Asked for apart from the prices, and after them, because it costs a search a
line where the prices cost one lookup for the whole list. The list and its
prices must never wait on it.

"For less" means for the trip: what covering what is left to buy costs, the
same figure the line's estimate shows, so the saving quoted is the saving at
the till. A product whose size cannot be related to the amount is not
compared, since there is then no honest figure to compare.
"""

import asyncio
import logging

from sqlalchemy.ext.asyncio import AsyncSession

from ...schemas import CheaperOption, GroceryList
from .. import settings as settings_service
from . import matching, pricing, products
from .client import KrogerError, enabled
from .products import Product
from .units import fit, to_cents

log = logging.getLogger(__name__)

# The least worth mentioning, in dollars and as a share of the line. A few
# cents either way is the noise of package sizes, and a flag on every other
# line would teach the shopper to read none of them.
LEAST_SAVING = 0.50
LEAST_SHARE = 0.10

# As in `matching`, so a list with many lines does not flood Kroger.
SEARCH_CONCURRENCY = 6


def worth_saying(cost: float, cheaper: float) -> bool:
    saves = cost - cheaper
    return saves >= LEAST_SAVING and saves >= LEAST_SHARE * cost


async def cheaper_options(session: AsyncSession, grocery_list: GroceryList) -> list[CheaperOption]:
    """A cheaper product for each line that has one, in the list's order.

    Empty, never an error, when pricing is off, no store is set, or Kroger
    cannot be reached: this is advice, and a list without it is the list.
    Lines marked as at home are left out, since nothing is being bought.
    """
    if not enabled():
        return []
    store = await settings_service.selected_store(session)
    if store is None:
        return []
    lines = pricing.to_buy(grocery_list)
    if not lines:
        return []

    try:
        chosen = await pricing.choices(session, lines, store.location_id)
    except KrogerError as exc:
        log.warning("Could not look for cheaper products: %s", exc)
        return []
    ingredients = await pricing.ingredients_of(session, {line.key for line in lines})

    gate = asyncio.Semaphore(SEARCH_CONCURRENCY)

    async def candidates(key: str) -> list[Product]:
        async with gate:
            try:
                return await products.search_recent(
                    key.replace("-", " "), store.location_id, matching.SEARCH_LIMIT
                )
            except KrogerError as exc:
                log.warning("Kroger product search failed for %r: %s", key, exc)
                return []

    compared = [
        (line, choice.product)
        for line in lines
        if (choice := chosen.get(line.key)) is not None
        and choice.product is not None
        and choice.product.price is not None
    ]
    found = await asyncio.gather(*(candidates(line.key) for line, _ in compared))

    options: list[CheaperOption] = []
    for (line, current), results in zip(compared, found, strict=True):
        ingredient = ingredients[line.key]
        need = pricing.to_cover(line, ingredient)
        if need is None:
            continue
        mine = fit(current, need, line.key, ingredient)
        if not mine.sized or current.price is None:
            continue
        cost = mine.cost(current.price)

        best: tuple[float, Product] | None = None
        for product in matching.alike(current, results, line.key):
            theirs = fit(product, need, line.key, ingredient)
            if not theirs.sized or product.price is None:
                continue
            other = theirs.cost(product.price)
            # The id breaks a tie, so the same answer comes back every time.
            if best is None or (other, product.product_id) < (best[0], best[1].product_id):
                best = (other, product)

        if best is None or not worth_saying(cost, best[0]):
            continue
        offered = pricing.as_item_price(best[1])
        offered.estimated = to_cents(best[0])
        options.append(
            CheaperOption(key=line.key, product=offered, saves=to_cents(cost - best[0]))
        )
    return options
