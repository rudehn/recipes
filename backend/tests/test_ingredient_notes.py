"""A note kept on an ingredient, and shown on every line that is it.

The note belongs to the ingredient after merges, as products and foods do,
so it is written once and follows the ingredient wherever a recipe, the
grocery list or the Ingredients page shows it.
"""

from sqlalchemy import select

from app.db import session_factory
from app.models import IngredientNote
from app.schemas import MergeChoices
from app.services import merges


async def recipe(client, *names: str) -> dict:
    resp = await client.post(
        "/api/recipes",
        json={
            "title": names[0],
            "ingredients": [{"name": n, "quantity": 1, "unit": "tsp"} for n in names],
        },
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


async def write(client, key: str, text: str) -> None:
    resp = await client.put(f"/api/ingredients/{key}/note", json={"text": text})
    assert resp.status_code == 204, resp.text


async def do_merge(from_key: str, to_key: str) -> None:
    async with session_factory() as session:
        await merges.merge(session, from_key, to_key, MergeChoices())


async def stored() -> dict[str, str]:
    async with session_factory() as session:
        rows = (await session.execute(select(IngredientNote))).scalars()
        return {row.key: row.text for row in rows}


async def test_note_shows_on_the_ingredient(client):
    await recipe(client, "soba noodles")

    await write(client, "soba-noodle", "  Check the label  ")

    detail = (await client.get("/api/ingredients/soba-noodle")).json()
    assert detail["note"] == "Check the label"
    listed = (await client.get("/api/ingredients")).json()["ingredients"]
    assert [i["note"] for i in listed if i["key"] == "soba-noodle"] == ["Check the label"]


async def test_empty_text_removes_the_note(client):
    await recipe(client, "soba noodles")
    await write(client, "soba-noodle", "Check the label")

    await write(client, "soba-noodle", "   ")

    assert (await client.get("/api/ingredients/soba-noodle")).json()["note"] is None
    assert await stored() == {}


async def test_note_on_merged_away_key_lands_on_target(client):
    await recipe(client, "ground cumin", "cumin")
    await do_merge("ground-cumin", "cumin")

    await write(client, "ground-cumin", "Toast it first")

    assert await stored() == {"cumin": "Toast it first"}


async def test_merge_moves_the_note(client):
    await recipe(client, "ground cumin", "cumin")
    await write(client, "ground-cumin", "Toast it first")

    await do_merge("ground-cumin", "cumin")

    assert await stored() == {"cumin": "Toast it first"}


async def test_merge_appends_both_notes(client):
    await recipe(client, "ground cumin", "cumin")
    await write(client, "ground-cumin", "A")
    await write(client, "cumin", "B")

    await do_merge("ground-cumin", "cumin")

    assert await stored() == {"cumin": "B\n\nA"}


async def test_a_long_note_is_refused(client):
    await recipe(client, "soba noodles")

    resp = await client.put("/api/ingredients/soba-noodle/note", json={"text": "x" * 2001})

    assert resp.status_code == 422


def line(recipe: dict, name: str) -> dict:
    return next(ing for ing in recipe["ingredients"] if ing["name"] == name)


async def test_recipe_lines_carry_the_note(client):
    await write(client, "soba-noodle", "Check the label")

    created = await recipe(client, "soba noodles", "salt")
    read = (await client.get(f"/api/recipes/{created['id']}")).json()
    edited = (
        await client.put(
            f"/api/recipes/{created['id']}",
            json={"title": "Soba", "ingredients": [{"name": "soba noodles"}, {"name": "salt"}]},
        )
    ).json()

    for shown in (created, read, edited):
        assert line(shown, "soba noodles")["note"] == "Check the label"
        assert line(shown, "soba noodles")["key"] == "soba-noodle"
        assert line(shown, "salt")["note"] is None


async def test_line_note_follows_merge(client):
    created = await recipe(client, "ground cumin", "cumin")
    await write(client, "cumin", "Toast it first")

    await do_merge("ground-cumin", "cumin")

    read = (await client.get(f"/api/recipes/{created['id']}")).json()
    assert line(read, "ground cumin")["note"] == "Toast it first"
    assert line(read, "ground cumin")["key"] == "cumin"


async def test_grocery_line_carries_the_note(client):
    created = await recipe(client, "soba noodles", "salt")
    await write(client, "soba-noodle", "Check the label")
    resp = await client.post(
        "/api/meal-plan",
        json={"plan_date": "2026-07-20", "meal": "dinner", "recipe_id": created["id"]},
    )
    assert resp.status_code == 201, resp.text

    listed = await client.get(
        "/api/grocery-list", params={"start": "2026-07-20", "end": "2026-07-26"}
    )

    items = {item["key"]: item for item in listed.json()["items"]}
    assert items["soba-noodle"]["note"] == "Check the label"
    assert items["salt"]["note"] is None
