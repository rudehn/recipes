"""Sending a grocery list to a real Kroger cart.

Almost everything worth proving here comes from one property of the Cart API:
it is write-only. Nothing can be read back and nothing can be removed, so a
wrong send is permanent in a way a wrong price is not. That makes the
interesting tests the ones about what is *not* sent - ticked-off lines,
unmatched lines, a list sent on a connection that is no longer valid - and
about the quantities, since ordering three of something is as irreversible as
ordering the wrong thing.

The sign-in is the other half. It is a browser round trip through a third
party, which is the one place this app takes instructions from outside, so the
state check is tested as the security control it is rather than as plumbing.
"""

import asyncio
import time
import uuid
from datetime import date

import httpx
import pytest
from sqlalchemy import select

from app import config
from app.db import session_factory
from app.models import (
    AppSettings,
    CartSend,
    CartSentLine,
    CartSentUse,
    GroceryMarkRow,
    Ingredient,
    IngredientProductMatch,
    MealPlanEntry,
    PantryItem,
    Recipe,
)
from app.schemas import CartRequest
from app.services import weights
from app.services.amount import COUNT, WEIGHT, Measure
from app.services.kroger import cart, pricing
from app.services.kroger import client as kroger
from app.services.kroger.products import Product

LOCATION = "01400765"
DAY = date(2026, 8, 17)
RANGE = f"start={DAY}&end={DAY}"

_real_get = httpx.AsyncClient.get
_real_put = httpx.AsyncClient.put
_real_post = httpx.AsyncClient.post


def catalog_entry(
    product_id: str,
    description: str,
    size: str = "5 lb",
    sold_by: str = "UNIT",
    categories: list[str] | None = None,
    stock: str | None = None,
    fulfillment: dict | None = None,
):
    item: dict = {"size": size, "soldBy": sold_by, "price": {"regular": 2.59}}
    if stock is not None:
        item["inventory"] = {"stockLevel": stock}
    if fulfillment is not None:
        item["fulfillment"] = fulfillment
    return {
        "productId": product_id,
        "upc": f"00011110{product_id}",
        "description": description,
        "categories": categories or ["Baking Goods"],
        "items": [item],
    }


FLOUR_PICTURE = "https://www.kroger.com/product/images/thumbnail/front/0001111000001"

CATALOG = {
    # With pictures as Kroger sends them: perspectives, each in sizes.
    "flour": {
        **catalog_entry("0001", "Kroger® All Purpose Flour"),
        "images": [
            {
                "perspective": "back",
                "sizes": [{"size": "thumbnail", "url": "https://example.test/back"}],
            },
            {
                "perspective": "front",
                "featured": True,
                "sizes": [
                    {"size": "xlarge", "url": "https://example.test/xlarge"},
                    {"size": "thumbnail", "url": FLOUR_PICTURE},
                ],
            },
        ],
    },
    "sugar": catalog_entry("0002", "Kroger® Granulated Sugar", size="4 lb"),
    # No UPC at all. It prices, and it still cannot be ordered.
    "yeast": {**catalog_entry("0003", "Kroger® Active Dry Yeast"), "upc": ""},
    "milk": catalog_entry("0004", "Kroger® Whole Milk", size="1 gal"),
    "egg": catalog_entry("0005", "Kroger® Grade A Large Eggs", size="12 ct"),
    # Produce too, and its "1 ct" is a bulb where a recipe counts cloves.
    # Kroger's search answers "garlic clove" with garlic, and so does this.
    "garlic": catalog_entry("0006", "Garlic", size="1 ct", categories=["Produce"]),
    "garlic clove": catalog_entry("0006", "Garlic", size="1 ct", categories=["Produce"]),
    # Produce sold by the each: the shop's piece is the recipe's piece.
    "avocado": catalog_entry("0007", "Fresh Hass Avocado", size="1 each", categories=["Produce"]),
    # Matched, priced, and not on the shelf today.
    "butter": catalog_entry("0008", "Kroger® Butter", stock="TEMPORARILY_OUT_OF_STOCK"),
    # Kroger says this one is not collected at this store, and says nothing
    # of delivery.
    "pasta": catalog_entry("0010", "Kroger® Pasta", size="1 lb", fulfillment={"curbside": False}),
    "saffron": None,
    # Not food, and on every shopping list.
    "paper towel": catalog_entry(
        "0009", "Bounty® Paper Towels", size="6 ct", categories=["Household"]
    ),
}


class FakeKroger:
    """Stands in for the products, token, and cart endpoints together.

    One fake rather than three, because the tests that matter here span them:
    a cart write that is refused has to reach back to the token endpoint, and
    the point is that it does.
    """

    def __init__(self) -> None:
        self.carts: list[dict] = []
        self.tokens: list[dict] = []
        # Access tokens the cart endpoint will refuse, so the retry path can
        # be driven without waiting out an expiry.
        self.reject_access: set[str] = set()
        # Set to make the token endpoint refuse the grant outright, the way it
        # does for a spent code or a revoked refresh token.
        self.reject_grant = False
        self.issued = 0
        self.granted = 0
        # How a cart write is made to misbehave: an error to raise instead of
        # answering, a time to take, an event to wait on, and how many are in
        # flight at once.
        self.put_error: Exception | None = None
        self.put_errors: list[Exception | None] = []
        self.put_delay = 0.0
        self.put_gate: asyncio.Event | None = None
        self.put_entered = asyncio.Event()
        self.put_status: int | None = None
        self.active = 0
        self.most_active = 0

    def token(self, form: dict) -> httpx.Response:
        request = httpx.Request("POST", kroger.API_BASE + kroger.TOKEN_PATH)
        self.tokens.append(form)
        if self.reject_grant and form["grant_type"] != "client_credentials":
            return httpx.Response(400, json={"error": "invalid_grant"}, request=request)

        self.issued += 1
        body: dict = {"access_token": f"access-{self.issued}", "expires_in": 1800}
        if form["grant_type"] in {"authorization_code", "refresh_token"}:
            # Kroger rotates the refresh token on every exchange, so each
            # response carries a different one.
            self.granted += 1
            body["refresh_token"] = f"refresh-{self.granted}"
        return httpx.Response(200, json=body, request=request)

    def products(self, params: dict | None) -> httpx.Response:
        params = params or {}
        request = httpx.Request("GET", kroger.API_BASE + "/v1/products")
        if "filter.productId" in params:
            wanted = set(params["filter.productId"].split(","))
            data = [e for e in CATALOG.values() if e and e["productId"] in wanted]
            return httpx.Response(200, json={"data": data}, request=request)
        entry = CATALOG.get(params.get("filter.term", ""))
        return httpx.Response(200, json={"data": [entry] if entry else []}, request=request)

    async def cart_add(self, payload: dict, headers: dict) -> httpx.Response:
        request = httpx.Request("PUT", kroger.API_BASE + cart.CART_ADD_PATH)
        token = (headers or {}).get("Authorization", "").removeprefix("Bearer ")
        self.active += 1
        self.most_active = max(self.most_active, self.active)
        try:
            self.put_entered.set()
            if self.put_gate is not None:
                await self.put_gate.wait()
            if self.put_delay:
                await asyncio.sleep(self.put_delay)
            if token in self.reject_access:
                return httpx.Response(401, json={"errors": {}}, request=request)
            error = self.put_errors.pop(0) if self.put_errors else self.put_error
            if error is not None:
                raise error
            if self.put_status is not None:
                return httpx.Response(self.put_status, json={}, request=request)
            self.carts.append(payload)
            return httpx.Response(204, request=request)
        finally:
            self.active -= 1


@pytest.fixture
def fake(monkeypatch):
    stub = FakeKroger()

    async def fake_post(self, path, data=None, **kwargs):
        # The test client posts to the app through httpx too, so this has to
        # let anything that is not Kroger past.
        if not str(self.base_url).startswith(kroger.API_BASE):
            return await _real_post(self, path, data=data, **kwargs)
        return stub.token(data or {})

    async def fake_get(self, path, params=None, headers=None, **kwargs):
        if not str(self.base_url).startswith(kroger.API_BASE):
            return await _real_get(self, path, params=params, headers=headers, **kwargs)
        return stub.products(params)

    async def fake_put(self, path, json=None, headers=None, **kwargs):
        if not str(self.base_url).startswith(kroger.API_BASE):
            return await _real_put(self, path, json=json, headers=headers, **kwargs)
        return await stub.cart_add(json or {}, headers or {})

    monkeypatch.setattr(httpx.AsyncClient, "post", fake_post)
    monkeypatch.setattr(httpx.AsyncClient, "get", fake_get)
    monkeypatch.setattr(httpx.AsyncClient, "put", fake_put)
    monkeypatch.setattr(config, "KROGER_CLIENT_ID", "test-id")
    monkeypatch.setattr(config, "KROGER_CLIENT_SECRET", "test-secret")
    monkeypatch.setattr(config, "KROGER_REDIRECT_URI", "https://recipes.test/api/cart/callback")
    monkeypatch.setattr(kroger, "_token", None)
    cart.forget_cached_token()
    return stub


async def seed(
    ingredients: list[str],
    *,
    store: bool = True,
    connected: bool = True,
    quantity: float = 1,
    unit: str | None = "cup",
) -> None:
    async with session_factory() as session:
        recipe = Recipe(title="Test bake", servings=4)
        recipe.ingredients = [
            Ingredient(name=name, quantity=quantity, unit=unit, position=i)
            for i, name in enumerate(ingredients)
        ]
        session.add(recipe)
        await session.flush()
        session.add(MealPlanEntry(plan_date=DAY, meal="dinner", recipe_id=recipe.id))
        settings = AppSettings(id=1)
        if store:
            settings.kroger_location_id = LOCATION
            settings.kroger_location_name = "Kroger - Kroger Riverside"
            settings.kroger_location_address = "601 Woodman Dr, Dayton, OH 45431"
            settings.kroger_location_chain = "KROGER"
        if connected:
            settings.kroger_refresh_token = "refresh-stored"
        session.add(settings)
        await session.commit()


async def send(client, **body) -> httpx.Response:
    body = {"send_id": str(uuid.uuid4()), **body}
    return await client.post(
        "/api/cart/add", json={"start": str(DAY), "end": str(DAY), **body}
    )


# ------------------------------------------------------------- being off ---


async def test_the_feature_is_off_without_a_redirect_uri(client, fake, monkeypatch):
    """Credentials are enough to read prices and not enough to write a cart.
    The sign-in is a browser round trip and has to come back somewhere Kroger
    already knows about."""
    monkeypatch.setattr(config, "KROGER_REDIRECT_URI", "")

    body = (await client.get("/api/cart/status")).json()

    assert body == {
        "configured": False,
        "connected": False,
        "connected_at": None,
        "last_sent_at": None,
        "uncertain": [],
        "redirect_uri": "",
    }
    assert (await client.get("/api/cart/sign-in")).status_code == 503
    assert (await send(client)).status_code == 503


async def test_status_separates_not_set_up_from_not_signed_in(client, fake):
    """The two need telling apart because only the second has a button that
    fixes it."""
    await seed(["flour"], connected=False)

    body = (await client.get("/api/cart/status")).json()

    assert body["configured"] is True
    assert body["connected"] is False
    # Reported so the settings page can show the one string that has to be
    # registered on the Kroger app. A mismatch is refused by Kroger before the
    # browser comes back, so nothing here can detect it.
    assert body["redirect_uri"] == "https://recipes.test/api/cart/callback"


# --------------------------------------------------------------- sign-in ---


async def test_the_sign_in_url_asks_only_for_cart_access(client, fake):
    """A consent screen that lists scopes the feature never uses overstates
    what is being handed over."""
    url = (await client.get("/api/cart/sign-in")).json()["url"]

    assert url.startswith(kroger.API_BASE + kroger.AUTHORIZE_PATH)
    assert "scope=cart.basic%3Awrite" in url
    assert "product.compact" not in url
    assert "response_type=code" in url
    assert "redirect_uri=https%3A%2F%2Frecipes.test%2Fapi%2Fcart%2Fcallback" in url


async def test_a_callback_this_app_did_not_start_is_discarded(client, fake):
    """The one place the app takes instructions from outside. Without the
    state check, anyone could hand this callback a code and connect a cart
    nobody here asked for."""
    resp = await client.get("/api/cart/callback?code=abc&state=1755400000.deadbeef")

    assert resp.status_code == 303
    assert resp.headers["location"] == "/settings?kroger=stale"
    assert (await client.get("/api/cart/status")).json()["connected"] is False


async def test_a_state_that_has_gone_stale_is_refused(client, fake, monkeypatch):
    """Signed is not enough. A captured callback URL stays valid forever
    otherwise."""
    state = cart.new_state()
    monkeypatch.setattr(time, "time", lambda: time.monotonic() + 1e9)

    resp = await client.get(f"/api/cart/callback?code=abc&state={state}")

    assert resp.headers["location"] == "/settings?kroger=stale"


async def test_signing_in_stores_the_connection(client, fake):
    state = cart.new_state()

    resp = await client.get(f"/api/cart/callback?code=the-code&state={state}")

    assert resp.status_code == 303
    assert resp.headers["location"] == "/settings?kroger=connected"

    grant = next(t for t in fake.tokens if t["grant_type"] == "authorization_code")
    assert grant["code"] == "the-code"
    # Kroger checks this matches the URI the browser was sent to.
    assert grant["redirect_uri"] == "https://recipes.test/api/cart/callback"

    status = (await client.get("/api/cart/status")).json()
    assert status["connected"] is True
    assert status["connected_at"] is not None


async def test_declining_at_kroger_comes_back_quietly(client, fake):
    """Changing your mind at the consent screen is a decision, not a fault."""
    resp = await client.get("/api/cart/callback?error=access_denied&state=x")

    assert resp.headers["location"] == "/settings?kroger=declined"


async def test_disconnecting_forgets_the_token_and_the_cached_one(client, fake):
    """An access token outlives the refresh token that made it by up to half
    an hour, so leaving it cached leaves the cart writable after a disconnect."""
    await seed(["flour"])
    await send(client)
    assert cart._access is not None

    assert (await client.delete("/api/cart/connection")).status_code == 204

    assert cart._access is None
    assert (await client.get("/api/cart/status")).json()["connected"] is False


# ------------------------------------------------------------ what is sent ---


async def test_the_list_reaches_the_cart_as_upcs(client, fake):
    await seed(["flour", "sugar"])

    resp = await send(client)

    assert resp.status_code == 200
    assert resp.json()["added"] == 2
    assert fake.carts == [
        {
            "items": [
                {"upc": "000111100001", "quantity": 1, "modality": "PICKUP"},
                {"upc": "000111100002", "quantity": 1, "modality": "PICKUP"},
            ]
        }
    ]


async def test_delivery_can_be_asked_for_instead(client, fake):
    await seed(["flour"])

    await send(client, modality="DELIVERY")

    assert fake.carts[0]["items"][0]["modality"] == "DELIVERY"


async def test_a_modality_kroger_does_not_have_is_refused(client, fake):
    await seed(["flour"])

    assert (await send(client, modality="CURBSIDE")).status_code == 422
    assert fake.carts == []


async def test_lines_already_at_home_are_not_ordered(client, fake):
    """The whole reason the mark exists: three avocados on the counter must
    not become six."""
    await seed(["flour", "sugar"])
    async with session_factory() as session:
        session.add(GroceryMarkRow(key="flour", status="have", start=DAY, end=DAY))
        await session.commit()

    resp = await send(client)

    assert resp.json()["added"] == 1
    assert [i["upc"] for i in fake.carts[0]["items"]] == ["000111100002"]


async def test_lines_that_cannot_be_ordered_are_named_not_counted(client, fake):
    """Saffron matches nothing and the yeast entry has no UPC, which is what
    the cart is addressed by. "2 not sent" is not something a shopper can act
    on; two names are."""
    await seed(["flour", "saffron", "yeast"])

    resp = await send(client)

    assert resp.json()["added"] == 1
    assert resp.json()["left_out"] == [
        {"key": "saffron", "name": "saffron", "amounts": ["1 cup"], "problem": "no_match"},
        {"key": "yeast", "name": "yeast", "amounts": ["1 cup"], "problem": "not_orderable"},
    ]


async def test_a_week_needing_more_than_one_package_orders_more_than_one(client, fake):
    """Twelve pounds of flour against a 5 lb bag is three bags. Ordering one
    is the quiet failure: the price said twelve pounds and the cart holds
    five."""
    await seed(["flour"], quantity=12, unit="lb")

    await send(client)

    assert fake.carts[0]["items"][0]["quantity"] == 3


async def test_produce_sold_by_the_each_is_counted(client, fake):
    """Three avocados against "1 each" in Produce is three, without a list
    having to say so. Garlic is in the same department but its "1 ct" is a
    bulb, and a recipe counts cloves - so it stays at one below."""
    await seed(["avocado"], quantity=3, unit=None)

    await send(client)

    assert fake.carts[0]["items"][0]["quantity"] == 3


async def test_a_countable_ingredient_is_not_multiplied_by_default(client, fake):
    """Six cloves against Kroger's "1 ct" bulb is not six bulbs - the two
    count different things - so the fallback is one. Garlic is produce, so
    this is the produce rule being refused rather than never reached."""
    await seed(["garlic cloves"], quantity=6, unit=None)

    await send(client)

    assert fake.carts[0]["items"][0]["quantity"] == 1


async def test_cloves_merged_into_garlic_are_not_ordered_as_bulbs(client, fake):
    """The merge takes "clove" out of the ingredient's name, and with it went
    the only sign that a count of it is not a count of bulbs."""
    await seed(["garlic cloves", "garlic"], quantity=3, unit=None)
    merged = await client.post(
        "/api/ingredients/merges", json={"from_key": "garlic-clove", "to_key": "garlic"}
    )
    assert merged.status_code == 204, merged.text

    await send(client)

    assert [line["quantity"] for line in fake.carts[0]["items"]] == [1]


async def test_an_ingredient_counted_in_the_shops_own_pieces_is_multiplied(client, fake):
    """Eggs are the exception that proves it: a recipe's egg and Kroger's
    "12 ct" count the same thing, so twenty of them is two cartons."""
    await seed(["egg"], quantity=20, unit=None)

    await send(client)

    assert fake.carts[0]["items"][0]["quantity"] == 2


async def test_a_volume_is_weighed_before_it_is_counted_against_a_bag(client, fake):
    """Twenty-four cups of flour is three kilos, which a five pound bag does
    not hold. This used to order one bag: the quantity only knew how to
    divide a weight by a weight, while the ranking beside it had already
    converted the cups."""
    await seed(["flour"], quantity=24, unit="cup")

    await send(client)

    assert fake.carts[0]["items"][0]["quantity"] == 2


async def test_a_volume_against_a_volume_needs_no_density(client, fake):
    """Six quarts of milk against a gallon jug is two jugs."""
    await seed(["milk"], quantity=6, unit="quart")

    await send(client)

    assert fake.carts[0]["items"][0]["quantity"] == 2


async def test_the_shopper_can_set_a_count_by_hand(client, fake):
    """The arithmetic is bounded by the density table, and a person reading
    the review can do the sum it could not. Only the count is theirs: the
    product still comes from the plan."""
    await seed(["flour", "sugar"])

    resp = await send(client, quantities={"flour": 3})

    assert resp.status_code == 200
    by_upc = {i["upc"]: i["quantity"] for i in fake.carts[0]["items"]}
    assert by_upc == {"000111100001": 3, "000111100002": 1}


async def test_a_count_for_a_line_the_plan_does_not_carry_orders_nothing(client, fake):
    """A key the shopper's list does not have cannot put anything in the
    cart, however it is spelt."""
    await seed(["flour"])

    await send(client, quantities={"caviar": 4, "000111100002": 2})

    assert [i["upc"] for i in fake.carts[0]["items"]] == ["000111100001"]


async def test_a_count_outside_what_can_be_ordered_is_refused(client, fake):
    await seed(["flour"])

    assert (await send(client, quantities={"flour": 0})).status_code == 422
    assert (await send(client, quantities={"flour": 100})).status_code == 422
    assert fake.carts == []


async def test_nothing_is_sent_when_nothing_matched(client, fake):
    await seed(["saffron"])

    resp = await send(client)

    assert resp.status_code == 200
    assert resp.json()["added"] == 0
    assert resp.json()["left_out"] == [
        {"key": "saffron", "name": "saffron", "amounts": ["1 cup"], "problem": "no_match"}
    ]
    assert fake.carts == []
    # Nothing went, so nothing is recorded. A time stamped here would make the
    # page warn that a list is already in the cart when none is.
    assert resp.json()["sent_at"] is None
    assert (await client.get("/api/cart/status")).json()["last_sent_at"] is None


async def test_the_preview_says_what_would_be_sent_without_sending_it(client, fake):
    """The only chance to look, since nothing can be taken back out."""
    await seed(["flour", "saffron"], quantity=12, unit="lb")

    body = (await client.get(f"/api/cart/preview?{RANGE}")).json()

    assert fake.carts == []
    assert body["left_out"] == [
        {"key": "saffron", "name": "saffron", "amounts": ["12 lb"], "problem": "no_match"}
    ]
    assert body["lines"] == [
        {
            "key": "flour",
            "name": "flour",
            "upc": "000111100001",
            "description": "Kroger® All Purpose Flour",
            "size": "5 lb",
            "quantity": 3,
            # The amount the count is meant to cover, so "3" can be checked
            # against "12 lb" rather than trusted.
            "amounts": ["12 lb"],
            "issue": None,
            # The package's front, small, so the review can be checked at a
            # glance as well as read.
            "image": FLOUR_PICTURE,
            "unavailable": [],
        }
    ]


async def test_the_client_cannot_choose_what_goes_in_the_cart(client, fake):
    """The request carries a date range and nothing else. Accepting UPCs would
    make the cart something the page could be talked into filling."""
    await seed(["saffron"])
    resp = await client.post(
        "/api/cart/add",
        json={
            "start": str(DAY),
            "end": str(DAY),
            "items": [{"upc": "000000000000", "quantity": 99}],
            "send_id": str(uuid.uuid4()),
        },
    )

    assert resp.status_code == 200
    assert fake.carts == []


async def test_no_store_means_nothing_can_be_matched_to_order(client, fake):
    """Kroger returns no product data without a location, so there is nothing
    to address the cart with."""
    await seed(["flour"], store=False)

    resp = await send(client)

    assert resp.json()["added"] == 0
    assert resp.json()["left_out"] == [
        {"key": "flour", "name": "flour", "amounts": ["1 cup"], "problem": "no_match"}
    ]


async def test_an_end_before_the_start_is_refused(client, fake):
    """A malformed request stays malformed whether or not an account is
    connected, so this is not allowed to sit behind that check."""
    resp = await client.post(
        "/api/cart/add",
        json={"start": str(DAY), "end": "2026-08-01", "send_id": str(uuid.uuid4())},
    )

    assert resp.status_code == 422
    assert (await client.get(f"/api/cart/preview?start={DAY}&end=2026-08-01")).status_code == 422


# ------------------------------------------------------------------ tokens ---


async def test_sending_twice_is_recorded_so_it_can_be_warned_about(client, fake):
    """Nothing can be read back out of the cart, so knowing when the last send
    went is the only thing standing between a shopper and two of everything."""
    await seed(["flour"])
    assert (await client.get("/api/cart/status")).json()["last_sent_at"] is None

    await send(client)

    assert (await client.get("/api/cart/status")).json()["last_sent_at"] is not None


async def test_a_refused_token_is_renewed_and_the_send_retried(client, fake):
    """Half an hour is Kroger's stated lifetime, not a promise. The request
    that discovers otherwise should recover rather than report it."""
    await seed(["flour"])
    await send(client)
    fake.reject_access.add(f"access-{fake.issued}")

    resp = await send(client, resend=["flour"])

    assert resp.status_code == 200
    assert len(fake.carts) == 2


# ------------------------------------------------------- already sent ---


async def test_a_second_send_leaves_out_what_the_first_one_sent(client, fake):
    """The cart cannot be read, so this record is the only thing standing
    between a second send and two of everything."""
    await seed(["flour", "sugar"])
    await send(client)

    preview = (await client.get(f"/api/cart/preview?{RANGE}")).json()
    assert preview["lines"] == []
    assert sorted(line["name"] for line in preview["sent"]) == ["flour", "sugar"]
    assert preview["sent"][0]["quantity"] == 1
    assert preview["sent"][0]["sent_at"] is not None

    resp = await send(client)

    assert resp.json()["added"] == 0
    assert len(fake.carts) == 1


async def test_a_line_added_since_is_sent_while_the_rest_are_held_back(client, fake):
    await seed(["flour"])
    await send(client)
    async with session_factory() as session:
        recipe = Recipe(title="Second bake", servings=4)
        recipe.ingredients = [Ingredient(name="sugar", quantity=1, unit="cup", position=0)]
        session.add(recipe)
        await session.flush()
        session.add(MealPlanEntry(plan_date=DAY, meal="lunch", recipe_id=recipe.id))
        await session.commit()

    resp = await send(client)

    assert resp.json()["added"] == 1
    assert [i["upc"] for i in fake.carts[1]["items"]] == ["000111100002"]


async def test_the_shopper_can_send_a_line_again_on_purpose(client, fake):
    """A second bag of flour is a decision, not a slip, when it is asked
    for by name."""
    await seed(["flour", "sugar"])
    await send(client)

    resp = await send(client, resend=["flour"])

    assert resp.json()["added"] == 1
    assert [i["upc"] for i in fake.carts[1]["items"]] == ["000111100001"]


async def test_a_send_is_stored_with_its_lines_and_the_meals_they_were_for(client, fake):
    await seed(["flour"], quantity=2, unit="cup")
    await send(client)

    async with session_factory() as session:
        (stored,) = (await session.scalars(select(CartSend))).all()
        (line,) = stored.lines
        (use,) = line.uses
        meal = await session.scalar(select(MealPlanEntry.id))

    assert (stored.start, stored.end, stored.modality, stored.state) == (
        DAY, DAY, "PICKUP", "sent"
    )
    assert uuid.UUID(stored.id)
    assert (line.key, line.upc, line.quantity, line.received) == ("flour", "000111100001", 1, True)
    assert (use.meal_key, use.plan_date, use.unit, use.quantity) == (f"e{meal}", DAY, "cup", 2.0)


async def test_a_send_puts_an_out_of_stock_staple_back_in_stock(client, fake):
    await seed(["flour"])
    async with session_factory() as session:
        session.add(PantryItem(name="Flour", in_stock=False))
        await session.commit()

    await send(client)

    async with session_factory() as session:
        assert (await session.scalar(select(PantryItem.in_stock))) is True
        assert (await session.scalar(select(CartSentLine.restocked))) is True


async def test_a_staple_sent_once_is_off_the_list_until_it_runs_out_again(client, fake):
    await seed(["flour"])
    async with session_factory() as session:
        session.add(PantryItem(name="Flour", in_stock=False))
        await session.commit()
    await send(client)

    params = {"start": str(DAY), "end": str(DAY)}
    lists = (await client.get("/api/grocery-list", params=params)).json()
    assert [(i["key"], i["status"]) for i in lists["items"]] == [("flour", "sent")]
    assert (await send(client)).json()["added"] == 0

    # It runs out: out of stock is always to buy, whatever was sent before.
    async with session_factory() as session:
        pantry = await session.scalar(select(PantryItem))
        pantry.in_stock = False
        await session.commit()
    lists = (await client.get("/api/grocery-list", params=params)).json()
    assert [(i["key"], i["status"]) for i in lists["items"]] == [("flour", "to_buy")]


async def test_a_line_partly_covered_orders_only_the_rest(client, fake):
    """Fourteen eggs against twelve sent: one more dozen, not two."""
    await seed(["egg"], quantity=14, unit=None)
    async with session_factory() as session:
        meal = await session.scalar(select(MealPlanEntry.id))
        recipe = await session.scalar(select(MealPlanEntry.recipe_id))
        session.add(
            CartSend(
                id=str(uuid.uuid4()), start=DAY, end=DAY, modality="PICKUP", state="sent",
                lines=[
                    CartSentLine(
                        key="egg", upc="x", description="Eggs", quantity=1,
                        uses=[
                            CartSentUse(
                                meal_key=f"e{meal}", plan_date=DAY, recipe_id=recipe,
                                unit=None, quantity=12,
                            )
                        ],
                    )
                ],
            )
        )
        await session.commit()

    rest = (await client.get(f"/api/cart/preview?{RANGE}")).json()

    assert [(line["key"], line["quantity"]) for line in rest["lines"]] == [("egg", 1)]
    assert rest["sent"] == []

    # Sent again on purpose, a line orders for its whole need.
    resp = await send(client, resend=["egg"])
    assert [i["quantity"] for i in fake.carts[0]["items"]] == [2]
    assert resp.json()["added"] == 1


# ------------------------------------------------------- out of stock ---


async def test_a_product_the_store_is_out_of_is_named_rather_than_sent(client, fake):
    """Matched and priced and still not orderable. "Buy it the usual way"
    is the wrong advice for a shelf that is merely empty this morning, so
    it is told apart from a line nothing matched."""
    # Chosen by hand while it was on the shelf; the matcher itself would
    # pass an empty shelf over.
    async with session_factory() as session:
        session.add(
            IngredientProductMatch(
                canonical_key="butter", location_id=LOCATION, product_id="0008",
                user_confirmed=True,
            )
        )
        await session.commit()
    await seed(["flour", "butter"])

    butter = {"key": "butter", "name": "butter", "amounts": ["1 cup"], "problem": "out_of_stock"}
    preview = (await client.get(f"/api/cart/preview?{RANGE}")).json()
    assert preview["left_out"] == [butter]

    resp = await send(client)

    assert resp.json()["added"] == 1
    assert [i["upc"] for i in fake.carts[0]["items"]] == ["000111100001"]
    # Named after the send too: it is one more thing to add on kroger.com.
    assert resp.json()["left_out"] == [butter]


async def test_the_rotated_refresh_token_is_kept(client, fake):
    """Kroger spends the refresh token it is given and hands back a
    replacement. Dropping it means the connection works once and then never
    again."""
    await seed(["flour"])

    await send(client)

    async with session_factory() as session:
        settings = await session.get(AppSettings, 1)
        assert settings.kroger_refresh_token == "refresh-1"
        assert settings.kroger_refresh_token != "refresh-stored"


async def test_a_revoked_grant_disconnects_rather_than_failing_every_week(client, fake):
    """A refresh token revoked from the shopper's Kroger account will be
    refused identically forever. Shown as disconnected, which is a state the
    settings page offers a way out of."""
    await seed(["flour"])
    fake.reject_grant = True

    resp = await send(client)

    assert resp.status_code == 409
    assert (await client.get("/api/cart/status")).json()["connected"] is False


async def test_sending_without_a_connection_asks_for_one(client, fake):
    await seed(["flour"], connected=False)

    resp = await send(client)

    assert resp.status_code == 409


async def test_an_empty_list_still_reports_that_nobody_is_connected(client, fake):
    """The connection is checked before the list is planned. Otherwise a list
    that plans to nothing never reaches the code that notices, and someone who
    has not signed in is answered "sent, 0 items"."""
    await seed([], connected=False)

    resp = await send(client)

    assert resp.status_code == 409


async def test_the_access_token_is_not_reminted_for_every_send(client, fake):
    """It lasts half an hour. Refreshing per request would also rotate the
    stored refresh token per request, for nothing."""
    await seed(["flour"])
    await send(client)
    refreshes = sum(1 for t in fake.tokens if t["grant_type"] == "refresh_token")

    await send(client)
    await send(client)

    assert sum(1 for t in fake.tokens if t["grant_type"] == "refresh_token") == refreshes


async def test_a_count_that_could_not_be_worked_out_says_so(client, fake):
    """Six packets of ramen against "4 packs of 3 oz" cannot be related, so
    the count is one by default - and the review says so, so the stepper is
    used knowingly rather than the one being trusted."""
    await seed(["flour"], quantity=6, unit="packet")

    body = (await client.get(f"/api/cart/preview?{RANGE}")).json()

    assert body["lines"][0]["quantity"] == 1
    assert body["lines"][0]["issue"] == "unsized"


async def test_a_worked_out_count_carries_no_issue(client, fake):
    await seed(["flour"], quantity=12, unit="lb")

    body = (await client.get(f"/api/cart/preview?{RANGE}")).json()

    assert body["lines"][0]["quantity"] == 3
    assert body["lines"][0]["issue"] is None


# -------------------------------------------------- a pasted shopping list ---


async def preview_paste(client, text: str) -> httpx.Response:
    return await client.post("/api/cart/paste/preview", json={"text": text})


async def send_paste(client, text: str, **body) -> httpx.Response:
    return await client.post("/api/cart/paste/add", json={"text": text, **body})


async def test_a_pasted_list_is_shown_line_by_line_before_anything_is_sent(client, fake):
    """Every line keeps its place, with the reason beside the ones that
    cannot go, because the review is the only place a pasted line is fixed."""
    # Butter was chosen by hand while it was on the shelf; the matcher itself
    # would pass an empty shelf over.
    async with session_factory() as session:
        session.add(
            IngredientProductMatch(
                canonical_key="butter", location_id=LOCATION, product_id="0008",
                user_confirmed=True,
            )
        )
        await session.commit()
    await seed([])
    text = "- [ ] flour x2\n12 lb sugar\n[x] milk\nsaffron\nbutter\nyeast"

    resp = await preview_paste(client, text)

    assert resp.status_code == 200
    assert fake.carts == []
    body = resp.json()
    assert body["ticked"] == ["milk"]
    lines = {line["name"]: line for line in body["lines"]}
    assert list(lines) == ["flour", "sugar", "saffron", "butter", "yeast"]
    assert (lines["flour"]["quantity"], lines["flour"]["problem"]) == (2, None)
    assert lines["flour"]["product"]["description"] == "Kroger® All Purpose Flour"
    # An amount is covered by packages, and says what it is covering.
    assert (lines["sugar"]["quantity"], lines["sugar"]["amount"]) == (3, "12 lb")
    assert lines["saffron"]["problem"] == "no_match"
    assert lines["saffron"]["product"] is None
    assert lines["butter"]["problem"] == "out_of_stock"
    assert lines["butter"]["hand_picked"] is True
    assert lines["yeast"]["problem"] == "not_orderable"


async def test_a_pasted_list_can_buy_what_no_recipe_would(client, fake):
    await seed([])

    body = (await preview_paste(client, "paper towels")).json()

    assert body["lines"][0]["product"]["description"] == "Bounty® Paper Towels"
    assert body["lines"][0]["problem"] is None


async def test_a_pasted_list_reaches_the_cart_with_the_counts_set_in_the_review(
    client, fake
):
    await seed([])
    text = "flour\neggs x2\nsugar\n1 tsp saffron"

    resp = await send_paste(
        client, text, quantities={"flour": 4}, removed=["sugar"], modality="DELIVERY"
    )

    assert resp.status_code == 200
    assert resp.json()["added"] == 2
    assert resp.json()["left_out"] == [
        {"key": "saffron", "name": "saffron", "amounts": ["1 tsp"], "problem": "no_match"}
    ]
    assert fake.carts == [
        {
            "items": [
                {"upc": "000111100001", "quantity": 4, "modality": "DELIVERY"},
                {"upc": "000111100005", "quantity": 2, "modality": "DELIVERY"},
            ]
        }
    ]
    # It is a send to the same cart, so the warning about sending again holds.
    assert (await client.get("/api/cart/status")).json()["last_sent_at"] is not None


async def test_a_pasted_send_does_not_hold_back_the_grocery_list(client, fake):
    """Pasting eggs says nothing about the eggs the week's meals need, so the
    grocery list's record of what it sent is not touched."""
    await seed(["egg"], quantity=2, unit=None)

    await send_paste(client, "eggs")
    preview = (await client.get(f"/api/cart/preview?{RANGE}")).json()

    assert [line["name"] for line in preview["lines"]] == ["egg"]
    assert preview["sent"] == []
    async with session_factory() as session:
        assert (await session.scalars(select(CartSend))).all() == []


async def test_the_page_cannot_put_anything_in_the_cart_the_text_did_not_ask_for(
    client, fake
):
    await seed([])

    resp = await send_paste(client, "saffron", quantities={"flour": 3})

    assert resp.json()["added"] == 0
    assert fake.carts == []
    # Nothing went, so nothing is stamped as having gone.
    assert resp.json()["sent_at"] is None
    assert (await client.get("/api/cart/status")).json()["last_sent_at"] is None


async def test_a_pasted_list_needs_a_store_to_be_matched_against(client, fake):
    await seed([], store=False)

    resp = await preview_paste(client, "flour")

    assert resp.status_code == 409
    assert "store" in resp.json()["detail"]


async def test_sending_a_pasted_list_without_a_connection_asks_for_one(client, fake):
    await seed([], connected=False)

    resp = await send_paste(client, "flour")

    assert resp.status_code == 409
    assert fake.carts == []


async def test_a_pasted_count_outside_what_can_be_ordered_is_refused(client, fake):
    await seed([])

    resp = await send_paste(client, "flour", quantities={"flour": 100})

    assert resp.status_code == 422


async def test_a_paste_longer_than_any_list_is_refused(client, fake):
    await seed([])

    resp = await preview_paste(client, "flour\n" * 5_000)

    assert resp.status_code == 422


# ------------------------------------------------- one send, once (ADR 15) ---

LB = 453.59237


async def stored_sends() -> list[CartSend]:
    async with session_factory() as session:
        return list((await session.scalars(select(CartSend))).all())


async def staple(name="Flour", in_stock=True) -> None:
    async with session_factory() as session:
        session.add(PantryItem(name=name, in_stock=in_stock))
        await session.commit()


async def staple_in_stock(name="Flour") -> bool:
    async with session_factory() as session:
        return await session.scalar(select(PantryItem.in_stock).where(PantryItem.name == name))


async def the_list(client, key="flour") -> dict:
    params = {"start": str(DAY), "end": str(DAY)}
    data = (await client.get("/api/grocery-list", params=params)).json()
    return next(
        i for i in [*data["items"], *data["in_pantry"], *data["pantry_restock"]] if i["key"] == key
    )


async def test_a_send_needs_an_id_made_for_it(client, fake):
    await seed(["flour"])

    resp = await client.post("/api/cart/add", json={"start": str(DAY), "end": str(DAY)})

    assert resp.status_code == 422
    assert fake.carts == []


async def test_a_send_answers_with_what_became_of_it(client, fake):
    await seed(["flour"])
    send_id = str(uuid.uuid4())

    body = (await send(client, send_id=send_id)).json()

    assert body["outcome"] == "sent"
    assert body["send_id"] == send_id
    assert (body["added"], body["left_out"], body["sent"]) == (1, [], [])
    assert body["sent_at"] is not None
    (stored,) = await stored_sends()
    assert (stored.id, stored.state) == (send_id, "sent")


async def test_asking_again_with_the_same_id_gives_the_first_answer_and_sends_nothing(
    client, fake
):
    await seed(["flour"])
    send_id = str(uuid.uuid4())
    first = (await send(client, send_id=send_id)).json()

    again = (await send(client, send_id=send_id)).json()

    assert again == first
    assert len(fake.carts) == 1
    assert len(await stored_sends()) == 1


async def test_a_second_send_names_the_lines_the_first_already_sent(client, fake):
    await seed(["flour"])
    await send(client)
    before = len(fake.carts)

    body = (await send(client)).json()

    assert body["outcome"] == "nothing"
    assert (body["added"], body["sent_at"]) == (0, None)
    assert [(line["key"], line["description"], line["quantity"]) for line in body["sent"]] == [
        ("flour", "Kroger® All Purpose Flour", 1)
    ]
    assert len(fake.carts) == before
    # Nothing went, so nothing was stored.
    assert len(await stored_sends()) == 1


async def test_a_send_of_nothing_stores_nothing(client, fake):
    await seed(["saffron"])

    body = (await send(client)).json()

    assert body["outcome"] == "nothing"
    assert body["send_id"] is not None
    assert body["left_out"][0]["key"] == "saffron"
    assert await stored_sends() == []


async def test_no_connection_stores_no_send(client, fake):
    await seed(["flour"], connected=False)

    assert (await send(client)).status_code == 409

    assert await stored_sends() == []


async def test_a_grant_found_dead_while_sending_stores_no_send(client, fake):
    await seed(["flour"])
    fake.reject_grant = True

    assert (await send(client)).status_code == 409

    assert await stored_sends() == []


async def test_lines_the_shopper_leaves_out_are_not_sent_and_stay_to_buy(client, fake):
    await seed(["flour", "sugar"])

    body = (await send(client, skip=["sugar"])).json()

    assert body["added"] == 1
    assert [i["upc"] for i in fake.carts[0]["items"]] == ["000111100001"]
    assert (await the_list(client, "sugar"))["status"] == "to_buy"
    assert (await the_list(client, "flour"))["status"] == "sent"
    async with session_factory() as session:
        assert (await session.scalars(select(CartSentLine.key))).all() == ["flour"]


# ----------------------------------------------------- Kroger not answering ---


@pytest.mark.parametrize(
    "error",
    [
        httpx.ReadTimeout("slow"),
        httpx.WriteTimeout("slow"),
        httpx.ReadError("dropped"),
        httpx.RemoteProtocolError("hung up"),
    ],
)
async def test_a_write_that_may_have_landed_is_an_uncertain_send(client, fake, error):
    await seed(["flour"])
    fake.put_error = error
    send_id = str(uuid.uuid4())

    resp = await send(client, send_id=send_id)

    assert resp.status_code == 200
    body = resp.json()
    assert (body["outcome"], body["send_id"], body["added"]) == ("uncertain", send_id, 1)
    (stored,) = await stored_sends()
    assert (stored.id, stored.state) == (send_id, "pending")


@pytest.mark.parametrize("status", [500, 502, 503])
async def test_a_server_error_is_an_uncertain_send(client, fake, status):
    await seed(["flour"])
    fake.put_status = status

    resp = await send(client)

    assert resp.json()["outcome"] == "uncertain"
    assert [s.state for s in await stored_sends()] == ["pending"]


@pytest.mark.parametrize(
    "failure",
    [httpx.ConnectError("refused"), httpx.ConnectTimeout("no route"), 400, 403, 404, 302, 304],
)
async def test_a_write_that_cannot_have_landed_is_a_failure_and_is_forgotten(
    client, fake, failure
):
    await staple(in_stock=False)
    await seed(["flour"])
    if isinstance(failure, int):
        fake.put_status = failure
    else:
        fake.put_error = failure
    send_id = str(uuid.uuid4())

    resp = await send(client, send_id=send_id)

    assert resp.status_code == 502
    assert await stored_sends() == []
    # Its restock is undone, and it may be tried again under the same id.
    assert await staple_in_stock() is False
    assert (await the_list(client))["status"] == "to_buy"
    fake.put_error = None
    fake.put_status = None
    assert (await send(client, send_id=send_id)).json()["outcome"] == "sent"
    assert await staple_in_stock() is True


async def test_an_uncertain_send_holds_its_lines_and_is_asked_about(client, fake):
    await seed(["flour", "sugar"])
    fake.put_error = httpx.ReadTimeout("slow")
    send_id = str(uuid.uuid4())
    await send(client, send_id=send_id)
    fake.put_error = None

    status = (await client.get("/api/cart/status")).json()
    assert [(u["id"], u["names"]) for u in status["uncertain"]] == [
        (send_id, ["Kroger® All Purpose Flour", "Kroger® Granulated Sugar"])
    ]
    assert status["uncertain"][0]["sent_at"] is not None
    flour = await the_list(client)
    assert (flour["status"], flour["sent"]["uncertain"]) == ("sent", True)

    # Neither the same send again nor another one orders a line twice.
    assert (await send(client, send_id=send_id)).json()["outcome"] == "uncertain"
    other = (await send(client)).json()
    assert other["outcome"] == "nothing"
    assert sorted(line["key"] for line in other["sent"]) == ["flour", "sugar"]
    assert fake.carts == []


async def test_they_did_arrive_makes_the_send_sent(client, fake):
    await seed(["flour"])
    fake.put_error = httpx.ReadTimeout("slow")
    send_id = str(uuid.uuid4())
    await send(client, send_id=send_id)

    resp = await client.post(f"/api/cart/sends/{send_id}/arrived", json={"arrived": True})

    assert resp.json() == {"id": send_id, "state": "sent"}
    assert (await client.get("/api/cart/status")).json()["uncertain"] == []
    flour = await the_list(client)
    assert (flour["status"], flour["sent"]["uncertain"]) == ("sent", False)
    fake.put_error = None
    again = (await send(client, send_id=send_id)).json()
    assert again["outcome"] == "sent"
    assert fake.carts == []


async def test_they_did_not_arrive_puts_the_lines_back_to_buy_and_undoes_the_restock(
    client, fake
):
    await staple(in_stock=False)
    await seed(["flour"])
    fake.put_error = httpx.ReadTimeout("slow")
    send_id = str(uuid.uuid4())
    await send(client, send_id=send_id)
    assert await staple_in_stock() is True
    fake.put_error = None

    resp = await client.post(f"/api/cart/sends/{send_id}/arrived", json={"arrived": False})

    assert resp.json() == {"id": send_id, "state": "removed"}
    assert await stored_sends() == []
    assert await staple_in_stock() is False
    assert (await the_list(client))["status"] == "to_buy"
    # Nothing is lost: the line goes in the next send, once.
    assert (await send(client)).json()["added"] == 1
    assert len(fake.carts) == 1


async def test_an_unknown_send_cannot_be_answered_for(client, fake):
    resp = await client.post(f"/api/cart/sends/{uuid.uuid4()}/arrived", json={"arrived": True})

    assert resp.status_code == 404


async def test_not_arrived_takes_a_staple_that_looks_as_the_send_left_it_out_of_stock(
    client, fake
):
    """In stock is all there is to read, so out and in again by the owner reads
    as the send's doing. What is told apart is the owner having the last word
    with "out", which the next test holds."""
    await staple(in_stock=False)
    await seed(["flour"])
    fake.put_error = httpx.ReadTimeout("slow")
    send_id = str(uuid.uuid4())
    await send(client, send_id=send_id)
    fake.put_error = None
    async with session_factory() as session:
        pantry = await session.scalar(select(PantryItem))
        pantry.in_stock = False
        await session.commit()
        pantry.in_stock = True
        await session.commit()
    assert await staple_in_stock() is True

    await client.post(f"/api/cart/sends/{send_id}/arrived", json={"arrived": False})

    assert await staple_in_stock() is False


async def test_not_arrived_does_not_override_an_owner_who_marked_it_out(client, fake):
    await staple(in_stock=False)
    await seed(["flour"])
    fake.put_error = httpx.ReadTimeout("slow")
    send_id = str(uuid.uuid4())
    await send(client, send_id=send_id)
    fake.put_error = None
    async with session_factory() as session:
        pantry = await session.scalar(select(PantryItem))
        pantry.in_stock = False
        await session.commit()

    await client.post(f"/api/cart/sends/{send_id}/arrived", json={"arrived": False})

    assert await staple_in_stock() is False


async def test_not_arrived_leaves_a_staple_another_line_still_vouches_for(client, fake):
    await staple(in_stock=False)
    await seed(["flour"])
    fake.put_error = httpx.ReadTimeout("slow")
    send_id = str(uuid.uuid4())
    await send(client, send_id=send_id)
    fake.put_error = None
    async with session_factory() as session:
        session.add(
            CartSend(
                id=str(uuid.uuid4()), start=DAY, end=DAY, modality="PICKUP", state="sent",
                lines=[CartSentLine(key="flour", upc="x", description="Flour", quantity=1)],
            )
        )
        await session.commit()

    await client.post(f"/api/cart/sends/{send_id}/arrived", json={"arrived": False})

    assert await staple_in_stock() is True


async def test_taking_back_the_line_that_restocked_hands_the_restock_to_the_one_that_vouches(
    client, fake
):
    await staple(in_stock=False)
    await seed(["flour"])
    fake.put_error = httpx.ReadTimeout("slow")
    first, second = str(uuid.uuid4()), str(uuid.uuid4())
    await send(client, send_id=first)
    await send(client, send_id=second, resend=["flour"])
    assert await staple_in_stock() is True

    await client.post(f"/api/cart/sends/{first}/arrived", json={"arrived": False})
    assert await staple_in_stock() is True

    await client.post(f"/api/cart/sends/{second}/arrived", json={"arrived": False})
    assert await staple_in_stock() is False


async def test_not_arrived_leaves_a_staple_the_send_did_not_restock(client, fake):
    await staple(in_stock=True)
    send_id = str(uuid.uuid4())
    async with session_factory() as session:
        session.add(
            CartSend(
                id=send_id, start=DAY, end=DAY, modality="PICKUP", state="pending",
                lines=[CartSentLine(key="flour", upc="x", description="Flour", quantity=1)],
            )
        )
        await session.commit()

    await client.post(f"/api/cart/sends/{send_id}/arrived", json={"arrived": False})

    assert await staple_in_stock() is True


async def test_a_line_can_be_taken_back_and_given_again(client, fake):
    await staple(in_stock=False)
    await seed(["flour"])
    await send(client)
    ids = (await the_list(client))["sent"]["line_ids"]

    resp = await client.post("/api/cart/lines/received", json={"ids": ids, "received": False})

    assert resp.json() == {"updated": 1}
    assert (await the_list(client))["status"] == "to_buy"
    assert await staple_in_stock() is False

    await client.post("/api/cart/lines/received", json={"ids": ids, "received": True})

    assert (await the_list(client))["status"] == "sent"
    assert await staple_in_stock() is True


# ----------------------------------------------------- cancelled, or broken ---


async def test_a_request_cancelled_while_kroger_is_asked_leaves_the_send_pending(client, fake):
    await seed(["flour"])
    fake.put_gate = asyncio.Event()
    request = CartRequest(start=DAY, end=DAY, send_id=uuid.uuid4())

    async def run():
        async with session_factory() as session:
            return await cart.submit(session, request)

    task = asyncio.create_task(run())
    await asyncio.wait_for(fake.put_entered.wait(), 5)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task

    (stored,) = await stored_sends()
    assert (stored.id, stored.state) == (str(request.send_id), "pending")
    # Its lines are held back, and the lock was let go.
    fake.put_gate = None
    assert (await send(client)).json()["outcome"] == "nothing"
    assert fake.carts == []


async def test_no_write_transaction_is_open_while_kroger_is_asked(client, fake):
    """A send that waits ten seconds on Kroger must not lock the database
    against every other request for as long."""
    await seed(["flour", "sugar"])
    fake.put_gate = asyncio.Event()
    request = CartRequest(start=DAY, end=DAY, send_id=uuid.uuid4())

    async def run():
        async with session_factory() as session:
            return await cart.submit(session, request)

    task = asyncio.create_task(run())
    await asyncio.wait_for(fake.put_entered.wait(), 5)

    mark = {"key": "sugar", "status": "have", "start": str(DAY), "end": str(DAY)}
    resp = await asyncio.wait_for(client.post("/api/grocery-list/mark", json=mark), 3)

    assert resp.status_code == 204
    fake.put_gate.set()
    assert (await task).outcome == "sent"


async def test_an_unexpected_failure_while_kroger_is_asked_leaves_the_send_pending(client, fake):
    await seed(["flour"])
    fake.put_error = RuntimeError("something nobody planned for")

    with pytest.raises(RuntimeError):
        await send(client)

    assert [s.state for s in await stored_sends()] == ["pending"]
    assert (await the_list(client))["status"] == "sent"


async def test_a_refused_token_is_a_definite_failure_and_the_retry_is_the_only_one_in_doubt(
    client, fake
):
    await seed(["flour", "sugar"])
    await send(client, skip=["sugar"])
    fake.reject_access.add(f"access-{fake.issued}")
    fake.put_error = httpx.ReadTimeout("slow")

    # The first write was refused, so it did not land; the renewed one did not
    # answer, so it may have.
    resp = await send(client)

    assert resp.json()["outcome"] == "uncertain"
    assert sorted(s.state for s in await stored_sends()) == ["pending", "sent"]


async def test_a_token_refused_twice_is_a_definite_failure(client, fake):
    await seed(["flour"])
    await send(client)
    fake.reject_access.update(f"access-{n}" for n in range(1, 50))
    before = len(await stored_sends())

    resp = await send(client, resend=["flour"])

    assert resp.status_code == 409
    assert len(await stored_sends()) == before


# ------------------------------------------------------------ two at once ---


async def test_two_sends_at_once_send_each_line_once(client, fake):
    await seed(["flour", "sugar"])
    fake.put_delay = 0.05

    a, b = await asyncio.gather(send(client), send(client))

    assert sorted([a.json()["outcome"], b.json()["outcome"]]) == ["nothing", "sent"]
    assert len(fake.carts) == 1
    assert fake.most_active == 1
    loser = a.json() if a.json()["outcome"] == "nothing" else b.json()
    assert sorted(line["key"] for line in loser["sent"]) == ["flour", "sugar"]


async def test_the_same_send_twice_at_once_asks_kroger_once(client, fake):
    await seed(["flour"])
    fake.put_delay = 0.05
    send_id = str(uuid.uuid4())

    a, b = await asyncio.gather(send(client, send_id=send_id), send(client, send_id=send_id))

    assert a.json() == b.json()
    assert len(fake.carts) == 1


async def test_a_pasted_send_waits_its_turn_behind_a_send(client, fake):
    await seed(["flour"])
    fake.put_delay = 0.05

    a, b = await asyncio.gather(send(client), send_paste(client, "eggs"))

    assert (a.status_code, b.status_code) == (200, 200)
    assert len(fake.carts) == 2
    assert fake.most_active == 1


async def test_a_pasted_send_kroger_does_not_answer_is_uncertain_and_stores_nothing(
    client, fake
):
    await seed([])
    fake.put_error = httpx.ReadTimeout("slow")

    resp = await send_paste(client, "flour")

    assert resp.status_code == 200
    body = resp.json()
    assert (body["outcome"], body["added"], body["send_id"]) == ("uncertain", 1, None)
    assert await stored_sends() == []
    assert (await client.get("/api/cart/status")).json()["uncertain"] == []


async def test_a_pasted_send_that_cannot_have_landed_is_a_failure(client, fake):
    await seed([])
    fake.put_error = httpx.ConnectError("refused")

    assert (await send_paste(client, "flour")).status_code == 502


async def test_a_pasted_send_says_what_it_sent_and_what_it_did_not(client, fake):
    await seed([])

    body = (await send_paste(client, "flour")).json()
    assert (body["outcome"], body["sent"]) == ("sent", [])
    assert (await send_paste(client, "saffron")).json()["outcome"] == "nothing"


# ------------------------------------------------------------------ spare ---


async def spare_of_flour() -> tuple[str | None, float | None]:
    async with session_factory() as session:
        row = (await session.scalars(select(CartSentLine))).one()
        return row.spare_dimension, row.spare_base


async def test_a_send_stores_what_its_packages_leave_over(client, fake):
    """Twelve pounds against 5 lb bags is three bags: three pounds over."""
    await seed(["flour"], quantity=12, unit="lb")

    await send(client)

    dimension, base = await spare_of_flour()
    assert dimension == WEIGHT
    assert base == pytest.approx(3 * LB, rel=1e-4)


async def test_the_shoppers_own_count_decides_the_spare(client, fake):
    await seed(["flour"], quantity=12, unit="lb")

    await send(client, quantities={"flour": 4})

    assert (await spare_of_flour())[1] == pytest.approx(8 * LB, rel=1e-4)


async def test_a_count_lowered_below_the_need_leaves_nothing_over(client, fake):
    await seed(["flour"], quantity=12, unit="lb")

    await send(client, quantities={"flour": 2})

    assert await spare_of_flour() == (WEIGHT, 0.0)


async def test_the_spare_is_in_the_dimension_of_the_need(client, fake):
    """A cup of flour against a bag weighed in pounds is a volume spare."""
    await seed(["flour"], quantity=1, unit="cup")

    await send(client)

    dimension, base = await spare_of_flour()
    assert dimension == "volume"
    assert base > 0


async def test_a_line_sent_again_is_sized_against_its_whole_need(client, fake):
    await seed(["flour"], quantity=12, unit="lb")
    await send(client)

    await send(client, resend=["flour"])

    async with session_factory() as session:
        spares = (await session.scalars(select(CartSentLine.spare_base))).all()
    assert [round(s / LB, 3) for s in spares] == [3.0, 3.0]


async def test_a_line_that_cannot_be_sized_stores_no_spare(client, fake):
    await seed(["flour"], quantity=6, unit="packet")

    await send(client)

    assert await spare_of_flour() == (None, None)


def shelf(size: str, sold_by: str, produce: bool = False) -> Product:
    return Product(
        product_id="p", upc="u", description="", brand="", size=size, sold_by=sold_by,
        regular=1.0, promo=None, aisle="", categories=("Produce",) if produce else (),
    )


def ordered_for(key: str, need: Measure, product: Product) -> cart.Ordered:
    wanted = cart.Wanted(
        key=key, name=key, need=need, measured=True, ingredient=weights.by_default(key)
    )
    return cart.Ordered(wanted, pricing.Choice(product, False), None, None)


def test_a_loose_line_leaves_over_what_a_unit_of_its_size_stands_for():
    """Two pounds of loose produce for a pound and a half: half a pound over."""
    ordered = ordered_for(
        "jalapeno", Measure(WEIGHT, 1.5 * LB), shelf("1 lb", "WEIGHT", produce=True)
    )

    dimension, base = cart.spare_of(ordered, 2)

    assert dimension == WEIGHT
    assert base == pytest.approx(0.5 * LB, rel=1e-4)


def test_a_line_sold_by_weight_in_a_size_that_is_no_weight_stores_no_spare():
    """What one unit of the count stands for is not clear, so nothing is kept."""
    ordered = ordered_for("egg", Measure(COUNT, 2), shelf("1 ct", "WEIGHT"))

    assert cart.spare_of(ordered, 2) is None


def test_a_line_with_no_amount_stores_no_spare():
    assert cart.spare_of(ordered_for("flour", None, shelf("5 lb", "UNIT")), 1) is None


# ---------------------------------------------- partly covered, and prices ---


async def two_meals(
    first: tuple[float | None, str | None], second: tuple[float | None, str | None]
):
    """Flour for lunch and for dinner, the lunch already sent for in full."""
    async with session_factory() as session:
        settings = AppSettings(
            id=1, kroger_location_id=LOCATION, kroger_location_name="Kroger",
            kroger_location_address="601 Woodman Dr", kroger_location_chain="KROGER",
            kroger_refresh_token="refresh-stored",
        )
        session.add(settings)
        entries = []
        for meal, (quantity, unit) in (("lunch", first), ("dinner", second)):
            recipe = Recipe(title=f"Bake {meal}", servings=4)
            recipe.ingredients = [
                Ingredient(name="flour", quantity=quantity, unit=unit, position=0)
            ]
            session.add(recipe)
            await session.flush()
            entry = MealPlanEntry(plan_date=DAY, meal=meal, recipe_id=recipe.id)
            session.add(entry)
            await session.flush()
            entries.append((entry.id, recipe.id))
        (lunch, lunch_recipe), _ = entries
        session.add(
            CartSend(
                id=str(uuid.uuid4()), start=DAY, end=DAY, modality="PICKUP", state="sent",
                lines=[
                    CartSentLine(
                        key="flour", upc="x", description="Flour", quantity=1,
                        uses=[
                            CartSentUse(
                                meal_key=f"e{lunch}", plan_date=DAY, recipe_id=lunch_recipe,
                                unit=first[1], quantity=first[0],
                            )
                        ],
                    )
                ],
            )
        )
        await session.commit()


async def test_a_partly_covered_line_that_cannot_be_sized_orders_one(client, fake):
    await two_meals((2, "cup"), (6, "packet"))

    body = (await client.get(f"/api/cart/preview?{RANGE}")).json()

    assert [(line["key"], line["quantity"], line["issue"]) for line in body["lines"]] == [
        ("flour", 1, "unsized")
    ]


async def test_a_partly_covered_line_with_only_unmeasured_uses_left_orders_one(client, fake):
    await two_meals((2, "cup"), (None, None))

    body = (await client.get(f"/api/cart/preview?{RANGE}")).json()

    assert [(line["key"], line["quantity"], line["issue"]) for line in body["lines"]] == [
        # The recipe's own doubt, not an amount that could not be sized.
        ("flour", 1, "no_amount")
    ]


async def prices(client) -> dict:
    return (await client.get(f"/api/grocery-list/prices?{RANGE}")).json()


async def test_a_partly_covered_line_is_estimated_for_what_is_left(client, fake):
    """Fourteen eggs with a dozen sent: one more dozen, not two."""
    await seed(["egg"], quantity=14, unit=None)
    async with session_factory() as session:
        meal = await session.scalar(select(MealPlanEntry.id))
        recipe = await session.scalar(select(MealPlanEntry.recipe_id))
        session.add(
            CartSend(
                id=str(uuid.uuid4()), start=DAY, end=DAY, modality="PICKUP", state="sent",
                lines=[
                    CartSentLine(
                        key="egg", upc="x", description="Eggs", quantity=1,
                        uses=[
                            CartSentUse(
                                meal_key=f"e{meal}", plan_date=DAY, recipe_id=recipe,
                                unit=None, quantity=12,
                            )
                        ],
                    )
                ],
            )
        )
        await session.commit()

    body = await prices(client)

    assert body["pricing"]["total"] == 2.59
    assert body["lines"][0]["price"]["estimated"] == 2.59


async def test_sent_and_have_lines_keep_a_price_and_add_nothing_to_the_total(client, fake):
    await seed(["flour", "sugar", "milk"])
    await send(client, skip=["sugar", "milk"])
    async with session_factory() as session:
        session.add(GroceryMarkRow(key="milk", status="have", start=DAY, end=DAY))
        await session.commit()

    body = await prices(client)

    by_key = {line["key"]: line for line in body["lines"]}
    assert all(by_key[k]["price"] is not None for k in ("flour", "sugar", "milk"))
    assert body["pricing"]["total"] == 2.59
    assert (body["pricing"]["priced"], body["pricing"]["total_lines"]) == (1, 1)


# ------------------------------------------------------ where it is offered ---


async def test_a_line_says_which_ways_of_collecting_the_store_is_known_not_to_offer(
    client, fake
):
    await seed(["pasta", "flour"])

    body = (await client.get(f"/api/cart/preview?{RANGE}")).json()

    assert {line["key"]: line["unavailable"] for line in body["lines"]} == {
        "pasta": ["PICKUP"],
        "flour": [],
    }
    # A warning, not a refusal: the line still goes.
    resp = await send(client)
    assert resp.json()["added"] == 2


async def test_a_pasted_line_says_which_ways_of_collecting_are_not_offered(client, fake):
    await seed([])

    body = (await preview_paste(client, "pasta\nflour")).json()

    assert [line["unavailable"] for line in body["lines"]] == [["PICKUP"], []]


async def old_staple_line(key="flour") -> None:
    """A line some earlier send left, from before the one under test."""
    async with session_factory() as session:
        session.add(
            CartSend(
                id=str(uuid.uuid4()), start=DAY, end=DAY, modality="PICKUP", state="sent",
                lines=[CartSentLine(key=key, upc="x", description="Flour", quantity=1)],
            )
        )
        await session.commit()


async def test_an_older_send_of_the_staple_does_not_vouch_for_a_newer_one(client, fake):
    """It was out of stock when the newer line was sent, so the older line
    proves nothing about the stock after taking the newer one back."""
    await staple(in_stock=False)
    await old_staple_line()
    await seed(["flour"])
    send_id = str(uuid.uuid4())
    await send(client, send_id=send_id)
    assert await staple_in_stock() is True

    (this_send,) = [s for s in await stored_sends() if s.id == send_id]
    async with session_factory() as session:
        ids = list(await session.scalars(
            select(CartSentLine.id).where(CartSentLine.send_id == this_send.id)))
    await client.post("/api/cart/lines/received", json={"ids": ids, "received": False})

    assert await staple_in_stock() is False


async def test_a_stale_answer_changes_nothing_once_the_send_is_settled(client, fake):
    """One device confirms, another answers late with "no": the send stays."""
    await seed(["flour"])
    fake.put_error = httpx.ReadTimeout("slow")
    send_id = str(uuid.uuid4())
    await send(client, send_id=send_id)
    fake.put_error = None
    await client.post(f"/api/cart/sends/{send_id}/arrived", json={"arrived": True})

    resp = await client.post(f"/api/cart/sends/{send_id}/arrived", json={"arrived": False})

    assert resp.json() == {"id": send_id, "state": "sent"}
    assert len(await stored_sends()) == 1
    assert (await the_list(client))["status"] == "sent"


async def test_a_send_whose_put_is_in_progress_is_not_asked_about(client, fake):
    await seed(["flour"])
    fake.put_gate = asyncio.Event()
    send_id = str(uuid.uuid4())
    task = asyncio.create_task(send(client, send_id=send_id))
    await asyncio.wait_for(fake.put_entered.wait(), 5)

    assert (await client.get("/api/cart/status")).json()["uncertain"] == []

    # An answer meanwhile waits for the PUT, and finds the send settled.
    answer = asyncio.create_task(
        client.post(f"/api/cart/sends/{send_id}/arrived", json={"arrived": False})
    )
    await asyncio.sleep(0.05)
    fake.put_gate.set()
    assert (await task).json()["outcome"] == "sent"
    assert (await answer).json() == {"id": send_id, "state": "sent"}
    assert (await the_list(client))["status"] == "sent"


async def test_a_partly_covered_line_shows_the_amount_still_needed(client, fake):
    await two_meals((8, "cup"), (1, "cup"))
    still = (await the_list(client))["still"]
    assert still

    body = (await client.get(f"/api/cart/preview?{RANGE}")).json()

    assert body["lines"][0]["amounts"] == still


async def test_a_partly_covered_line_left_out_names_what_is_still_needed(
    client, fake, monkeypatch
):
    monkeypatch.setitem(CATALOG, "flour", {**CATALOG["flour"], "upc": ""})
    await two_meals((8, "cup"), (1, "cup"))
    still = (await the_list(client))["still"]

    body = (await client.get(f"/api/cart/preview?{RANGE}")).json()

    assert body["left_out"][0]["amounts"] == still
