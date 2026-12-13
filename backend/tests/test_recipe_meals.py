"""A recipe's meals: which of the Planner's slots it is for, apart from its tags."""

SOUP = {"title": "Soup", "ingredients": [{"name": "broth", "quantity": 1, "unit": "cup"}]}


async def create(client, **fields) -> dict:
    resp = await client.post("/api/recipes", json={**SOUP, **fields})
    assert resp.status_code == 201, resp.text
    return resp.json()


async def test_a_recipe_keeps_the_meals_it_was_saved_with(client):
    recipe = await create(client, meals=["dinner", "lunch", "dinner"])
    assert recipe["meals"] == ["lunch", "dinner"]
    resp = await client.get(f"/api/recipes/{recipe['id']}")
    assert resp.json()["meals"] == ["lunch", "dinner"]


async def test_a_recipe_saved_without_meals_has_none(client):
    recipe = await create(client)
    assert recipe["meals"] == []


async def test_an_edit_replaces_the_meals(client):
    recipe = await create(client, meals=["lunch", "dinner"])
    body = {**SOUP, "meals": ["dinner", "snack"]}
    resp = await client.put(f"/api/recipes/{recipe['id']}", json=body)
    assert resp.status_code == 200, resp.text
    assert resp.json()["meals"] == ["dinner", "snack"]
    # The same meals again: a kept meal must not collide with its own row.
    resp = await client.put(f"/api/recipes/{recipe['id']}", json=body)
    assert resp.status_code == 200, resp.text
    assert resp.json()["meals"] == ["dinner", "snack"]


async def test_meals_are_apart_from_tags(client):
    recipe = await create(client, meals=["dinner"], tags=["thai"])
    assert (recipe["meals"], recipe["tags"]) == (["dinner"], ["thai"])


async def test_the_recipe_list_carries_meals(client):
    await create(client, meals=["breakfast"])
    resp = await client.get("/api/recipes")
    assert [r["meals"] for r in resp.json()["items"]] == [["breakfast"]]


async def test_an_unknown_meal_is_refused(client):
    resp = await client.post("/api/recipes", json={**SOUP, "meals": ["brunch"]})
    assert resp.status_code == 422
