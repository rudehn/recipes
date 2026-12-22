"""Nutrition per serving, from the bundled USDA tables.

What is worth proving is the refusal as much as the arithmetic: a recipe
with one ingredient that cannot be counted gets no figure at all, never a
smaller one, and says which ingredient and why. The weighing cases are
real recipe lines, and the defaults cases are the near misses - "almond
flour" is not flour - that would otherwise count confidently and wrongly.

Expected figures are USDA's SR Legacy values per 100 g, worked by hand.
"""

import pytest
from sqlalchemy import select

from app.db import session_factory
from app.models import IngredientFoodMatch, IngredientMerge
from app.services.amount import amount
from app.services.kroger.products import Product
from app.services.kroger.units import fit
from app.services.nutrition import foods
from app.services.nutrition.defaults import DEFAULTS, default_for, nutrition_key
from app.services.weights import by_default, counted_as, picked, table_grams_per_cup

FLOUR = 168894
EGG = 171287
ALMONDS = 170567


def weigh(name: str, quantity: float | None, unit: str | None) -> float | None:
    """Weigh a line the way a recipe page does: its default food and hints."""
    key = nutrition_key(name)
    default = default_for(key)
    assert default is not None, f"no default for {key}"
    return counted_as(key, foods.food(default.fdc_id)).grams(quantity, unit, name)


# ------------------------------------------------------------- weighing ---


@pytest.mark.parametrize(
    ("name", "quantity", "unit", "expected"),
    [
        # Weights need nothing.
        ("boneless skinless chicken thighs", 1.5, "lb", 680.388),
        # Volumes by USDA's own portion for the food.
        ("all-purpose flour", 2, "cups", 250),
        ("butter", 2, "tbsp", 28.4),
        # Several cups of one food: the one the recipe describes wins.
        ("onion, diced", 1, "cup", 160),
        ("sliced onion", 1, "cup", 115),
        # A unit only the food can answer.
        ("unsalted butter", 1, "stick", 113),
        ("garlic", 3, "cloves", 9),
        # Counts: the ingredient's own word, the default's piece, the size the
        # recipe gives, and the food's own name.
        ("garlic cloves", 3, None, 9),
        ("eggs", 2, None, 100),
        ("small eggs", 2, None, 76),
        ("chicken breasts", 2, None, 544),
        ("jalapeno", 1, None, 14),
        # Ginger is counted in the inch pieces the importer reads a length as.
        ("fresh ginger (inch pieces), minced", 2, None, 26),
        # A pinch is a sixteenth of a teaspoon when USDA did not weigh one.
        ("salt", 1, "pinch", 0.375),
        # Kosher salt is table salt's nutrition at two thirds of its weight.
        ("kosher salt", 1, "tsp", 5.0),
        # Cream is measured as it pours, even when it is whipped afterwards,
        # though USDA lists the whipped cup, half the weight, first.
        ("heavy cream", 1, "cup", 238.0),
        ("heavy whipping cream (warm)", 0.75, "cup", 178.5),
        ("heavy cream, whipped", 1, "cup", 238.0),
        ("whipping cream", 2, "tbsp", 29.75),
        # USDA weighed half a cup of marinara and a box of frozen vegetables,
        # and a cup of neither.
        ("marinara sauce (divided)", 3, "cups", 792),
        ("pasta sauce", 0.5, "cup", 132),
        ("frozen mixed vegetables (peas, carrots, and corn)", 1.5, "cups", 213),
        # USDA's cup of flaxseed is whole seeds; ground is 7 g a tablespoon.
        ("ground flaxseed", 0.5, "cup", 56),
    ],
)
def test_an_amount_is_weighed(name, quantity, unit, expected):
    assert weigh(name, quantity, unit) == pytest.approx(expected, abs=0.01)


@pytest.mark.parametrize(
    ("name", "quantity", "unit"),
    [
        # USDA weighs a tablespoon of shallot, not a shallot.
        ("shallot", 1, None),
        # Nothing says what a bunch of parsley weighs.
        ("parsley", 1, "bunch"),
        # The importer dropped "(15 oz)", and USDA's can is some other can.
        ("black beans", 1, "can"),
        # No amount is not an amount.
        ("flour", None, "cup"),
    ],
)
def test_an_amount_that_cannot_be_weighed_is_not_guessed(name, quantity, unit):
    assert weigh(name, quantity, unit) is None


# ------------------------------------------------------------- defaults ---


@pytest.mark.parametrize(
    ("name", "expected"),
    [
        # Harmless words are walked past.
        ("extra-virgin olive oil", 171413),
        ("boneless skinless chicken thighs", 173627),
        ("yukon gold potatoes", 170026),
        ("jasmine rice", 168877),
        # A qualified entry beats the general one.
        ("sour cream", 171257),
        ("ground ginger", 170926),
        ("sweet potato", 168482),
        # Other spellings of a food with an entry.
        ("corn starch", 169698),
        ("ground pepper", 170931),
        ("fresh cracked black pepper", 170931),
        ("Worcestershire", 171610),
        ("reduced sodium soy sauce", 172473),
        ("rubbed sage", 170935),
        ("garlic granules", 171325),
        ("cooking oil", 172370),
        ("uncured bacon", 168277),
        # USDA's own entry for the narrower food.
        ("93% lean ground turkey", 172850),
        ("95% lean ground beef", 171790),
        ("reduced sodium beef broth", 172889),
        ("light mayonnaise", 173594),
        ("frozen mixed vegetables", 170471),
        ("frozen corn", 168398),
        ("broccoli florets", 170379),
        ("shredded hash browns (thawed)", 170043),
        ("crumbled cotija cheese", 170898),
        ("ground chorizo", 173859),
        ("avocado oil", 173573),
        ("ground flaxseed", 169414),
        # "X powder" is how many recipes write ground X.
        ("cumin powder", 170923),
        ("turmeric powder", 172231),
        ("ginger powder", 170926),
        ("coriander powder", 170922),
        ("cinnamon powder", 171320),
        ("horseradish", 173472),
        ("reduced fat shredded Mexican cheese", 172216),
        # Cooked rice is cooked white rice, never raw: the state word stays in
        # front while the harmless words behind it are walked past.
        ("hot cooked rice", 168878),
        ("cooked jasmine rice", 168878),
        # Names a prep word is part of, which keyed as their last words
        # until the key kept them: each keeps the food it had, or a truer one.
        ("medium grain white rice", 168877),
        ("cooked medium grain white rice", 168878),
        ("crushed red pepper", 170932),
        ("crushed red pepper flakes", 170932),
        ("crushed tomatoes", 170501),
        ("shredded coconut", 168586),
        ("hot paprika", 171329),
        ("hot sauce", 174527),
        # Everyday names the walk cannot reach on its own.
        ("fine sea salt", 173468),
        ("dried fettuccine noodles", 169736),
        ("fettuccine noodles", 169736),
        ("white bread (crusts removed)", 174924),
        ("light olive oil (to saute)", 171413),
        ("extra light olive oil", 171413),
        ("canned black beans (drained and rinsed)", 175188),
        ("tortilla chips", 167558),
        ("poppy seeds", 171330),
        ("shredded Mexican cheese blend", 171288),
        ("dry red wine (such as Merlot)", 173190),
        ("sweet onion (large, diced)", 170008),
        # Plurals the key misread, so their entries were never reached.
        ("bay leaves", 170917),
    ],
)
def test_an_ingredient_finds_its_default(name, expected):
    found = default_for(nutrition_key(name))
    assert found is not None
    assert found.fdc_id == expected


@pytest.mark.parametrize(
    "name",
    [
        # The word that is skipped changes the food.
        "almond flour",
        "baby carrots",
        "smoked salmon",
        "ground mustard",
        "white chocolate chips",
        "dried black beans",
        "part-skim mozzarella",
        # Cooking changes the food; see nutrition_key.
        "chicken breasts, cooked and shredded",
        "cooked brown rice",
    ],
)
def test_a_near_miss_has_no_default(name):
    assert default_for(nutrition_key(name)) is None


def test_cooking_is_kept_in_the_key_wherever_the_name_says_it():
    assert nutrition_key("cooked rice") == "cooked-rice"
    assert nutrition_key("rice, cooked") == "cooked-rice"
    assert nutrition_key("diced onion") == "onion"


@pytest.mark.parametrize(("key", "default"), sorted(DEFAULTS.items()))
def test_every_default_is_a_food_the_tables_hold(key, default):
    """A default pointing at nothing would silently ask about every recipe
    that uses the ingredient, and a named piece USDA did not weigh would
    fall through to a generic one."""
    food = foods.food(default.fdc_id)
    assert food is not None, f"{key}: no food {default.fdc_id}"
    if default.piece is not None:
        assert default.piece in {p.unit for p in food.portions}, (
            f"{key}: {food.description} has no '{default.piece}' portion"
        )


# --------------------------------------------- pricing borrows the weights ---


def grams_per_cup(key: str) -> float | None:
    return by_default(key).per_cup()


def jar(size: str) -> Product:
    return Product(
        product_id="p", upc="u", description="", brand="", size=size, sold_by="UNIT",
        regular=None, promo=None, aisle="",
    )


def test_pricing_borrows_usda_weights_for_what_its_table_does_not_list():
    """A tablespoon of paprika against a 2.4 oz jar. The density table lists
    no spices, so the recipe was costed the whole jar; USDA weighed a
    tablespoon of paprika at 6.8 g, which is a tenth of it."""
    assert grams_per_cup("paprika") == pytest.approx(108.8, abs=0.1)
    share = fit(jar("2.4 oz"), amount(1, "tbsp"), "paprika").share(2.49)
    assert share == pytest.approx(0.25, abs=0.005)


def test_a_spice_called_a_powder_is_priced_as_its_share_of_the_jar():
    """"2 tsp cumin powder" against a 1.5 oz jar of ground cumin. Only
    "ground cumin" had a default, so the powder had no weight and was costed
    the whole jar."""
    share = fit(jar("1.5 oz"), amount(2, "tsp"), "cumin-powder").share(2.99)
    assert share == pytest.approx(0.28, abs=0.005)


def test_a_cup_weighs_the_same_for_costing_and_nutrition():
    """One order for both, most specific first: the default's own figure,
    then USDA's portions for the food, then the kitchen table. Costing used
    to try the table first, so a cup of corn was 165 g on the recipe's cost
    and USDA's 145 g on its nutrition."""
    assert grams_per_cup("corn") == pytest.approx(145.0)
    assert weigh("corn", 1, "cup") == pytest.approx(145.0)
    # The default's own figure beats its food's portion: panko weighs as
    # panko, not as the breadcrumbs USDA lists it with.
    assert grams_per_cup("panko-breadcrumb") == 60.0
    # The table answers what has no food: cake flour, by name alone.
    assert by_default("cake-flour").food is None
    assert grams_per_cup("cake-flour") == table_grams_per_cup("cake-flour") == 114.0


def test_costing_weighs_an_ingredient_as_the_food_the_owner_chose():
    """"Ground red pepper" has no default, so a teaspoon of it had no weight
    and was costed the whole $5.99 jar - while the nutrition panel, reading
    the owner's choice of cayenne, weighed it at 1.8 g."""
    cayenne = picked("ground-red-pepper", 170932)
    assert cayenne.grams(1, "tsp") == pytest.approx(1.8)
    share = fit(jar("5.5 oz"), amount(1, "tsp"), "ground-red-pepper", cayenne).share(5.99)
    assert share == pytest.approx(5.99 * 1.8 / 155.92, rel=0.03)
    # A pick of "does not count" is about nutrition, not what the thing is.
    assert picked("paprika", None).per_cup() == grams_per_cup("paprika")


def test_a_name_with_no_default_borrows_no_weight():
    assert grams_per_cup("paprica") is None


# ---------------------------------------------------------------- search ---


def test_a_search_puts_what_the_food_is_before_what_it_is_in():
    found = foods.search("garlic", 10)
    assert found[0].description == "Garlic, raw"


def test_a_search_reads_a_recipe_can_as_usda_canned():
    found = foods.search("can petite tomato", 5)
    assert all("canned" in f.description for f in found[:3])


# ------------------------------------------------------------ the recipe ---


async def make(client, ingredients: list[dict], servings: int | None = 4) -> int:
    resp = await client.post(
        "/api/recipes",
        json={"title": "Test bake", "servings": servings, "ingredients": ingredients},
    )
    assert resp.status_code == 201, resp.text
    return resp.json()["id"]


async def nutrition(client, recipe_id: int) -> dict:
    resp = await client.get(f"/api/recipes/{recipe_id}/nutrition")
    assert resp.status_code == 200, resp.text
    return resp.json()


BAKE = [
    {"name": "all-purpose flour", "quantity": 1, "unit": "cup"},
    {"name": "eggs", "quantity": 2, "unit": None},
    {"name": "salt, to taste", "quantity": None, "unit": None},
]


async def test_a_recipe_is_counted_per_serving(client):
    """125 g of flour and 100 g of egg, over four servings. Salt to taste is
    left out, and does not stand in the way."""
    recipe_id = await make(client, BAKE)

    body = await nutrition(client, recipe_id)

    assert body["per_serving"] == {
        "kcal": 149.5,
        "protein_g": 6.4,
        "fat_g": 2.7,
        "carbs_g": 24.0,
        "sodium_mg": 36.1,
    }
    assert body["counted"] == 2
    assert body["total_lines"] == 2
    flour, eggs, salt = body["lines"]
    assert flour["grams"] == 125.0
    assert flour["food"]["fdc_id"] == FLOUR
    assert flour["food"]["per_100g"]["kcal"] == 364.0
    assert flour["nutrients"]["kcal"] == 455.0
    assert eggs["grams"] == 100.0
    assert eggs["food"]["fdc_id"] == EGG
    assert salt["measured"] is False
    assert salt["issue"] is None


async def test_one_ingredient_that_cannot_be_counted_withholds_the_figure(client):
    recipe_id = await make(
        client,
        [
            *BAKE,
            {"name": "almond flour", "quantity": 1, "unit": "cup"},
            {"name": "shallot", "quantity": 1, "unit": None},
            {"name": "1 avocado", "quantity": None, "unit": None},
        ],
    )

    body = await nutrition(client, recipe_id)

    assert body["per_serving"] is None
    assert body["counted"] == 2
    assert body["total_lines"] == 5
    by_name = {line["name"]: line for line in body["lines"]}
    assert by_name["almond flour"]["issue"] == "no_food"
    assert by_name["almond flour"]["food"] is None
    # The food is still shown when only the amount is the problem.
    assert by_name["shallot"]["issue"] == "unweighable"
    assert by_name["shallot"]["food"]["description"] == "Shallots, raw"
    # The recipe-side reasons are pricing's, in the same words.
    assert by_name["1 avocado"]["issue"] == "amount_in_name"


async def test_a_recipe_without_servings_has_no_figure_per_serving(client):
    recipe_id = await make(client, BAKE, servings=None)

    body = await nutrition(client, recipe_id)

    assert body["per_serving"] is None
    assert body["counted"] == body["total_lines"] == 2


async def test_choosing_a_food_counts_the_ingredient_and_forgetting_it_undoes_that(client):
    recipe_id = await make(client, [*BAKE, {"name": "almond flour", "quantity": 1, "unit": "cup"}])
    line = (await nutrition(client, recipe_id))["lines"][-1]
    assert line["key"] == "almond-flour"

    resp = await client.put("/api/nutrition/match", json={"key": "almond-flour", "fdc_id": ALMONDS})
    assert resp.status_code == 204

    body = await nutrition(client, recipe_id)
    chosen = body["lines"][-1]
    assert chosen["food"]["fdc_id"] == ALMONDS
    assert chosen["hand_picked"] is True
    assert chosen["issue"] is None
    assert body["per_serving"] is not None

    resp = await client.delete("/api/nutrition/match", params={"key": "almond-flour"})
    assert resp.status_code == 204

    body = await nutrition(client, recipe_id)
    assert body["lines"][-1]["issue"] == "no_food"
    assert body["per_serving"] is None


async def test_a_food_chosen_under_a_merged_away_name_is_kept_under_its_target(client):
    """A tab opened before the merge still says "cooked-ground-cumin". The
    merge applies after the state word, as it does to names."""
    async with session_factory() as session:
        session.add(IngredientMerge(from_key="ground-cumin", to_key="cumin"))
        await session.commit()

    await client.put("/api/nutrition/match", json={"key": "cooked-ground-cumin", "fdc_id": None})
    await client.put("/api/nutrition/match", json={"key": "ground-cumin", "fdc_id": ALMONDS})
    async with session_factory() as session:
        rows = (await session.execute(select(IngredientFoodMatch))).scalars().all()
    assert sorted((r.key, r.fdc_id) for r in rows) == [("cooked-cumin", None), ("cumin", ALMONDS)]

    await client.delete("/api/nutrition/match", params={"key": "cooked-ground-cumin"})
    async with session_factory() as session:
        rows = (await session.execute(select(IngredientFoodMatch))).scalars().all()
    assert [r.key for r in rows] == ["cumin"]


async def test_a_choice_holds_for_every_recipe_using_the_ingredient(client):
    first = await make(client, [{"name": "almond flour", "quantity": 1, "unit": "cup"}])
    second = await make(client, [{"name": "Almond flour", "quantity": 2, "unit": "cups"}])

    await client.put("/api/nutrition/match", json={"key": "almond-flour", "fdc_id": ALMONDS})

    assert (await nutrition(client, first))["per_serving"] is not None
    assert (await nutrition(client, second))["per_serving"] is not None


async def test_a_food_that_does_not_exist_cannot_be_chosen(client):
    resp = await client.put("/api/nutrition/match", json={"key": "almond-flour", "fdc_id": 1})
    assert resp.status_code == 404


async def test_the_food_search_answers_with_what_100_g_holds(client):
    resp = await client.get("/api/nutrition/foods", params={"q": "garlic"})

    assert resp.status_code == 200
    first = resp.json()[0]
    assert first["description"] == "Garlic, raw"
    assert first["per_100g"]["kcal"] == 149.0


async def test_an_ingredient_can_be_left_out_of_the_count(client):
    """A garnish no food list has - a misspelled one, here - stands in the way
    of the whole figure until a person says it does not count."""
    recipe_id = await make(client, [*BAKE, {"name": "paprica", "quantity": 1, "unit": "tbsp"}])
    assert (await nutrition(client, recipe_id))["lines"][-1]["issue"] == "no_food"

    resp = await client.put("/api/nutrition/match", json={"key": "paprica", "fdc_id": None})
    assert resp.status_code == 204

    body = await nutrition(client, recipe_id)
    left_out = body["lines"][-1]
    assert left_out["skipped"] is True
    assert left_out["hand_picked"] is True
    assert left_out["issue"] is None
    assert body["counted"] == body["total_lines"] == 2
    assert body["per_serving"]["kcal"] == 149.5

    resp = await client.delete("/api/nutrition/match", params={"key": "paprica"})
    assert resp.status_code == 204

    body = await nutrition(client, recipe_id)
    assert body["lines"][-1]["skipped"] is False
    assert body["per_serving"] is None


async def test_the_recipes_a_choice_reaches_are_named(client):
    """By the same key a choice is stored under, so "Almond flour, sifted" is
    the same ingredient and plain flour is not."""
    for title, name in [
        ("Macarons", "almond flour"),
        ("Almond cake", "Almond flour, sifted"),
        ("Bread", "flour"),
    ]:
        resp = await client.post(
            "/api/recipes",
            json={"title": title, "ingredients": [{"name": name, "quantity": 1, "unit": "cup"}]},
        )
        assert resp.status_code == 201

    resp = await client.get("/api/nutrition/uses", params={"key": "almond-flour"})

    assert resp.status_code == 200
    assert [r["title"] for r in resp.json()] == ["Almond cake", "Macarons"]


async def test_each_line_says_which_ingredient_it_is(client):
    resp = await client.post(
        "/api/recipes",
        json={
            "title": "Rice",
            "servings": 2,
            "ingredients": [{"name": "cooked rice", "quantity": 2, "unit": "cup"}],
        },
    )
    recipe_id = resp.json()["id"]

    (line,) = (await client.get(f"/api/recipes/{recipe_id}/nutrition")).json()["lines"]

    assert (line["key"], line["ingredient_key"]) == ("cooked-rice", "rice")
