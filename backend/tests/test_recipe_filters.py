"""The recipe list's meal and time filters, and that every endpoint agrees on them."""

SOUP = {"title": "Soup", "ingredients": [{"name": "broth", "quantity": 1, "unit": "cup"}]}


async def create(client, title, **fields) -> dict:
    resp = await client.post("/api/recipes", json={**SOUP, "title": title, **fields})
    assert resp.status_code == 201, resp.text
    return resp.json()


async def titles(client, **params) -> list[str]:
    resp = await client.get("/api/recipes", params=params)
    assert resp.status_code == 200, resp.text
    return [r["title"] for r in resp.json()["items"]]


async def test_meal_filter_uses_meals_not_tags(client):
    await create(client, "A", meals=["dinner"])
    await create(client, "B", meals=["lunch"], tags=["dinner"])
    resp = await client.get("/api/recipes", params={"meal": "dinner"})
    assert [r["title"] for r in resp.json()["items"]] == ["A"]
    assert resp.json()["total"] == 1


async def test_max_minutes_counts_prep_and_cook(client):
    await create(client, "Fits", prep_minutes=10, cook_minutes=15)
    await create(client, "Too long", prep_minutes=20, cook_minutes=15)
    await create(client, "Cook only", cook_minutes=25)
    assert sorted(await titles(client, max_minutes=30)) == ["Cook only", "Fits"]


async def test_max_minutes_includes_a_total_of_exactly_the_limit(client):
    await create(client, "On the dot", prep_minutes=10, cook_minutes=20)
    await create(client, "A minute over", prep_minutes=11, cook_minutes=20)
    assert await titles(client, max_minutes=30) == ["On the dot"]


async def test_max_minutes_must_be_a_minute_to_a_day(client):
    for path in ("/api/recipes", "/api/recipes/facets", "/api/recipes/suggest"):
        for minutes in (0, 1441):
            resp = await client.get(path, params={"max_minutes": minutes})
            assert resp.status_code == 422, (path, minutes)


async def test_max_minutes_leaves_out_recipes_with_no_time(client):
    await create(client, "Untimed")
    assert await titles(client, max_minutes=30) == []
    assert await titles(client) == ["Untimed"]


async def test_filters_agree_across_list_and_facets(client):
    await create(client, "Hit", meals=["dinner"], tags=["thai"], cook_minutes=20)
    await create(client, "Wrong meal", meals=["lunch"], tags=["thai"], cook_minutes=20)
    await create(client, "Too slow", meals=["dinner"], tags=["thai"], cook_minutes=90)
    await create(client, "No tag", meals=["dinner"], cook_minutes=20)
    params = {"meal": "dinner", "max_minutes": 30}
    facets = (await client.get("/api/recipes/facets", params=params)).json()
    count = {t["name"]: t["count"] for t in facets["tags"]}["thai"]
    listed = (await client.get("/api/recipes", params={**params, "tag": "thai"})).json()
    assert count == listed["total"] == 1


async def test_suggest_honours_the_filters(client):
    await create(client, "Pad thai", meals=["dinner"], cook_minutes=20)
    await create(client, "Pad see ew", meals=["lunch"], cook_minutes=20)
    resp = await client.get(
        "/api/recipes/suggest", params={"text": "pad", "meal": "dinner", "max_minutes": 30}
    )
    assert [r["title"] for r in resp.json()["recipes"]] == ["Pad thai"]


async def test_meal_must_be_a_meal(client):
    resp = await client.get("/api/recipes", params={"meal": "brunch"})
    assert resp.status_code == 422
