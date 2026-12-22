from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..db import get_session
from ..models import GroceryMarkRow, PantryItem
from ..schemas import CheaperOption, GroceryList, GroceryMark, GroceryPrices, LinePricing
from ..services.grocery import build_grocery_list
from ..services.identity import Identity
from ..services.kroger import cheaper, pricing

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
    """Say what a line is on these days: already at home, or still to buy.

    "have" is stored against the days it was said for, unless a mark already
    covers all of them. "to_buy" removes every mark that shares a day with
    them, so unmarking from any list that shows a mark clears it, and a line
    with nothing to say about it has no row. For a staple, "to_buy" puts it
    out of stock and removes every mark it has, whatever days they are for.
    """
    if data.status == "to_buy":
        await session.execute(
            delete(GroceryMarkRow).where(
                GroceryMarkRow.key == data.key,
                GroceryMarkRow.start <= data.end,
                GroceryMarkRow.end >= data.start,
            )
        )
    else:
        covering = await session.scalar(
            select(GroceryMarkRow.id)
            .where(
                GroceryMarkRow.key == data.key,
                GroceryMarkRow.start <= data.start,
                GroceryMarkRow.end >= data.end,
            )
            .limit(1)
        )
        if covering is None:
            session.add(
                GroceryMarkRow(
                    key=data.key, status=data.status, start=data.start, end=data.end
                )
            )

    # "Have it" on a pantry-tracked item restocks it: saying there is enough
    # olive oil at home is the pantry's in-stock fact told a different way.
    # Taking the mark off undoes that.
    identity = await Identity.of(session)
    result = await session.execute(select(PantryItem))
    for pantry in result.scalars().all():
        if identity.key(pantry.name) == data.key:
            pantry.in_stock = data.status != "to_buy"
            if data.status == "to_buy":
                # Out of stock is always to buy, so a "have it" for any other
                # days would keep it off the list it is now on: all of them
                # go, as when the pantry says it is out (`_forget_mark`).
                await session.execute(
                    delete(GroceryMarkRow).where(GroceryMarkRow.key == data.key)
                )
    await session.commit()
