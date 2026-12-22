"""Saying a grocery line could be had for less.

The pick a line carries is pinned, and prices move, so the list looks again
for the same thing at a lower price. What is worth proving is mostly what it
must not say: another cut of meat is not "the same, cheaper", a few cents is
not worth a flag, and a size it cannot relate to the amount is not compared.
"""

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
    Recipe,
)
from app.services.kroger import client as kroger

LOCATION = "01400765"
DAY = date(2026, 8, 17)

_real_get = httpx.AsyncClient.get
_real_post = httpx.AsyncClient.post


def entry(
    product_id: str,
    description: str,
    regular: float,
    size: str = "1 lb",
    sold_by: str = "UNIT",
    categories: tuple[str, ...] = ("Meat & Seafood",),
    stock: str | None = None,
    upc: str | None = None,
) -> dict:
    item: dict = {"size": size, "soldBy": sold_by, "price": {"regular": regular}}
    if stock:
        item["inventory"] = {"stockLevel": stock}
    return {
        "productId": product_id,
        "upc": f"upc-{product_id}" if upc is None else upc,
        "description": description,
        "categories": list(categories),
        "items": [item],
        "images": [
            {
                "perspective": "front",
                "featured": True,
                "sizes": [{"size": "thumbnail", "url": f"https://img.test/{product_id}"}],
            }
        ],
    }


BREAST = entry("b1", "Kroger® Boneless Skinless Chicken Breast", 6.99)
BREAST_CHEAPER = entry("b2", "Simple Truth® Boneless Skinless Chicken Breast", 4.99)
# Cheaper still, and a different thing to buy.
WINGS = entry("w1", "Kroger® Chicken Wings", 2.49)
# Cheaper, but not something to put on today's list.
BREAST_EMPTY_SHELF = entry(
    "b3", "Heritage Farm Chicken Breast", 3.99, stock="TEMPORARILY_OUT_OF_STOCK"
)
BREAST_NO_UPC = entry("b4", "Private Selection Chicken Breast", 3.49, upc="")

FLOUR = entry("f1", "Kroger® All Purpose Flour", 2.59, size="5 lb", categories=("Baking Goods",))
FLOUR_PENNIES = entry(
    "f2", "Gold Medal All Purpose Flour", 2.39, size="5 lb", categories=("Baking Goods",)
)

SEARCHES = {
    "chicken breast": [BREAST, WINGS, BREAST_CHEAPER, BREAST_EMPTY_SHELF, BREAST_NO_UPC],
    "flour": [FLOUR, FLOUR_PENNIES],
}
EVERYTHING = {e["productId"]: e for found in SEARCHES.values() for e in found}


class FakeKroger:
    def __init__(self) -> None:
        self.searches: list[str] = []
        self.failing: set[str] = set()

    def respond(self, params: dict) -> httpx.Response:
        request = httpx.Request("GET", kroger.API_BASE + "/v1/products")
        if "filter.productId" in params:
            wanted = params["filter.productId"].split(",")
            data = [EVERYTHING[i] for i in wanted if i in EVERYTHING]
            return httpx.Response(200, json={"data": data}, request=request)
        term = params.get("filter.term", "")
        self.searches.append(term)
        if term in self.failing:
            return httpx.Response(500, json={}, request=request)
        return httpx.Response(200, json={"data": SEARCHES.get(term, [])}, request=request)


@pytest.fixture
def fake(monkeypatch):
    fake = FakeKroger()

    async def fake_post(self, path, **kwargs):
        if not str(self.base_url).startswith(kroger.API_BASE):
            return await _real_post(self, path, **kwargs)
        return httpx.Response(
            200,
            json={"access_token": "token-1", "expires_in": 1800},
            request=httpx.Request("POST", kroger.API_BASE + kroger.TOKEN_PATH),
        )

    async def fake_get(self, path, params=None, headers=None, **kwargs):
        if not str(self.base_url).startswith(kroger.API_BASE):
            return await _real_get(self, path, params=params, headers=headers, **kwargs)
        return fake.respond(params or {})

    monkeypatch.setattr(httpx.AsyncClient, "post", fake_post)
    monkeypatch.setattr(httpx.AsyncClient, "get", fake_get)
    monkeypatch.setattr(config, "KROGER_CLIENT_ID", "test-id")
    monkeypatch.setattr(config, "KROGER_CLIENT_SECRET", "test-secret")
    monkeypatch.setattr(kroger, "_token", None)
    return fake


async def seed(lines: list[tuple[str, float, str]], picks: dict[str, str] | None = None) -> None:
    """A planned recipe calling for `lines`, a store, and any hand `picks`."""
    async with session_factory() as session:
        recipe = Recipe(title="Dinner", servings=4)
        recipe.ingredients = [
            Ingredient(name=name, quantity=quantity, unit=unit, position=i)
            for i, (name, quantity, unit) in enumerate(lines)
        ]
        session.add(recipe)
        await session.flush()
        session.add(MealPlanEntry(plan_date=DAY, meal="dinner", recipe_id=recipe.id))
        session.add(AppSettings(id=1, kroger_location_id=LOCATION, kroger_location_name="Kroger"))
        for key, product_id in (picks or {}).items():
            session.add(
                IngredientProductMatch(
                    canonical_key=key,
                    location_id=LOCATION,
                    product_id=product_id,
                    user_confirmed=True,
                )
            )
        await session.commit()


async def cheaper(client) -> list[dict]:
    resp = await client.get(f"/api/grocery-list/cheaper?start={DAY}&end={DAY}")
    assert resp.status_code == 200
    return resp.json()


async def test_the_same_thing_for_less_is_offered(client, fake):
    """A hand pick at $6.99 a pound, with another brand of the same cut at
    $4.99. Two pounds of it saves $4.00 on the trip."""
    await seed([("chicken breast", 2, "lb")], picks={"chicken-breast": "b1"})

    found = await cheaper(client)

    assert found == [
        {
            "key": "chicken-breast",
            "product": {
                "product_id": "b2",
                "description": "Simple Truth® Boneless Skinless Chicken Breast",
                "size": "1 lb",
                "regular": 4.99,
                "promo": None,
                "aisle": "",
                "in_stock": True,
                "estimated": 9.98,
                "image": "https://img.test/b2",
            },
            "saves": 4.0,
        }
    ]


async def test_a_saving_is_quoted_on_what_is_left_to_buy_not_what_was_sent(client, fake):
    """Two pounds planned and one already sent: the saving is on the last pound."""
    await seed([("chicken breast", 2, "lb")], picks={"chicken-breast": "b1"})
    async with session_factory() as session:
        meal = await session.scalar(select(MealPlanEntry.id))
        recipe = await session.scalar(select(MealPlanEntry.recipe_id))
        session.add(
            CartSend(
                id=str(uuid.uuid4()), start=DAY, end=DAY, modality="PICKUP", state="sent",
                lines=[
                    CartSentLine(
                        key="chicken-breast", upc="x", description="Chicken", quantity=1,
                        uses=[
                            CartSentUse(
                                meal_key=f"e{meal}", plan_date=DAY, recipe_id=recipe,
                                unit="lb", quantity=1,
                            )
                        ],
                    )
                ],
            )
        )
        await session.commit()

    found = await cheaper(client)

    assert [(o["product"]["estimated"], o["saves"]) for o in found] == [(4.99, 2.0)]


async def test_another_cut_is_never_the_same_thing(client, fake):
    """Wings are cheaper than any breast, and not what the recipe asked for.
    Nor is a shelf that is empty today, or a product the cart cannot take."""
    await seed([("chicken breast", 2, "lb")], picks={"chicken-breast": "b1"})

    found = await cheaper(client)

    assert [o["product"]["product_id"] for o in found] == ["b2"]


async def test_a_few_cents_is_not_worth_a_flag(client, fake):
    """20 cents on a bag of flour is the noise of brands and sizes."""
    await seed([("flour", 2, "cup")], picks={"flour": "f1"})

    assert await cheaper(client) == []


async def test_the_cheapest_already_says_nothing(client, fake):
    await seed([("chicken breast", 2, "lb")], picks={"chicken-breast": "b2"})

    assert await cheaper(client) == []


async def test_a_line_at_home_is_not_looked_at(client, fake):
    await seed([("chicken breast", 2, "lb")], picks={"chicken-breast": "b1"})
    async with session_factory() as session:
        session.add(GroceryMarkRow(key="chicken-breast", status="have", start=DAY, end=DAY))
        await session.commit()

    assert await cheaper(client) == []


async def test_an_amount_that_cannot_be_related_is_not_compared(client, fake):
    """No figure for the trip, so no honest saving to quote."""
    await seed([("chicken breast", 3, "sprig")], picks={"chicken-breast": "b1"})

    assert await cheaper(client) == []


async def test_a_failed_search_says_nothing_rather_than_failing(client, fake):
    await seed([("chicken breast", 2, "lb")], picks={"chicken-breast": "b1"})
    fake.failing.add("chicken breast")

    assert await cheaper(client) == []


async def test_a_search_is_remembered_between_reloads(client, fake):
    """The list reloads on every mark; each must not cost a search a line."""
    await seed([("chicken breast", 2, "lb")], picks={"chicken-breast": "b1"})

    await cheaper(client)
    await cheaper(client)

    assert fake.searches == ["chicken breast"]


async def test_nothing_is_said_without_pricing(client, fake, monkeypatch):
    await seed([("chicken breast", 2, "lb")], picks={"chicken-breast": "b1"})
    monkeypatch.setattr(config, "KROGER_CLIENT_ID", "")

    assert await cheaper(client) == []
