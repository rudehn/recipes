"""What a serving of each listed recipe costs, and how much of the recipe that covers.

The figure rides on the recipe list from the same pass that finds the sales,
so these also hold the list to one price lookup. As everywhere (ADR 6), the
coverage travels with the cost: a serving priced from seven lines of eight
says so rather than reading as complete.
"""

from test_grocery_pricing import catalog, cost_of, listing, make_recipe, seed  # noqa: F401

from app.services.kroger import products

CHICKEN = ("chicken thigh", 1, "lb")


async def priced_recipe(client, title, lines, servings=4) -> int:
    """A recipe whose products have been picked, as visiting its page does."""
    recipe_id = await make_recipe(title, lines, servings)
    await cost_of(client, recipe_id)
    return recipe_id


async def serving_costs(client, **params) -> dict[str, dict | None]:
    return {r["title"]: r["serving_cost"] for r in (await listing(client, **params))["items"]}


async def test_fully_priced_recipe_has_serving_cost(client, catalog):  # noqa: F811
    await seed([])
    await priced_recipe(client, "Chicken", [CHICKEN, CHICKEN])

    assert (await serving_costs(client))["Chicken"] == {
        "per_serving": 2.0,
        "priced": 2,
        "total_lines": 2,
    }


async def test_partly_priced_recipe_carries_coverage(client, catalog):  # noqa: F811
    await seed([])
    await priced_recipe(client, "Chicken", [CHICKEN] * 7 + [("saffron", 1, "cup")])

    assert (await serving_costs(client))["Chicken"] == {
        "per_serving": 7.0,
        "priced": 7,
        "total_lines": 8,
    }


async def test_no_servings_has_no_serving_cost(client, catalog):  # noqa: F811
    await seed([])
    await priced_recipe(client, "Chicken", [CHICKEN], servings=None)

    assert (await serving_costs(client))["Chicken"] is None


async def test_nothing_priced_has_no_serving_cost(client, catalog):  # noqa: F811
    await seed([])
    await priced_recipe(client, "Saffron", [("saffron", 1, "cup")])

    assert (await serving_costs(client))["Saffron"] is None


async def test_pricing_off_has_no_serving_cost(client, catalog):  # noqa: F811
    await seed([], store=False)
    await make_recipe("Chicken", [CHICKEN])

    costs = await serving_costs(client)

    assert costs["Chicken"] is None
    assert set(costs.values()) == {None}


async def test_one_price_lookup_per_list(client, catalog, monkeypatch):  # noqa: F811
    await seed(["sugar"])
    await priced_recipe(client, "Chicken", [CHICKEN])
    real = products.by_ids_promptly
    calls = []

    async def counting(*args, **kwargs):
        calls.append(args)
        return await real(*args, **kwargs)

    monkeypatch.setattr(products, "by_ids_promptly", counting)

    await listing(client, on_sale="true", sort="sale")

    assert len(calls) == 1
