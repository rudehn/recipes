from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from ..db import get_session
from ..models import GroceryCheck, PantryItem
from ..schemas import CheaperOption, GroceryList, GroceryMark, GroceryPrices, LinePricing
from ..services.grocery import build_grocery_list
from ..services.identity import Identity
from ..services.kroger import cart, cheaper, pricing

router = APIRouter(prefix="/grocery-list", tags=["grocery-list"])


@router.get("", response_model=GroceryList)
async def get_grocery_list(
    start: date, end: date, session: AsyncSession = Depends(get_session)
):
    """The list, from the database alone.

    No Kroger call is made here, so the page shows what to buy at once and
    asks for prices separately. The list is the product; prices are a
    garnish that must never be able to delay it.
    """
    if end < start:
        raise HTTPException(status_code=422, detail="end must be on or after start")
    return await build_grocery_list(session, start, end)


@router.get("/prices", response_model=GroceryPrices)
async def get_grocery_prices(
    start: date, end: date, session: AsyncSession = Depends(get_session)
):
    """The prices for the same list, fetched after it.

    Rebuilt from the same range so the total honours the same marks. Empty
    rather than an error when pricing is off, no store is set, or Kroger is
    unreachable: a list without prices is the ordinary list.
    """
    if end < start:
        raise HTTPException(status_code=422, detail="end must be on or after start")
    grocery_list = await pricing.attach_prices(
        session, await build_grocery_list(session, start, end)
    )
    return GroceryPrices(
        pricing=grocery_list.pricing,
        lines=[
            LinePricing(
                key=line.key,
                price=line.price,
                hand_picked=line.hand_picked,
                issue=line.issue,
            )
            for line in [*grocery_list.items, *grocery_list.pantry_restock]
        ],
    )


@router.get("/cheaper", response_model=list[CheaperOption])
async def get_cheaper(start: date, end: date, session: AsyncSession = Depends(get_session)):
    """The same things, for less, where the store has them.

    Asked for after the prices, never with them: it costs a search a line,
    and the list and its prices must not wait on it. Empty rather than an
    error whenever it cannot be answered.
    """
    if end < start:
        raise HTTPException(status_code=422, detail="end must be on or after start")
    return await cheaper.cheaper_options(session, await build_grocery_list(session, start, end))


@router.post("/mark", status_code=204)
async def mark_item(data: GroceryMark, session: AsyncSession = Depends(get_session)):
    """Say what a line is this trip: already at home, or still to buy.

    "to_buy" removes the mark rather than storing a third value, so a line
    with nothing to say about it has no row, which is also what a new trip
    leaves behind.
    """
    mark = await session.get(GroceryCheck, data.key)
    if data.status == "to_buy":
        if mark is not None:
            await session.delete(mark)
    elif mark is None:
        # Another phone can mark the line in the same moment. There is one mark
        # to make, so whichever was stored first says it for both.
        try:
            async with session.begin_nested():
                session.add(GroceryCheck(key=data.key, status=data.status))
        except IntegrityError:
            pass
    else:
        mark.status = data.status

    # "Have it" on a pantry-tracked item restocks it: saying there is enough
    # olive oil at home is the pantry's in-stock fact told a different way.
    # Taking the mark off undoes that.
    identity = await Identity.of(session)
    result = await session.execute(select(PantryItem))
    for pantry in result.scalars().all():
        if identity.key(pantry.name) == data.key:
            pantry.in_stock = data.status != "to_buy"
    await session.commit()


@router.post("/new-trip", status_code=204)
async def new_trip(session: AsyncSession = Depends(get_session)):
    """Clear every "have it" mark, and the record of what went to the cart.

    Both are statements about one trip. "Have it" is only true of the week it
    was said in - the avocados that were on the counter are gone by the next
    list. And a new trip is a new cart, so what the old one was sent no longer
    holds anything back.
    """
    await session.execute(delete(GroceryCheck))
    await session.commit()
    await cart.forget_sent(session)
