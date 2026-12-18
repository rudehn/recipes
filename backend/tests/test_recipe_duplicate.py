"""Duplicating a recipe: a new recipe with the same content and its own photo."""

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from test_image_limits import PNG_BYTES
from test_meal_plan_and_grocery import make_recipe, plan

from app.config import IMAGES_DIR
from app.db import session_factory
from app.models import Ingredient

COPIED = (
    "description",
    "instructions",
    "prep_minutes",
    "cook_minutes",
    "servings",
    "source_url",
    "tags",
    "meals",
)


async def duplicate(client, recipe_id):
    return await client.post(f"/api/recipes/{recipe_id}/duplicate")


async def test_duplicate_copies_the_recipe(client):
    resp = await client.post(
        "/api/recipes",
        json={
            "title": "Turkey bowls",
            "description": "Weeknight bowls",
            "instructions": "Brown the turkey\nServe over rice",
            "prep_minutes": 10,
            "cook_minutes": 25,
            "servings": 4,
            "source_url": "https://example.com/turkey-bowls",
            "tags": ["dinner", "quick"],
            "meals": ["dinner"],
            "ingredients": [
                {
                    "name": "ground turkey",
                    "quantity": 1.5,
                    "unit": "lb",
                    "source_line": "1 1/2 lb turkey",
                },
                {"name": "rice", "quantity": 2, "unit": "cup"},
                {"name": "salt"},
            ],
        },
    )
    original = resp.json()

    resp = await duplicate(client, original["id"])

    assert resp.status_code == 201, resp.text
    copy = resp.json()
    assert copy["id"] != original["id"]
    for field in COPIED:
        assert copy[field] == original[field], field
    fields = ("name", "quantity", "unit", "source_line")
    assert [[i[f] for f in fields] for i in copy["ingredients"]] == [
        [i[f] for f in fields] for i in original["ingredients"]
    ]
    assert len(copy["ingredients"]) == 3
    assert not {i["id"] for i in copy["ingredients"]} & {i["id"] for i in original["ingredients"]}
    assert copy["created_at"] >= original["created_at"]

    async with session_factory() as session:
        rows = await session.scalars(
            select(Ingredient).where(Ingredient.recipe_id == copy["id"]).order_by(Ingredient.id)
        )
        assert [row.position for row in rows] == [0, 1, 2]


async def test_duplicate_title_says_copy(client):
    turkey = await make_recipe(client, "Turkey bowls", [])
    assert (await duplicate(client, turkey["id"])).json()["title"] == "Turkey bowls (copy)"

    long = await make_recipe(client, "x" * 200, [])
    title = (await duplicate(client, long["id"])).json()["title"]
    assert len(title) == 200
    assert title == "x" * 193 + " (copy)"


async def test_duplicate_copies_the_photo_to_its_own_file(client, images_dir):
    original = await make_recipe(client, "Cake", [])
    resp = await client.post(
        f"/api/recipes/{original['id']}/image",
        files={"file": ("cake.png", PNG_BYTES, "image/png")},
    )
    original = resp.json()

    copy = (await duplicate(client, original["id"])).json()

    assert copy["image_filename"] != original["image_filename"]
    assert copy["image_filename"].endswith(".png")
    assert (images_dir / copy["image_filename"]).read_bytes() == PNG_BYTES

    assert (await client.delete(f"/api/recipes/{original['id']}")).status_code == 204
    assert not (IMAGES_DIR / original["image_filename"]).exists()
    assert (images_dir / copy["image_filename"]).read_bytes() == PNG_BYTES


async def test_duplicate_without_a_photo_has_none(client):
    original = await make_recipe(client, "Cake", [])
    assert (await duplicate(client, original["id"])).json()["image_filename"] is None


async def test_duplicate_leaves_the_plan_alone(client):
    recipe = await make_recipe(client, "Tacos", [])
    await plan(client, "2026-07-20", "dinner", recipe["id"])
    week = "2026-07-20"
    resp = await client.post(
        "/api/meal-plan/picks", json={"week_start": week, "recipe_id": recipe["id"]}
    )
    assert resp.status_code == 201, resp.text

    assert (await duplicate(client, recipe["id"])).status_code == 201

    entries = await client.get(
        "/api/meal-plan", params={"start": "2026-07-20", "end": "2026-07-26"}
    )
    assert [e["recipe"]["title"] for e in entries.json()] == ["Tacos"]
    picks = await client.get("/api/meal-plan/picks", params={"week": week})
    assert [p["recipe"]["title"] for p in picks.json()] == ["Tacos"]


async def test_duplicate_unknown_recipe_is_404(client):
    assert (await duplicate(client, 9999)).status_code == 404


async def test_a_failed_duplicate_leaves_no_photo_behind(client, images_dir, monkeypatch):
    original = await make_recipe(client, "Cake", [])
    resp = await client.post(
        f"/api/recipes/{original['id']}/image",
        files={"file": ("cake.png", PNG_BYTES, "image/png")},
    )
    assert resp.status_code == 200, resp.text
    before = set(images_dir.iterdir())

    async def refused(self):
        raise OSError("disk full")

    monkeypatch.setattr(AsyncSession, "commit", refused)
    with pytest.raises(OSError):
        await duplicate(client, original["id"])

    assert set(images_dir.iterdir()) == before
