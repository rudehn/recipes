"""Pinning an ingredient to a Kroger product.

The behaviour worth guarding is stability. Kroger answers identical searches
in a different order, so the same ingredient has to land on the same product
anyway, and a match once made must not be re-derived. The other half is
restraint: a wrong match is invisible in a way a missing one is not, so
"nothing confident" has to be an answer the code is willing to give.
"""

import asyncio
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy import select

from app import config
from app.db import session_factory
from app.models import IngredientProductMatch
from app.services.amount import amount
from app.services.kroger import client as kroger
from app.services.kroger import matching, products
from app.services.kroger.products import _product as _product_from
from app.services.kroger.units import fit

LOCATION = "01400765"

_real_get = httpx.AsyncClient.get


def product(product_id: str, description: str, regular: float | None = 2.59) -> dict:
    item: dict = {"size": "5 lb", "soldBy": "UNIT"}
    if regular is not None:
        item["price"] = {"regular": regular}
    return {
        "productId": product_id,
        "upc": f"upc-{product_id}",
        "description": description,
        "brand": "Kroger",
        "items": [item],
        "aisleLocations": [{"description": "AISLE 18"}],
    }


class FakeCatalog:
    """Kroger's product search, and its lookup by id, over one shelf.

    `results` is what a search answers; `shelf` holds products only a lookup
    by id still finds - one that has dropped out of search, say.
    """

    def __init__(self) -> None:
        self.results: list[dict] = []
        self.shelf: list[dict] = []
        self.searched: list[str] = []
        self.looked_up: list[str] = []
        self.error = False

    def respond(self, params: dict | None) -> httpx.Response:
        if self.error:
            raise httpx.ConnectError("no route to host")
        params = params or {}
        request = httpx.Request("GET", kroger.API_BASE + "/v1/products")
        if "filter.productId" in params:
            ids = params["filter.productId"].split(",")
            self.looked_up.extend(ids)
            known = {p["productId"]: p for p in [*self.shelf, *self.results]}
            found = [known[i] for i in ids if i in known]
            return httpx.Response(200, json={"data": found}, request=request)
        self.searched.append(params.get("filter.term", ""))
        return httpx.Response(200, json={"data": self.results}, request=request)


@pytest.fixture
def catalog(monkeypatch):
    fake = FakeCatalog()

    async def fake_post(self, path, **kwargs):
        return httpx.Response(
            200,
            json={"access_token": "token-1", "expires_in": 1800},
            request=httpx.Request("POST", kroger.API_BASE + kroger.TOKEN_PATH),
        )

    async def fake_get(self, path, params=None, headers=None, **kwargs):
        if not str(self.base_url).startswith(kroger.API_BASE):
            return await _real_get(self, path, params=params, headers=headers, **kwargs)
        return fake.respond(params)

    monkeypatch.setattr(httpx.AsyncClient, "post", fake_post)
    monkeypatch.setattr(httpx.AsyncClient, "get", fake_get)
    monkeypatch.setattr(config, "KROGER_CLIENT_ID", "test-id")
    monkeypatch.setattr(config, "KROGER_CLIENT_SECRET", "test-secret")
    monkeypatch.setattr(kroger, "_token", None)
    return fake


async def resolve(keys: list[str]) -> dict[str, str]:
    async with session_factory() as session:
        return await matching.product_ids(session, keys, LOCATION)


def produce(product_id: str, description: str, categories: list[str] | None = None) -> dict:
    return {**product(product_id, description), "categories": categories or ["Produce"]}


async def stored_rows() -> list[IngredientProductMatch]:
    async with session_factory() as session:
        rows = (await session.execute(select(IngredientProductMatch))).scalars().all()
        return list(rows)


FLOURS = [
    product("0001600010610", "Gold Medal™ All Purpose Flour"),
    product("0001111086116", "Kroger® Unbleached Enriched All Purpose Flour"),
    product(
        "0007101201050",
        "King Arthur All Purpose Unbleached Flour, Non-GMO Project, Certified Kosher",
    ),
]


async def test_the_same_ingredient_lands_on_the_same_product_whatever_the_order(catalog):
    """Kroger's search is fuzzy and reorders identical requests, so ranking
    here has to be total rather than relying on the order it sent."""
    catalog.results = FLOURS
    first = await resolve(["all-purpose-flour"])

    async with session_factory() as session:
        await session.execute(IngredientProductMatch.__table__.delete())
        await session.commit()

    catalog.results = list(reversed(FLOURS))
    second = await resolve(["all-purpose-flour"])

    assert first == second
    # The plainest description wins: the shortest that still covers the name.
    assert first["all-purpose-flour"] == "0001600010610"


async def test_a_pinned_match_is_never_searched_for_again(catalog):
    """Re-deriving it would spend a call and, worse, could land elsewhere."""
    catalog.results = FLOURS
    await resolve(["all-purpose-flour"])
    assert catalog.searched == ["all purpose flour"]

    again = await resolve(["all-purpose-flour"])

    assert catalog.searched == ["all purpose flour"]
    assert again["all-purpose-flour"] == "0001600010610"


async def test_only_the_ingredients_asked_for_are_resolved(catalog):
    """Resolution is lazy by design."""
    catalog.results = FLOURS
    await resolve(["all-purpose-flour"])

    assert len(await stored_rows()) == 1


async def test_a_product_that_misses_part_of_the_name_is_not_a_match(catalog):
    """"Chicken" for "chicken thigh" prices a recipe as a whole bird, and the
    total still looks entirely reasonable."""
    catalog.results = [product("0001", "Heritage Farm® Whole Chicken")]

    resolved = await resolve(["boneless-skinless-chicken-thigh"])

    assert resolved == {}


async def test_a_measure_word_inside_the_name_does_not_block_the_match(catalog):
    """"3 cloves garlic" canonicalizes to "garlic-clove", and Kroger sells
    garlic, not garlic cloves. Dropping measure words is a second pass, so
    the bar stays high for everything that matched without it."""
    catalog.results = [product("0001", "Garlic"), product("0002", "Garlic Powder")]

    resolved = await resolve(["garlic-clove"])

    assert resolved["garlic-clove"] == "0001"


async def test_dropping_measure_words_is_only_a_fallback(catalog):
    """A product accounting for the whole name wins outright, so the second
    pass never gets to widen a search that already succeeded. "Garlic" is the
    shorter description and would win on the fallback's terms."""
    catalog.results = [
        product("0001", "Peeled Garlic Cloves"),
        product("0002", "Garlic"),
    ]

    resolved = await resolve(["garlic-clove"])

    assert resolved["garlic-clove"] == "0001"


def beef(product_id: str, description: str, size: str, regular: float, sold_by="UNIT"):
    return {
        "productId": product_id,
        "description": description,
        "items": [{"size": size, "soldBy": sold_by, "price": {"regular": regular}}],
    }


def test_the_smallest_package_that_covers_the_need_wins():
    """Ranking on description length alone bought 2¼ lb of beef at nearly
    twice the price, because "Kroger® 75/25 Ground Beef Tray" is a shorter
    string than "Kroger® 73/27 Ground Beef Roll 1 LB"."""
    candidates = [
        _product_from(beef("0001", "Kroger® 75/25 Ground Beef Tray", "36 oz", 12.00)),
        _product_from(beef("0002", "Kroger® 73/27 Ground Beef Roll 1 LB", "1 lb", 6.49)),
        _product_from(beef("0003", "Private Selection® Angus Ground Beef", "1 lb", 8.49)),
    ]

    need = amount(1, "lb")
    assert matching.choose(candidates, "ground-beef", need).product_id == "0002"
    # Without the amount it falls back to the old answer, which is the bug.
    assert matching.choose(candidates, "ground-beef").product_id == "0001"


def test_a_package_too_small_loses_to_one_that_covers():
    candidates = [
        _product_from(beef("0001", "Ground Beef Small", "8 oz", 3.00)),
        _product_from(beef("0002", "Ground Beef Large", "2 lb", 11.00)),
    ]

    assert matching.choose(candidates, "ground-beef", amount(1, "lb")).product_id == "0002"


def test_the_cheapest_way_to_cover_it_wins_even_when_nothing_does_alone():
    """Nothing here holds a pound, so both have to be bought more than once.
    Four small packs at $2.00 beat two middling ones at $5.00, and the count
    is already in the cost."""
    candidates = [
        _product_from(beef("0001", "Tiny Ground Beef Pack", "4 oz", 2.00)),
        _product_from(beef("0002", "Small Ground Beef Pack", "12 oz", 5.00)),
    ]

    assert matching.choose(candidates, "ground-beef", amount(1, "lb")).product_id == "0001"


def test_a_tiny_requirement_does_not_buy_the_tiniest_packet():
    """Half a teaspoon of salt is dwarfed by everything on the shelf, so
    ordering on least-left-over picks the smallest and dearest. It moved salt
    from a 26 oz drum at $0.99 to a 2.12 oz grinder at $2.99."""
    candidates = [
        _product_from(beef("0001", "McCormick Sea Salt Grinder", "2.12 oz", 2.99)),
        _product_from(beef("0002", "Kroger® Salt", "26 oz", 0.99)),
    ]

    chosen = matching.choose(candidates, "salt", amount(0.5, "tsp"))
    assert chosen.product_id == "0002"


def test_a_weight_sold_item_is_costed_at_its_rate_not_its_label():
    """Its "1 lb" is a price per pound, not a pack. Three pounds is three
    times $4.99, dearer than the 3 lb tray - and comparing the labels alone
    would have said the opposite."""
    candidates = [
        _product_from(
            beef("0001", "Fresh Ground Beef", "1 lb", 4.99, sold_by="WEIGHT")
        ),
        _product_from(beef("0002", "Ground Beef Tray Packed", "3 lb", 14.00)),
    ]

    assert matching.choose(candidates, "ground-beef", amount(3, "lb")).product_id == "0002"


def test_a_weight_sold_item_is_not_rejected_for_being_too_small():
    """Any amount of it can be bought, so it fits the requirement exactly
    rather than losing to a package merely because the label is bigger."""
    candidates = [
        _product_from(
            beef("0001", "Fresh Ground Beef", "1 lb", 2.99, sold_by="WEIGHT")
        ),
        _product_from(beef("0002", "Ground Beef Tray Packed", "3 lb", 14.00)),
    ]

    assert matching.choose(candidates, "ground-beef", amount(3, "lb")).product_id == "0001"


def test_an_unreadable_size_keeps_the_older_ranking():
    """A compound size is refused rather than guessed, and the candidate is
    still offered - just ordered behind ones that could be read."""
    candidates = [
        _product_from(beef("0001", "Ground Beef Packs", "3 ct / 1 lb", 20.00)),
        _product_from(beef("0002", "Kroger® Ground Beef Roll 1 LB", "1 lb", 6.49)),
    ]

    assert matching.choose(candidates, "ground-beef", amount(1, "lb")).product_id == "0002"


async def test_nothing_confident_is_recorded_rather_than_searched_repeatedly(catalog):
    """The absence of a match is an answer. Leaving no row would re-run the
    search on every page load, for a term already known to fail."""
    catalog.results = [product("0001", "Decorative Himalayan Salt Lamp")]

    await resolve(["kosher-salt"])
    await resolve(["kosher-salt"])

    assert catalog.searched == ["kosher salt"]
    rows = await stored_rows()
    assert len(rows) == 1
    assert rows[0].product_id is None


async def test_a_product_with_no_price_is_no_use(catalog):
    """It may well be the right thing, but it cannot be priced, and a match
    that prices nothing is indistinguishable from a wrong one on the list."""
    catalog.results = [product("0001", "Kroger® All Purpose Flour", regular=None)]

    assert await resolve(["all-purpose-flour"]) == {}


async def test_a_failed_search_is_not_recorded_as_no_match(catalog):
    """A transient outage must not become a permanent verdict."""
    catalog.error = True

    assert await resolve(["all-purpose-flour"]) == {}
    assert await stored_rows() == []


async def test_a_hand_picked_match_survives_later_resolution(catalog):
    """Correcting one is the escape hatch for a bad match, so it has to be
    the last word rather than something the next search overwrites."""
    catalog.results = FLOURS
    await resolve(["all-purpose-flour"])

    async with session_factory() as session:
        await matching.confirm(session, "all-purpose-flour", LOCATION, "0007101201050")

    assert (await resolve(["all-purpose-flour"]))["all-purpose-flour"] == "0007101201050"

    rows = await stored_rows()
    assert rows[0].user_confirmed is True


async def test_a_match_is_scoped_to_its_store(catalog):
    """Catalogs differ between stores, so a match made at one says nothing
    about another."""
    catalog.results = FLOURS
    await resolve(["all-purpose-flour"])

    async with session_factory() as session:
        await matching.product_ids(session, ["all-purpose-flour"], "01400811")

    rows = await stored_rows()
    assert {row.location_id for row in rows} == {LOCATION, "01400811"}


def sugar(product_id: str, description: str, size: str, regular: float):
    return _product_from({
        "productId": product_id,
        "description": description,
        "items": [{"size": size, "soldBy": "UNIT", "price": {"regular": regular}}],
    })


def test_a_cheaper_product_that_merely_mentions_the_name_does_not_win():
    """Once price led the ranking, cheapest-that-matches bought oatmeal: the
    words "brown sugar" are in its name and it undercuts brown sugar. A
    description that is mostly the ingredient wins before price is asked."""
    candidates = [
        sugar("0001", "Less Sugar Maple & Brown Sugar Instant Oatmeal", "9.5 oz", 1.79),
        sugar("0002", "Kroger® Dark Brown Sugar", "32 oz", 2.29),
    ]

    chosen = matching.choose(candidates, "brown-sugar", amount(1, "tsp"))
    assert chosen.description == "Kroger® Dark Brown Sugar"


def test_numbers_and_measures_are_not_counted_against_a_description():
    """Counting them punished the products that state a fat ratio, which put
    the ground beef bug straight back: the 36 oz tray looked tidier than the
    1 lb roll purely because "73/27" and "1 LB" were read as clutter."""
    candidates = [
        _product_from(beef("0001", "Kroger® 75/25 Ground Beef Tray", "36 oz", 12.00)),
        _product_from(beef("0002", "Kroger® 73/27 Ground Beef Roll 1 LB", "1 lb", 6.49)),
    ]

    assert matching.choose(candidates, "ground-beef", amount(1, "lb")).product_id == "0002"


def test_a_volume_of_a_solid_is_weighed_before_it_is_compared():
    """Two cups of flour is 250 g, which is what makes a five pound bag and a
    ten pound bag comparable at all."""
    candidates = [
        sugar("0001", "Kroger® All Purpose Flour", "10 lb", 6.99),
        sugar("0002", "Kroger® All Purpose Flour Bag", "5 lb", 2.59),
    ]

    chosen = matching.choose(candidates, "all-purpose-flour", amount(2, "cup"))
    assert chosen.product_id == "0002"


# ------------------------------------------------- the same name, another thing ---


async def test_a_product_made_from_the_ingredient_is_not_the_ingredient(catalog):
    """"Avocado Oil" accounts for every letter of "avocado" and is a bottle
    of oil. It won on the tiebreak, being the shorter description, and was
    then pinned - so every recipe with an avocado in it priced a bottle of
    oil, and the total looked fine."""
    catalog.results = [
        produce("0001", "Avocado Oil", ["Baking Goods"]),
        produce("0002", "Large Hass Avocado"),
    ]

    resolved = await resolve(["avocado"])

    assert resolved["avocado"] == "0002"


async def test_the_derivative_is_allowed_when_the_ingredient_asks_for_it(catalog):
    catalog.results = [
        produce("0001", "Avocado Oil", ["Baking Goods"]),
        produce("0002", "Large Hass Avocado"),
    ]

    resolved = await resolve(["avocado-oil"])

    assert resolved["avocado-oil"] == "0001"


async def test_nothing_is_better_than_the_wrong_form(catalog):
    """When the only candidates are derivatives, the answer is no match,
    which is visible on the list, rather than the oil, which is not."""
    catalog.results = [produce("0001", "Avocado Oil", ["Baking Goods"])]

    assert await resolve(["avocado"]) == {}


async def test_a_word_is_the_ingredient_or_it_is_not(catalog):
    """Coverage used to be a substring test, which let "pea" find peanuts and
    "pepper" find peppercorns. Kroger's plural still counts, since the key
    was singularized and the description is read the same way."""
    catalog.results = [
        produce("0001", "Kroger® Dry Roasted Peanuts"),
        produce("0002", "Kroger® Frozen Sweet Peas"),
    ]

    resolved = await resolve(["pea"])

    assert resolved["pea"] == "0002"


async def test_an_accented_description_meets_a_folded_key(catalog):
    catalog.results = [produce("0001", "Jalapeño Peppers")]

    assert (await resolve(["jalapeno-pepper"]))["jalapeno-pepper"] == "0001"


async def test_nothing_from_a_department_that_sells_no_food_is_chosen(catalog):
    """Kroger's search does not stop at the grocery aisles. Chicken reaches
    the dog food, and the description alone does not always say so."""
    catalog.results = [
        produce("0001", "Kroger® Chicken", ["Pet Care", "Dog Food"]),
        produce("0002", "Heritage Farm® Chicken", ["Meat & Seafood"]),
    ]

    resolved = await resolve(["chicken"])

    assert resolved["chicken"] == "0002"


async def test_the_refused_products_are_still_offered_as_alternatives(catalog):
    """The veto is only for the automatic pick. Whoever opens the
    alternatives has already disagreed with it, and the product they want
    may well be the one the rule ruled out."""
    candidates = [
        _product_from(produce("0001", "Avocado Oil", ["Baking Goods"])),
        _product_from(produce("0002", "Large Hass Avocado")),
    ]

    assert {p.product_id for p in matching.ranked(candidates, "avocado")} == {"0001", "0002"}


def test_eggs_are_counted_in_cartons():
    """Thirty eggs against a dozen and an eighteen: two eighteens at $7.98
    beat three dozens at $8.97. Counts compare only for the ingredients a
    recipe counts in the shop's own pieces, and without the amount the two
    are indistinguishable and the id decides."""
    candidates = [
        _product_from(beef("0001", "Kroger® Grade A Large Eggs", "12 ct", 2.99)),
        _product_from(beef("0002", "Kroger® Grade A Large Eggs", "18 ct", 3.99)),
    ]

    assert matching.choose(candidates, "egg", amount(30, None)).product_id == "0002"
    assert matching.choose(candidates, "egg").product_id == "0001"


async def test_forgetting_a_pick_searches_again(catalog):
    """A pinned answer, hand-picked or not, is remade only by being dropped."""
    catalog.results = FLOURS
    await resolve(["all-purpose-flour"])
    async with session_factory() as session:
        await matching.confirm(session, "all-purpose-flour", LOCATION, "0007101201050")

    async with session_factory() as session:
        await matching.forget(session, "all-purpose-flour", LOCATION)

    assert await stored_rows() == []
    assert (await resolve(["all-purpose-flour"]))["all-purpose-flour"] == "0001600010610"
    assert catalog.searched == ["all purpose flour", "all purpose flour"]


async def test_a_pick_says_who_made_it(catalog):
    catalog.results = FLOURS
    async with session_factory() as session:
        picked = await matching.picks(session, ["all-purpose-flour"], LOCATION)
        assert picked["all-purpose-flour"].hand_picked is False
        await matching.confirm(session, "all-purpose-flour", LOCATION, "0007101201050")

    async with session_factory() as session:
        picked = await matching.picks(session, ["all-purpose-flour"], LOCATION)

    assert picked["all-purpose-flour"] == matching.Pick("0007101201050", True)


async def test_two_pages_asking_at_once_agree(catalog):
    """The grocery page asks for prices and for what is cheaper together, so a
    week's new ingredients are searched for twice and both go to record them.
    The second used to fail on the first one's row, and the list had no prices
    until it was opened again."""
    catalog.results = FLOURS

    first, second = await asyncio.gather(
        resolve(["all-purpose-flour"]), resolve(["all-purpose-flour"])
    )

    assert first == second == {"all-purpose-flour": "0001600010610"}
    assert len(await stored_rows()) == 1


async def test_a_choice_made_during_the_search_stands(catalog, monkeypatch):
    """The row that landed first is the answer, a person's above all, and the
    other ingredients of the same request are recorded all the same."""
    catalog.results = FLOURS
    search = matching._search

    async def chosen_meanwhile(key, *args):
        answer = await search(key, *args)
        if key == "all-purpose-flour":
            async with session_factory() as other:
                await matching.confirm(other, key, LOCATION, "0007101201050")
        return answer

    monkeypatch.setattr(matching, "_search", chosen_meanwhile)

    async with session_factory() as session:
        picked = await matching.picks(session, ["all-purpose-flour", "flour"], LOCATION)

    assert picked["all-purpose-flour"] == matching.Pick("0007101201050", True)
    assert {(row.canonical_key, row.user_confirmed) for row in await stored_rows()} == {
        ("all-purpose-flour", True),
        ("flour", False),
    }


async def test_a_choice_made_while_a_pick_is_remade_stands(catalog, monkeypatch):
    """Remaking an old automatic pick must not land on a product chosen by a
    person meanwhile: the row would say they chose what they did not."""
    async with session_factory() as session:
        session.add(
            IngredientProductMatch(
                canonical_key="all-purpose-flour", location_id=LOCATION, product_id="0001",
                matcher_version=1,
            )
        )
        await session.commit()
    catalog.results = FLOURS
    search = matching._search

    async def chosen_meanwhile(key, *args):
        answer = await search(key, *args)
        async with session_factory() as other:
            await matching.confirm(other, key, LOCATION, "0007101201050")
        return answer

    monkeypatch.setattr(matching, "_search", chosen_meanwhile)

    async with session_factory() as session:
        picked = await matching.picks(session, ["all-purpose-flour"], LOCATION)

    assert picked["all-purpose-flour"] == matching.Pick("0007101201050", True)
    (row,) = await stored_rows()
    assert (row.product_id, row.user_confirmed) == ("0007101201050", True)


# ------------------------------------------------------ older rules ---


async def test_an_automatic_pick_from_older_rules_is_remade(catalog):
    """Rows are pinned, so without this "avocado" would have stayed a bottle
    of oil for as long as the row existed, however the ranking improved."""
    async with session_factory() as session:
        session.add(
            IngredientProductMatch(
                canonical_key="avocado", location_id=LOCATION, product_id="0001",
                matcher_version=1,
            )
        )
        await session.commit()
    catalog.results = [
        produce("0001", "Avocado Oil", ["Baking Goods"]),
        produce("0002", "Large Hass Avocado"),
    ]

    resolved = await resolve(["avocado"])

    assert resolved["avocado"] == "0002"
    assert catalog.searched == ["avocado"]
    rows = await stored_rows()
    assert rows[0].matcher_version == matching.MATCHER_VERSION


async def test_a_hand_pick_from_older_rules_is_left_alone(catalog):
    """It was not this module's decision to remake."""
    async with session_factory() as session:
        session.add(
            IngredientProductMatch(
                canonical_key="avocado", location_id=LOCATION, product_id="0001",
                user_confirmed=True, matcher_version=1,
            )
        )
        await session.commit()
    catalog.results = [produce("0002", "Large Hass Avocado")]

    assert (await resolve(["avocado"]))["avocado"] == "0001"
    assert catalog.searched == []


async def test_a_product_the_store_is_out_of_is_passed_over(catalog):
    """Pinning it would price the list against something that cannot be
    bought, and the row would outlast the gap on the shelf."""
    empty = {**produce("0001", "Large Hass Avocado")}
    empty["items"][0]["inventory"] = {"stockLevel": "TEMPORARILY_OUT_OF_STOCK"}
    catalog.results = [empty, produce("0002", "Fresh Medium Ripe Avocado")]

    assert (await resolve(["avocado"]))["avocado"] == "0002"


def test_a_single_piece_of_produce_counts_as_the_recipes_piece():
    """Three avocados against "1 each" in Produce is three, so the bag of
    four covers it more cheaply than three singles. Garlic in the same
    department is a bulb against a count of cloves, and stays at one."""
    single = _product_from({
        **produce("0001", "Fresh Hass Avocado"),
        "items": [{"size": "1 each", "soldBy": "UNIT", "price": {"regular": 1.25}}],
    })
    bag = _product_from({
        **produce("0002", "Hass Avocados Bag"),
        "items": [{"size": "4 ct", "soldBy": "UNIT", "price": {"regular": 3.49}}],
    })
    assert single.sold_by_piece is True
    assert bag.sold_by_piece is True
    assert matching.choose([single, bag], "avocado", amount(3, None)).product_id == "0002"
    # Six cloves against a bulb: produce, counted by the piece, and still
    # not the same piece.
    bulb = _product_from({
        **produce("0003", "Garlic"),
        "items": [{"size": "1 ct", "soldBy": "UNIT", "price": {"regular": 0.79}}],
    })
    assert bulb.sold_by_piece is True
    assert fit(bulb, amount(6, None), "garlic-clove").packages == 1


# ------------------------------------------------ a pasted shopping list ---


def test_paper_towels_are_nothing_to_a_recipe():
    """The food aisles are where an ingredient is bought."""
    towels = _product_from(produce("0001", "Bounty Paper Towels", ["Household"]))
    assert matching.choose([towels], "paper-towel") is None


def test_a_shopping_list_can_buy_paper_towels():
    towels = _product_from(produce("0001", "Bounty Paper Towels", ["Household"]))
    assert matching.choose([towels], "paper-towel", any_department=True) is towels


def test_a_shopping_list_still_asks_the_food_aisles_first():
    """Epsom salt answers "salt" as fully as table salt does, and is not it."""
    epsom = _product_from(produce("0001", "Epsom Salt", ["Health"]))
    table = _product_from(produce("0002", "Kroger® Iodized Salt", ["Baking Goods"]))
    chosen = matching.choose([epsom, table], "salt", any_department=True)
    assert chosen is table


# ------------------------------------------------- what the product is ---
#
# Descriptions here are Kroger's own, from the Beavercreek store, and each
# group was a real automatic pick: a product carrying every word of the
# ingredient that was something else, or the right product refused.


def shelf(*descriptions: str, brand: str = "") -> list:
    return [
        _product_from({**product(f"{n:04}", d), "brand": brand})
        for n, d in enumerate(descriptions, start=1)
    ]


def picked(candidates: list, key: str) -> str | None:
    chosen = matching.choose(candidates, key)
    return chosen.description if chosen else None


def test_a_sauce_named_for_what_it_is_is_that_sauce():
    """"Sauce" is what Worcestershire is, so it is not a derivative of it.
    The nutrition table files the ingredient under sauces, and a name ending
    in "Sauce" is then the ingredient. Avocados it files under avocados, so
    avocado oil is still not an avocado."""
    candidates = shelf("Kroger® Worcestershire Sauce", "Lea & Perrins Worcestershire Sauce")
    assert picked(candidates, "worcestershire") == "Kroger® Worcestershire Sauce"
    assert picked(candidates, "worcestershire-sauce") == "Kroger® Worcestershire Sauce"

    sriracha = shelf(
        "Cedar's Sriracha Flavored Dolmas",
        "Kroger® Sriracha Sauce",
        "Huy Fong Sriracha Hot Chili Sauce",
    )
    assert picked(sriracha, "sriracha") == "Kroger® Sriracha Sauce"


def test_a_flavour_that_is_the_ingredients_own_is_no_veto():
    """Oyster sauce is labelled "Oyster Flavored Sauce". A flavour that is
    not the ingredient's own still makes another product."""
    assert (
        picked(shelf("Lee Kum Kee Panda Brand Oyster Flavored Sauce"), "oyster-sauce")
        == "Lee Kum Kee Panda Brand Oyster Flavored Sauce"
    )
    oils = shelf("Garlic Flavored Olive Oil", "Kroger® Pure Olive Oil Bottle")
    assert picked(oils, "olive-oil") == "Kroger® Pure Olive Oil Bottle"


def test_a_word_written_whole_or_in_two_is_the_same_word():
    """Kroger sells "Corn Starch" and recipes ask for "cornstarch", and the
    other way about."""
    assert picked(shelf("Kroger® Pure Corn Starch"), "cornstarch") == "Kroger® Pure Corn Starch"
    assert picked(shelf("Argo® Cornstarch"), "corn-starch") == "Argo® Cornstarch"


def test_a_product_named_for_something_else_is_not_the_ingredient():
    """Every one of these carries the whole ingredient name and ends in
    another thing, which is what it is."""
    assert picked(shelf("Eggo® Buttermilk Waffles"), "buttermilk") is None
    assert picked(shelf("Egglife Egg White Wraps Original"), "egg-white") is None
    assert picked(shelf("Sahale Snacks® Gochujang Almonds"), "gochujang") is None
    assert picked(
        shelf("Simple Truth® Tangerine Lemongrass Sparkling Seltzer Water Cans"), "lemongrass"
    ) is None
    assert picked(
        shelf("Oscar Mayer Deli Fresh Cracked Black Pepper Turkey Breast Thin Sliced Lunchmeat"),
        "fresh-cracked-black-pepper",
    ) is None
    assert picked(shelf("Mila™ Caramelized Scallion Noodles"), "scallion") is None
    # The real thing is there to be found once the others are not in the way.
    milk = shelf("Eggo® Buttermilk Waffles", "Kroger® Cultured 1% Lowfat Buttermilk Pint")
    assert picked(milk, "buttermilk") == "Kroger® Cultured 1% Lowfat Buttermilk Pint"


def test_a_word_that_makes_the_ingredient_another_food_is_refused():
    """Green onions are not onions and brown sugar is not sugar, and the
    nutrition table knows both as foods of their own. It also knows yellow
    onions as onions, so a colour alone is no reason to refuse one."""
    onions = shelf("Green Onions", "Jumbo Yellow Onions")
    assert picked(onions, "onion") == "Jumbo Yellow Onions"
    sugars = shelf("Kroger® Dark Brown Sugar", "Smart Way™ Granulated Sugar")
    assert picked(sugars, "sugar") == "Smart Way™ Granulated Sugar"
    potatoes = shelf("Sweet Potato", "Russet Potato")
    assert picked(potatoes, "potato") == "Russet Potato"
    # The other way round, each is exactly what was asked for.
    assert picked(onions, "green-onion") == "Green Onions"
    assert picked(sugars, "brown-sugar") == "Kroger® Dark Brown Sugar"


def test_a_mix_with_another_food_is_not_the_ingredient():
    """Red pepper flakes in a shaker with parmesan are a topping, not red
    pepper flakes. "Boneless & Skinless" joins two words about one thing."""
    assert picked(
        shelf("Kroger® Grated Parmesan Cheese and Red Pepper Flakes Shaker"), "red-pepper-flake"
    ) is None
    chicken = shelf("Simple Truth Organic® Boneless & Skinless Fresh Organic Chicken Breasts")
    assert picked(chicken, "chicken-breast") is not None


def test_a_name_that_also_names_another_food_comes_last():
    """"Wasabi Horseradish" is horseradish of a sort, and so is not refused -
    the same reading would refuse "Tomato Ketchup" - but plain horseradish is
    bought when the shelf has it."""
    candidates = shelf("Inglehoffer Wasabi Horseradish", "St. Elmo Creamy Horseradish Jar")
    assert picked(candidates, "horseradish") == "St. Elmo Creamy Horseradish Jar"
    assert picked(shelf("Heinz Tomato Ketchup"), "ketchup") == "Heinz Tomato Ketchup"


def test_the_brand_is_not_part_of_what_the_product_is():
    """Kroger gives the brand apart from the description. "Simply Potatoes"
    is who makes the hash browns, not a second food in them."""
    candidates = shelf("Simply Potatoes Shredded Hash Browns", brand="Simply Potatoes")
    assert picked(candidates, "hash-brown") == "Simply Potatoes Shredded Hash Browns"


def test_the_package_after_the_name_does_not_change_it():
    candidates = shelf(
        "Kroger® 80/20 Ground Beef Packs 3 LB BIG DEAL! (Limit 2 at sale price)",
        "Kroger® 80/20 Ground Beef Patties",
    )
    assert picked(candidates, "ground-beef") == candidates[0].description
    assert picked(shelf("Aqua Star Wild Pacific Salmon Fillet"), "salmon") is not None
    assert picked(shelf("Kroger® Half & Half Quart"), "half-and-half") is not None


# ------------------------------------------------------- an empty shelf ---


def out_of_stock(raw: dict) -> dict:
    item = {**raw["items"][0], "inventory": {"stockLevel": "TEMPORARILY_OUT_OF_STOCK"}}
    return {**raw, "items": [item]}


SESAME = [
    produce("0001", "Shirakiku Pure Sesame Oil", ["Baking Goods"]),
    produce("0002", "Kroger® Pure Sesame Oil Bottle", ["Baking Goods"]),
]


async def pin(key: str, product_id: str, hand_picked: bool = False) -> None:
    async with session_factory() as session:
        session.add(
            IngredientProductMatch(
                canonical_key=key, location_id=LOCATION, product_id=product_id,
                user_confirmed=hand_picked, matcher_version=matching.MATCHER_VERSION,
                resolved_at=datetime.now(UTC) - timedelta(days=1),
            )
        )
        await session.commit()


async def test_an_automatic_pick_the_shelf_has_run_out_of_is_made_again(catalog):
    """The Shirakiku sesame oil stayed pinned weeks after the store stopped
    having it, so every list priced a bottle nobody could buy, beside one on
    the shelf next to it."""
    await pin("sesame-oil", "0001")
    catalog.results = [out_of_stock(SESAME[0]), SESAME[1]]

    assert (await resolve(["sesame-oil"]))["sesame-oil"] == "0002"
    assert catalog.searched == ["sesame oil"]
    rows = await stored_rows()
    assert (rows[0].product_id, rows[0].user_confirmed) == ("0002", False)


async def test_a_product_the_store_no_longer_carries_is_made_again(catalog):
    await pin("sesame-oil", "0009")
    catalog.results = SESAME

    assert (await resolve(["sesame-oil"]))["sesame-oil"] == "0001"


async def test_a_hand_pick_the_shelf_has_run_out_of_is_left_alone(catalog):
    """It was a person's choice, so it stays; the list says it is out of
    stock beside it."""
    await pin("sesame-oil", "0001", hand_picked=True)
    catalog.results = [out_of_stock(SESAME[0]), SESAME[1]]

    assert (await resolve(["sesame-oil"]))["sesame-oil"] == "0001"
    assert catalog.searched == []


async def test_a_pick_on_the_shelf_is_not_searched_for_again(catalog):
    await pin("sesame-oil", "0001")
    catalog.results = SESAME

    assert (await resolve(["sesame-oil"]))["sesame-oil"] == "0001"
    assert catalog.searched == []


async def test_out_of_stock_is_better_than_no_match_when_nothing_else_is_it(catalog):
    """A row saying "no match" would outlast the gap on the shelf, as the
    out-of-stock pick used to. The product is right; today it is not there,
    and the list says so."""
    catalog.results = [out_of_stock(SESAME[0])]

    assert (await resolve(["sesame-oil"]))["sesame-oil"] == "0001"


async def test_an_empty_shelf_is_not_searched_on_every_page_load(catalog):
    """Out of stock with nothing to replace it, the same answer comes back,
    so it is asked again only once the shelf has had time to change."""
    catalog.results = [out_of_stock(SESAME[0])]
    await resolve(["sesame-oil"])
    products.forget_prices()

    await resolve(["sesame-oil"])

    assert catalog.searched == ["sesame oil"]


async def test_a_failed_search_keeps_the_pick_it_was_to_replace(catalog):
    await pin("sesame-oil", "0001")
    catalog.results = [out_of_stock(SESAME[0]), SESAME[1]]
    await products.by_ids(["0001"], LOCATION)  # The shelf, as last read.
    catalog.error = True

    assert (await resolve(["sesame-oil"]))["sesame-oil"] == "0001"
    assert len(await stored_rows()) == 1
