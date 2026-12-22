"""Putting a grocery list into the shopper's own Kroger cart.

The last step of the trip that the app could not take before. Everything else
in this package reads the catalog on a token the app mints for itself; this
writes to something that belongs to a person, so it runs on a token that
person granted, and that difference drives the whole module.

Three properties of the Cart API shape the design, and all three are
constraints rather than choices:

**It is write-only.** There is no way to read the cart back and no way to
remove anything from it. So the app cannot reconcile, cannot retry safely, and
cannot show what is actually in there. What it can do is say exactly what it
is about to send before it sends it, and remember when it last sent - which is
why `plan` exists as a separate step from `send` rather than as its inside.

**It carries no store.** Items land in whatever cart the shopper's Kroger
account is pointed at, which is not necessarily the store this app prices
against. The two are chosen in different places and neither can see the other,
so the app quotes the store it priced with and says the cart is Kroger's to
place.

**Its grant expires.** An access token lasts half an hour, so it is not worth
a database round trip and is cached in memory here. The refresh token behind
it lasts months and is the shopper's consent made durable, so it lives in
`app_settings` - and Kroger rotates it on every refresh, meaning each renewal
has to be written back or the next one fails.

What gets ordered is not decided here. `pricing.choices` picks the product
for a line, and this module orders that product and no other: a cart that
quietly disagrees with the total on screen is the failure worth designing
against, and it would be invisible until collection. How many is decided
here, from the same arithmetic the estimate used - and then, if the shopper
says otherwise in the review, from the shopper.
"""

import asyncio
import hashlib
import hmac
import logging
import time
import weakref
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ... import config
from ...models import CartSend, CartSentLine, CartSentUse, PantryItem, utcnow
from ...schemas import (
    CartLine,
    CartPlan,
    CartProblem,
    CartRequest,
    CartResult,
    GroceryItem,
    GroceryList,
    LeftOut,
    LineIssue,
    Modality,
    PastedLine,
    PastePlan,
    SentLine,
    UncertainSend,
)
from .. import settings as settings_service
from ..amount import VOLUME, WEIGHT, Measure
from ..grocery import build_grocery_list
from ..identity import Identity
from ..shopping_text import ShoppingText
from ..weights import Weights
from . import pricing
from .client import (
    EXPIRY_MARGIN,
    KrogerAuthRejected,
    KrogerError,
    KrogerUnauthorized,
    KrogerUncertain,
    cart_enabled,
    exchange_code,
    put,
    refresh_user_token,
)
from .products import Product
from .units import fit

log = logging.getLogger(__name__)

CART_ADD_PATH = "/v1/cart/add"

# How the order is to be collected. Kroger takes this per item, though nothing
# in this app has a reason to mix them within one trip.
MODALITIES = ("PICKUP", "DELIVERY")

# How long a sign-in may take before the app stops trusting the round trip.
# Generous, because the middle of it is a real person finding their Kroger
# password, and the state is single-purpose - too short is an error message at
# the end of a successful login.
STATE_TTL_SECONDS = 900


class NotConnected(KrogerError):
    """Nobody has granted this app access to a cart, or the grant is gone.

    Told apart from the other failures because it is the one with an answer
    the shopper can act on: sign in again. Raised in place of a stale token
    rather than after a doomed request, and also *by* a doomed request, since
    a revoked grant is only discovered when it is used.
    """


@dataclass(frozen=True)
class _Access:
    """A shopper's access token, cached for the half hour it lasts."""

    value: str
    expires_at: float

    def fresh(self) -> bool:
        return time.monotonic() < self.expires_at - EXPIRY_MARGIN


_access: _Access | None = None
_access_lock = asyncio.Lock()


def forget_cached_token() -> None:
    """Drop the in-memory access token.

    Called when the connection is deliberately ended or found dead, because
    the access token outlives the refresh token that produced it by up to half
    an hour, and a disconnect that leaves a working token behind has not
    disconnected anything.
    """
    global _access
    _access = None


# ---------------------------------------------------------------- sign-in ---


def _sign(payload: str) -> str:
    return hmac.new(
        config.KROGER_CLIENT_SECRET.encode(), payload.encode(), hashlib.sha256
    ).hexdigest()


def new_state() -> str:
    """A one-use value proving a callback answers a sign-in this app started.

    Signed with the client secret and stamped rather than stored. There is no
    session to keep it in - this app has no users and no server-side session -
    and a signed value needs none: it cannot be forged without the secret, and
    the timestamp bounds how long a captured one is worth replaying. Without
    it, anyone could hand this app's callback a code of their own choosing and
    connect a cart nobody here asked for.
    """
    issued = str(int(time.time()))
    return f"{issued}.{_sign(issued)}"


def valid_state(state: str) -> bool:
    issued, _, signature = state.partition(".")
    if not issued.isdigit() or not signature:
        return False
    if not hmac.compare_digest(signature, _sign(issued)):
        return False
    return 0 <= time.time() - int(issued) <= STATE_TTL_SECONDS


async def connect(session: AsyncSession, code: str) -> None:
    """Trade the code Kroger sent back for a durable connection."""
    token = await exchange_code(code)
    await settings_service.connect_cart(session, token.refresh)
    global _access
    _access = _Access(token.access, time.monotonic() + token.expires_in)


async def disconnect(session: AsyncSession) -> None:
    await settings_service.disconnect_cart(session)
    forget_cached_token()


# ------------------------------------------------------------------ token ---


async def _renew(session: AsyncSession, refresh: str) -> _Access:
    """A new access token, and the rotated refresh token written back.

    A grant Kroger refuses is dropped here rather than reported. It will
    refuse it identically forever, and a connection that cannot be used is
    better shown as disconnected - which is a state the UI already knows how
    to offer a way out of.
    """
    try:
        token = await refresh_user_token(refresh)
    except KrogerAuthRejected as exc:
        log.info("The Kroger cart connection is no longer valid, forgetting it")
        await disconnect(session)
        raise NotConnected("the Kroger cart connection has expired") from exc

    if token.refresh != refresh:
        await settings_service.store_refreshed_token(session, token.refresh)
    return _Access(token.access, time.monotonic() + token.expires_in)


async def _token(session: AsyncSession, stale: str | None = None) -> str:
    """The shopper's access token, renewed when missing, old, or just refused.

    `stale` mirrors `client._access_token`: passing the token that was refused
    makes the renewal conditional, so a request that lost a race uses the
    replacement rather than minting a second one.
    """
    global _access

    cached = _access
    if stale is None and cached is not None and cached.fresh():
        return cached.value

    async with _access_lock:
        cached = _access
        already_replaced = cached is not None and cached.value != stale
        if cached is not None and cached.fresh() and (stale is None or already_replaced):
            return cached.value

        connection = await settings_service.cart_connection(session)
        if connection is None:
            raise NotConnected("no Kroger cart connected")
        _access = await _renew(session, connection.refresh_token)
        return _access.value


# ------------------------------------------------------------------- send ---


def _sendable(grocery_list: GroceryList, resend: set[str]) -> list[GroceryItem]:
    """The lines worth ordering.

    Lines marked "have it" are left out: the thing is already at home, and
    ordering it again is the one mistake the cart cannot be asked to undo.
    Lines already sent are left out for the same reason, unless the shopper
    names them in `resend`.
    """
    again = [line for line in _held_lines(grocery_list) if line.key in resend]
    return [*pricing.to_buy(grocery_list), *again]


def _held_lines(grocery_list: GroceryList) -> list[GroceryItem]:
    """The lines an earlier send already covers."""
    return [
        line
        for line in [*grocery_list.items, *grocery_list.pantry_restock]
        if line.status == "sent" and line.sent is not None
    ]


_locks: weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, asyncio.Lock] = (
    weakref.WeakKeyDictionary()
)


def send_lock() -> asyncio.Lock:
    """The one lock every send, and every answer about one, runs under.

    Planning is under it too, not only the write: a second send has to plan
    against the first one's record or it orders what the first did (ADR 15).
    One per event loop, since a lock belongs to the loop it first waited in
    and the process runs one; the tests run many. It serialises this process
    only, which is the one process there is.
    """
    loop = asyncio.get_running_loop()
    lock = _locks.get(loop)
    if lock is None:
        lock = _locks[loop] = asyncio.Lock()
    return lock


# The sends whose PUT is under way in this process. They are `pending` too,
# but Kroger has not failed to answer yet, so nobody is asked about them.
_in_flight: set[str] = set()


async def uncertain_sends(session: AsyncSession) -> list[UncertainSend]:
    """The sends Kroger has not answered, oldest first.

    One whose PUT is still in progress here is left out: it is not in doubt
    yet, and asking would invite an answer that races the send itself.
    """
    pending = await session.scalars(
        select(CartSend).where(CartSend.state == "pending").order_by(CartSend.sent_at, CartSend.id)
    )
    return [
        UncertainSend(
            id=send.id, sent_at=send.sent_at, names=[row.description for row in send.lines]
        )
        for send in pending
        if send.id not in _in_flight
    ]


def _sent_uses(line: GroceryItem, whole: bool) -> list[CartSentUse]:
    """The meals a line was sent for, as stored: one use per meal and unit.

    What a send covers is what was left to order, so a line partly covered
    before records only the rest; a resent line orders its whole need and
    records all of it.
    """
    held = line.uses if whole or line.remaining_uses is None else line.remaining_uses
    stored: dict[tuple[str, str | None, bool], CartSentUse] = {}
    for use in held:
        key = (use.meal_key, use.unit if use.quantity is not None else None, use.quantity is None)
        row = stored.get(key)
        if row is None:
            row = stored[key] = CartSentUse(
                meal_key=use.meal_key,
                plan_date=use.plan_date,
                recipe_id=use.recipe_id,
                unit=key[1],
                quantity=None if use.quantity is None else 0.0,
            )
        if use.quantity is not None:
            row.quantity = round((row.quantity or 0.0) + use.quantity, 6)
    return list(stored.values())


def spare_of(ordered: "Ordered", quantity: int) -> tuple[str, float] | None:
    """What the packages sent leave over once the meals are met, in the
    dimension of the amount they were sent for; None when that is not clear.

    The need is what was to be covered - all of it for a line sent again -
    scaled by how much more than it was sent, and never less than nothing: a
    count the shopper lowered leaves nothing over rather than a debt. The
    count is what goes to the cart, the shopper's own included.

    A line sold by weight is ordered in units of its size, which is what the
    count and `Fit` both assume, so one unit stands for the size where the
    size is a weight or a volume. Anything else is not clear, and nothing is
    stored: a wrong spare leaves a meal short, which is the failure this
    replaces.
    """
    need = ordered.wanted.need
    product = ordered.choice.product if ordered.choice else None
    if need is None or product is None:
        return None
    fitted = fit(product, need, ordered.wanted.key, ordered.wanted.ingredient)
    if fitted.size is None or fitted.need is None or fitted.need.base <= 0:
        return None
    if fitted.by_weight and fitted.size.dimension not in (WEIGHT, VOLUME):
        return None
    sent = quantity * fitted.size.base
    return need.dimension, max(0.0, need.base * (sent / fitted.need.base - 1))


async def _staple(session: AsyncSession, key: str) -> PantryItem | None:
    identity = await Identity.of(session)
    for staple in await session.scalars(select(PantryItem)):
        if identity.key(staple.name) == key:
            return staple
    return None


async def _put_back_in_stock(session: AsyncSession, row: CartSentLine, item: GroceryItem | None):
    staple = (
        await session.get(PantryItem, item.pantry_item_id)
        if item is not None and item.pantry_item_id is not None
        else None
    )
    if staple is not None and not staple.in_stock:
        staple.in_stock = True
        row.restocked = True


async def _take_out_of_stock(session: AsyncSession, row: CartSentLine) -> None:
    """Undo what the line did to its staple, unless that is no longer true.

    The staple's own fact is all there is to read, so the rule is about what
    it can still tell. It is taken out of stock again only while it is in
    stock: out of stock it has been told so since, by the owner, and that
    stands. And only while no other line that arrived vouches for it, since
    a *newer* send of the same staple is a second reason it is in stock - an
    older one proves nothing, the staple was out when this line was sent. That
    newer line takes over the restock, so taking it back too finishes the job.
    What cannot be told apart is the owner marking it out and then in again, which
    is then taken for the send's doing.
    """
    if not row.restocked:
        return
    staple = await _staple(session, row.key)
    if staple is None or not staple.in_stock:
        return
    vouched = await session.scalar(
        select(CartSentLine)
        .where(
            CartSentLine.key == row.key,
            CartSentLine.id > row.id,
            CartSentLine.received.is_(True),
        )
        .order_by(CartSentLine.id)
        .limit(1)
    )
    if vouched is not None:
        # The staple is in stock now on that line's word as well, so taking
        # it back in turn is what puts the staple out of stock.
        vouched.restocked = True
        await session.flush()
    else:
        staple.in_stock = False


async def begin_send(
    session: AsyncSession,
    grocery_list: GroceryList,
    planned: "Planned",
    send_id: str,
    modality: str,
    resend: list[str],
    result: CartResult,
) -> CartSend:
    """Remember what is about to go, and for which meals, before Kroger is
    asked, so that whatever happens next the lines are held back (ADR 15).

    One send, with a line per product and a use per meal it was for, and the
    spare its packages leave. It is `pending` until Kroger answers. A staple
    that was out of stock is back in stock once it is sent, and its line says
    so: taking the line back can then take that back too. Committed, so no
    write transaction is open while Kroger is asked.
    """
    by_key = {line.key: line for line in [*grocery_list.items, *grocery_list.pantry_restock]}
    again = set(resend)
    send = CartSend(
        id=send_id,
        start=grocery_list.start,
        end=grocery_list.end,
        modality=modality,
        state="pending",
        sent_at=utcnow(),
    )
    for ordered in planned.ordered:
        line = ordered.line
        item = by_key.get(line.key)
        spare = spare_of(ordered, line.quantity)
        row = CartSentLine(
            key=line.key,
            upc=line.upc,
            description=line.description,
            quantity=line.quantity,
            spare_dimension=spare[0] if spare else None,
            spare_base=spare[1] if spare else None,
            uses=_sent_uses(item, line.key in again) if item is not None else [],
        )
        await _put_back_in_stock(session, row, item)
        send.lines.append(row)
    send.result = result.model_copy(update={"sent_at": send.sent_at}).model_dump_json()
    session.add(send)
    await session.commit()
    return send


async def take_back(session: AsyncSession, send: CartSend) -> None:
    """Forget a send, and what it did to its staples."""
    for row in send.lines:
        row.received = False
    await session.flush()
    for row in send.lines:
        await _take_out_of_stock(session, row)
    await session.delete(send)
    await session.commit()


def _stored(send: CartSend) -> CartResult:
    """The answer a send was given, again."""
    if send.result:
        result = CartResult.model_validate_json(send.result)
    else:
        result = CartResult(outcome="sent", send_id=send.id, added=len(send.lines))
    if send.state == "pending":
        return result.model_copy(update={"outcome": "uncertain"})
    return result


async def submit(session: AsyncSession, request: CartRequest) -> CartResult:
    """Send the list for a range of days, once.

    Under the lock throughout: the list is planned against whatever an
    earlier send recorded, the send is stored `pending` and committed, and
    only then is Kroger asked. A failure Kroger definitely did not act on
    deletes the send again and is raised. One that may have landed - and
    anything unexpected, a dropped request included - leaves it pending, its
    lines held back and the shopper asked, because the cart cannot be read to
    find out and ordering twice cannot be undone.
    """
    send_id = str(request.send_id)
    async with send_lock():
        found = await session.get(CartSend, send_id, populate_existing=True)
        if found is not None:
            return _stored(found)
        # Ahead of the planning: it costs Kroger calls a disconnected app
        # cannot use, and nothing is stored for a send that cannot be made.
        if await settings_service.cart_connection(session) is None:
            raise NotConnected("No Kroger account is connected")

        grocery_list = await build_grocery_list(session, request.start, request.end)
        planned = await plan_send(
            session, grocery_list, request.quantities, request.resend, request.skip
        )
        plan = planned.plan
        if not plan.lines:
            # Nothing is stored. A send of nothing would hold back no meal
            # and be asked about for no reason.
            return CartResult(
                outcome="nothing", send_id=send_id, added=0, left_out=plan.left_out, sent=plan.sent
            )

        result = CartResult(
            outcome="sent",
            send_id=send_id,
            added=len(plan.lines),
            left_out=plan.left_out,
            sent=plan.sent,
        )
        stored = await begin_send(
            session, grocery_list, planned, send_id, request.modality, request.resend, result
        )
        _in_flight.add(send_id)
        try:
            await send(session, plan.lines, request.modality)
        except KrogerUncertain as exc:
            log.warning("Kroger did not answer the send %s: %s", send_id, exc)
            await settings_service.record_cart_send(session)
            return result.model_copy(update={"outcome": "uncertain", "sent_at": stored.sent_at})
        except KrogerError:
            await take_back(session, stored)
            raise
        finally:
            _in_flight.discard(send_id)
        stored.state = "sent"
        await session.commit()
        await settings_service.record_cart_send(session)
        return result.model_copy(update={"sent_at": stored.sent_at})


async def resolve(session: AsyncSession, send_id: str, arrived: bool) -> str | None:
    """The shopper's word on whether an uncertain send arrived.

    Yes makes it `sent`. No takes it back: its lines are to buy again and a
    staple it restocked is out of stock again. None when there is no such send.
    Only a `pending` send is acted on, and that is checked after the lock is
    taken: another device may have answered, or the send itself may have
    finished, while this waited, and a stale answer must not undo it. Then
    nothing changes and the send's current state is returned.
    """
    async with send_lock():
        found = await session.get(CartSend, send_id, populate_existing=True)
        if found is None:
            return None
        if found.state != "pending":
            return found.state
        if arrived:
            found.state = "sent"
            await session.commit()
            return "sent"
        await take_back(session, found)
        return "removed"


async def set_received(session: AsyncSession, ids: list[int], received: bool) -> int:
    """Say that lines did, or did not, arrive; a line that restocked a staple
    moves the staple with it."""
    async with send_lock():
        rows = list(
            await session.scalars(
                select(CartSentLine).where(CartSentLine.id.in_(ids)).execution_options(
                    populate_existing=True
                )
            )
        )
        for row in rows:
            row.received = received
        await session.flush()
        for row in rows:
            if not received:
                await _take_out_of_stock(session, row)
            elif row.restocked:
                staple = await _staple(session, row.key)
                if staple is not None and not staple.in_stock:
                    staple.in_stock = True
        await session.commit()
        return len(rows)


@dataclass(frozen=True)
class Planned:
    """A plan, and what became of each line that is to go: the product it was
    worked out against is what the spare is worked out from."""

    plan: CartPlan
    ordered: list["Ordered"]


async def plan(
    session: AsyncSession,
    grocery_list: GroceryList,
    quantities: dict[str, int] | None = None,
    resend: list[str] | None = None,
) -> CartPlan:
    """Exactly what sending this list would order. See `plan_send`."""
    return (await plan_send(session, grocery_list, quantities, resend)).plan


async def plan_send(
    session: AsyncSession,
    grocery_list: GroceryList,
    quantities: dict[str, int] | None = None,
    resend: list[str] | None = None,
    skip: list[str] | None = None,
) -> Planned:
    """Exactly what sending this list would order.

    Shown before anything is sent, because nothing can be taken back out
    afterwards. It carries the quantities as well as the products: those are
    worked out from the week's meals and can differ from one, and "3 × Kroger
    Boneless Chicken Thighs" is a number worth reading before it is ordered.
    The amount that number is meant to cover travels with it, so it can be
    checked rather than trusted.

    `quantities` are counts the shopper set by hand, by line key, and they
    replace the worked-out ones for the lines they name. Only the count is
    theirs to set: the product is still this app's choice, so a key the plan
    does not carry cannot smuggle anything in and is simply ignored.

    Lines earlier sends already cover are left out and listed as `sent`,
    unless `resend` names them. The cart cannot be read, so what was sent for
    which meals is the only thing standing between a second send and two of
    everything; the shopper who really does want a second bag says so. A line
    partly covered orders only the rest.

    Lines that cannot be sent are named rather than counted. "2 not sent" is a
    number the shopper cannot act on; "parsley, bay leaf" is a shopping list.
    Each says why: a product the store is out of today is matched and priced
    and still cannot be ordered, and "buy it the usual way" is the wrong
    advice for a shelf that is merely empty this morning.
    """
    store = await settings_service.selected_store(session)
    again = set(resend or [])
    sent = [
        SentLine(
            key=line.key,
            name=line.name,
            description=line.sent.description,
            quantity=line.sent.quantity,
            sent_at=line.sent.sent_at,
        )
        for line in _held_lines(grocery_list)
        if line.sent is not None and line.key not in again
    ]
    left = set(skip or [])
    lines = [line for line in _sendable(grocery_list, again) if line.key not in left]
    if store is None or not lines:
        return Planned(
            CartPlan(
                lines=[],
                left_out=[
                    LeftOut(key=line.key, name=line.name, amounts=line.amounts, problem="no_match")
                    for line in lines
                ],
                sent=sent,
            ),
            [],
        )

    ingredients = await pricing.ingredients_of(session, {line.key for line in lines})
    ordered = await _order(
        session,
        [_wanted(line, ingredients[line.key], line.key in again) for line in lines],
        store.location_id,
        quantities or {},
    )
    going = [o for o in ordered if o.line is not None]
    return Planned(
        CartPlan(lines=[o.line for o in going], left_out=left_out(ordered), sent=sent),
        going,
    )


@dataclass(frozen=True)
class Wanted:
    """One thing to order, whichever list asked for it.

    `need` is the amount to cover, and the count is worked out from it
    against the package. `packages` is a count stated outright instead, as a
    pasted "eggs x2" does, and is sent as it stands. `measured` says whether
    an amount was asked for at all: a line with none is one package without
    that being a problem, while a line whose amount cannot be related to the
    package is one package by default, and says so.
    """

    key: str
    name: str
    need: Measure | None
    measured: bool
    packages: int | None = None
    amounts: tuple[str, ...] = ()
    issue: LineIssue | None = None
    # What amounts of it weigh, as the food the owner chose; None weighs it
    # as its default food.
    ingredient: Weights | None = None


@dataclass(frozen=True)
class Ordered:
    """What became of one `Wanted`: the line to send, or why there is none."""

    wanted: Wanted
    choice: pricing.Choice | None
    line: CartLine | None
    problem: CartProblem | None


def unavailable(product: Product) -> list[Modality]:
    """The ways of collecting a product Kroger says this store does not offer.
    Silence is not a no."""
    gone: list[Modality] = []
    if product.pickup is False:
        gone.append("PICKUP")
    if product.delivery is False:
        gone.append("DELIVERY")
    return gone


def left_out(ordered: list[Ordered]) -> list[LeftOut]:
    """The things that will not go, in the order they were asked for."""
    return [
        LeftOut(
            key=o.wanted.key,
            name=o.wanted.name,
            amounts=list(o.wanted.amounts),
            problem=o.problem,
        )
        for o in ordered
        if o.problem is not None
    ]


def _wanted(line: GroceryItem, ingredient: Weights, whole: bool = False) -> Wanted:
    """A line as something to order: what is still to cover of it, or all of
    it for a line resent."""
    return Wanted(
        key=line.key,
        name=line.name,
        need=pricing.needed(line, ingredient) if whole else pricing.to_cover(line, ingredient),
        ingredient=ingredient,
        measured=pricing.measured(line, whole=whole),
        # What the shopper reads is what is still to get, not the whole need
        # of a line partly covered - unless it is being sent again whole.
        amounts=tuple(line.amounts if whole or not line.still else line.still),
        issue=line.issue,
    )


async def _order(
    session: AsyncSession,
    wanted: list[Wanted],
    location_id: str,
    overrides: dict[str, int],
    any_department: bool = False,
) -> list[Ordered]:
    """Which product each thing is, how many of it, and whether it can go.

    The one place both a grocery list and a pasted list are turned into cart
    lines, so the two cannot come to differ on what "orderable" means.
    `overrides` are counts the shopper set by hand, by key; they replace the
    worked-out count and cannot put a product in the cart the plan did not
    already choose.
    """
    chosen = await pricing.choices_for(
        session, {w.key: w.need for w in wanted}, location_id, any_department
    )
    ordered: list[Ordered] = []
    for item in wanted:
        choice = chosen.get(item.key)
        product = choice.product if choice else None
        # The UPC is what the cart is addressed by, and it is not the product
        # id. A product without one cannot be ordered even though it priced.
        if product is None:
            ordered.append(Ordered(item, choice, None, "no_match"))
            continue
        if not product.upc:
            ordered.append(Ordered(item, choice, None, "not_orderable"))
            continue
        if not product.in_stock:
            ordered.append(Ordered(item, choice, None, "out_of_stock"))
            continue
        fitted = fit(product, item.need, item.key, item.ingredient)
        worked_out = item.packages if item.packages is not None else fitted.packages
        # A count that could not be worked out is one by default, and says so:
        # the stepper is the shopper's to use, knowingly.
        unsized = item.measured and not fitted.sized
        line = CartLine(
            key=item.key,
            name=item.name,
            upc=product.upc,
            description=product.description,
            size=product.size,
            quantity=overrides.get(item.key, worked_out),
            amounts=list(item.amounts),
            issue="unsized" if unsized else item.issue,
            image=product.image,
            unavailable=unavailable(product),
        )
        ordered.append(Ordered(item, choice, line, None))
    return ordered


def _wanted_from_paste(read: ShoppingText, removed: set[str]) -> list[Wanted]:
    return [
        Wanted(
            key=item.key,
            name=item.name,
            need=item.need,
            measured=item.need is not None,
            packages=item.packages,
            amounts=(item.amount,) if item.amount else (),
        )
        for item in read.lines
        if item.key not in removed
    ]


async def order_pasted(
    session: AsyncSession,
    read: ShoppingText,
    location_id: str,
    quantities: dict[str, int] | None = None,
    removed: list[str] | None = None,
) -> list[Ordered]:
    """What a pasted shopping list would order, line by line, in its order.

    Its own path to the cart, and nothing else's: it is not a grocery list,
    so it holds nothing back that a grocery list sent, and records
    nothing that would hold a grocery list's lines back in turn. Products are
    chosen from every department, since a shopping list has paper towels on
    it, and a choice made here is remembered by key like any other.
    """
    return await _order(
        session,
        _wanted_from_paste(read, set(removed or [])),
        location_id,
        quantities or {},
        any_department=True,
    )


def paste_plan(ordered: list[Ordered], read: ShoppingText) -> PastePlan:
    lines = []
    for o in ordered:
        product = o.choice.product if o.choice else None
        lines.append(
            PastedLine(
                key=o.wanted.key,
                name=o.wanted.name,
                quantity=o.line.quantity if o.line else (o.wanted.packages or 1),
                amount=o.wanted.amounts[0] if o.wanted.amounts else None,
                product=pricing.as_item_price(product) if product else None,
                hand_picked=o.choice.hand_picked if o.choice else False,
                problem=o.problem,
                issue=o.line.issue if o.line else None,
                unavailable=unavailable(product) if product else [],
            )
        )
    return PastePlan(lines=lines, ticked=read.ticked)


async def send(session: AsyncSession, lines: list[CartLine], modality: str) -> None:
    """Add the lines to the cart, renewing the token once if it is refused.

    One call for the whole list: the API takes the items together, so a trip
    is a single write and cannot half-succeed across separate requests.
    """
    if not cart_enabled():
        raise NotConnected("adding to a Kroger cart is not configured")
    if not lines:
        return

    payload = {
        "items": [
            {"upc": line.upc, "quantity": line.quantity, "modality": modality}
            for line in lines
        ]
    }

    token = await _token(session)
    # Nothing of the session's may be open while Kroger is asked, which can
    # take as long as the timeout: a transaction held that long locks the
    # database against every other request.
    await session.commit()
    try:
        await put(CART_ADD_PATH, payload, token)
    except KrogerUnauthorized:
        # Half an hour is Kroger's stated lifetime, not a promise, and the
        # same reasoning as the app token applies: the request that finds out
        # should recover rather than report it.
        log.info("Kroger refused the cart token before its stated expiry, renewing")
        token = await _token(session, stale=token)
        await session.commit()
        try:
            await put(CART_ADD_PATH, payload, token)
        except KrogerUnauthorized as exc:
            # Refused on a token minted seconds ago, so it is the grant that
            # is wrong rather than the token.
            await disconnect(session)
            raise NotConnected("the Kroger cart connection was refused") from exc
