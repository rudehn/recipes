"""Moving stored keys when `canonical_key` stopped dropping compound names.

What is worth proving: the migration's frozen keys are the app's keys, so
what it moves lands where the app looks; a database seeded the old way comes
out with the owner's picks, merges, marks and dismissals under the new keys;
collisions keep the hand pick and the row already there; and a merge that
now joins a key to itself is gone.

Runs on a throwaway SQLite file, and on Postgres as well when
`MIGRATION_TEST_POSTGRES_URL` names an empty database
(`postgresql+asyncpg://...`), since production runs it there.
"""

import importlib.util
import os
from datetime import UTC, datetime
from pathlib import Path

import pytest
from sqlalchemy import Connection, DateTime, bindparam
from sqlalchemy import text as _text
from sqlalchemy.ext.asyncio import create_async_engine

from alembic import command
from app.migrations import alembic_config
from app.services.canonical import canonical_key
from app.services.nutrition.defaults import nutrition_key

BEFORE = "f7a2c5d9b4e8"
REKEYED = "74b555d6b08b"

_PATH = next(
    (Path(__file__).parent.parent / "alembic" / "versions").glob(f"*_{REKEYED}_*.py")
)
_spec = importlib.util.spec_from_file_location("rekey_migration", _PATH)
migration = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(migration)

NAMES = [
    "hot sauce", "Hot Sauce", "sauce", "soy sauce", "hot dogs", "hot water",
    "warm water", "large eggs, at room temperature", "minced garlic",
    "medium grain white rice", "small curd cottage cheese", "crushed red pepper",
    "crushed red pepper flakes", "red pepper", "crushed tomatoes", "tomatoes",
    "dried red chilies", "chilis", "chili", "kiwis", "thai basil leaves",
    "fresh thai basil leaves", "fresh mint leaves", "kaffir lime leaves",
    "bay leaves", "cookies", "brownies", "pies", "berries", "olives",
    "chicken breasts, cooked and shredded", "cooked medium grain white rice",
    "onion (small dice, (265 g, 2 cups) $0.72)", "jalapeño", "boneless, skinless chicken breasts",
    "firmly packed brown sugar", "kosher salt (or to taste)", "***", "pecan halves",
    "hot chili oil- to taste (or sriracha)", "salt - to taste", "half-and-half",
]


def test_the_frozen_new_keys_are_the_apps_keys():
    """What the migration moves to is where the app looks. When
    `canonical_key` changes again, this fails: that change needs a migration
    of its own, freezing the keys as they are here as its old ones."""
    for name in NAMES:
        assert migration.NEW.key(name) == canonical_key(name), name
        assert migration.NEW.nutrition_key(name) == nutrition_key(name), name


@pytest.mark.parametrize(
    ("name", "old"),
    [
        ("hot sauce", "sauce"),
        ("crushed red pepper", "red-pepper"),
        ("crushed tomatoes", "tomato"),
        ("medium grain white rice", "grain-white-rice"),
        ("dried red chilies", "dried-red-chily"),
        ("thai basil leaves", "thai-basil-leave"),
        ("cookies", "cooky"),
        ("chilis", "chilis"),
        ("large eggs", "egg"),
        ("hot chili oil- to taste (or sriracha)", "chili-oil-"),
    ],
)
def test_the_frozen_old_keys_are_the_keys_stored(name, old):
    assert migration.OLD.key(name) == old


@pytest.fixture(params=["sqlite", "postgres"])
async def db_url(request, tmp_path):
    if request.param == "sqlite":
        yield f"sqlite+aiosqlite:///{tmp_path}/rekey.db"
        return
    url = os.environ.get("MIGRATION_TEST_POSTGRES_URL")
    if not url:
        pytest.skip("MIGRATION_TEST_POSTGRES_URL is not set")
    yield url
    engine = create_async_engine(url)
    async with engine.begin() as conn:
        await conn.execute(text("DROP SCHEMA public CASCADE"))
        await conn.execute(text("CREATE SCHEMA public"))
    await engine.dispose()


async def run(db_url: str, fn):
    engine = create_async_engine(db_url)
    try:
        async with engine.begin() as conn:
            return await conn.run_sync(fn)
    finally:
        await engine.dispose()


def migrate(revision: str, down: bool = False):
    def apply(conn: Connection) -> None:
        (command.downgrade if down else command.upgrade)(alembic_config(conn), revision)

    return apply


EARLY = datetime(2026, 11, 1, tzinfo=UTC)
LATE = datetime(2026, 12, 1, tzinfo=UTC)

RECIPE_NAMES = [
    "hot sauce", "red pepper", "crushed red pepper", "medium grain white rice",
    "cooked medium grain white rice", "thai basil leaves", "fresh thai basil leaves",
    "fresh mint leaves", "dried red chilies", "chilis", "chili", "kiwis", "kiwi",
    "tomatoes", "crushed tomatoes",
]


def text(sql: str):
    """SQL whose `:at` is a timestamp, bound as one on either database."""
    clause = _text(sql)
    if ":at" in sql:
        clause = clause.bindparams(bindparam("at", type_=DateTime(timezone=True)))
    return clause


def seed_the_old_way(conn: Connection) -> None:
    """The live database's shape: rows stored under the keys the old
    `canonical_key` gave these names."""
    conn.execute(
        text(
            "INSERT INTO recipes (id, title, description, instructions, created_at, updated_at)"
            " VALUES (1, 'Larb', '', '', :at, :at)"
        ),
        {"at": EARLY},
    )
    for position, name in enumerate(RECIPE_NAMES):
        conn.execute(
            text("INSERT INTO ingredients (recipe_id, name, position) VALUES (1, :name, :p)"),
            {"name": name, "p": position},
        )
    conn.execute(text("INSERT INTO pantry_items (name, in_stock) VALUES ('Hot Sauce', true)"))

    products = [
        # key, location, product, hand-picked, resolved
        ("sauce", "L1", "hot-sauce-upc", True, EARLY),
        ("red-pepper", "L1", "bell-pepper-upc", True, EARLY),
        ("grain-white-rice", "L1", "calrose-upc", True, EARLY),
        ("tomato", "L1", "roma-upc", False, EARLY),
        ("dried-red-chily", "L1", "arbol-upc", True, EARLY),
        # Two old keys that are one now: the hand pick wins over the automatic.
        ("chilis", "L1", "chili-hand-upc", True, EARLY),
        ("chili", "L1", "chili-auto-upc", False, LATE),
        # Both hand-picked: the row already at the key stays.
        ("chilis", "L2", "chilis-hand-upc", True, LATE),
        ("chili", "L2", "chili-hand-upc", True, EARLY),
        # An automatic pick searched for the old words is searched again.
        ("thai-basil-leave", "L1", None, False, EARLY),
        ("sauce", "L2", "bbq-sauce-upc", False, EARLY),
    ]
    for key, location, upc, confirmed, at in products:
        conn.execute(
            text(
                "INSERT INTO ingredient_product_matches"
                " (canonical_key, location_id, product_id, user_confirmed, matcher_version,"
                " resolved_at) VALUES (:k, :l, :p, :c, 1, :at)"
            ),
            {"k": key, "l": location, "p": upc, "c": confirmed, "at": at},
        )
    foods = [
        ("mint-leave", 1001),
        ("thai-basil-leave", 1002),
        ("cooked-grain-white-rice", 1003),
        ("grain-white-rice", 1004),
        ("sauce", None),
    ]
    for key, fdc in foods:
        conn.execute(
            text(
                "INSERT INTO ingredient_food_matches (key, fdc_id, chosen_at)"
                " VALUES (:k, :f, :at)"
            ),
            {"k": key, "f": fdc, "at": EARLY},
        )
    merges = [
        ("fresh-thai-basil-leave", "thai-basil-leave"),
        # No name keys "mint-leave" any more: its last word says where it goes.
        ("fresh-mint-leave", "mint-leave"),
        # Now one key: the merge means nothing.
        ("kiwis", "kiwi"),
    ]
    for source, target in merges:
        conn.execute(
            text(
                "INSERT INTO ingredient_merges (from_key, to_key, merged_at)"
                " VALUES (:f, :t, :at)"
            ),
            {"f": source, "t": target, "at": EARLY},
        )
    for a, b in [("chili", "chilis"), ("red-pepper", "sauce")]:
        conn.execute(
            text("INSERT INTO ingredient_merge_dismissals (key_a, key_b, dismissed_at)"
                 " VALUES (:a, :b, :at)"),
            {"a": a, "b": b, "at": EARLY},
        )
    conn.execute(
        text(
            "INSERT INTO grocery_checks (key, status, updated_at)"
            " VALUES ('sauce', 'bought', :at)"
        ),
        {"at": EARLY},
    )
    conn.execute(
        text(
            "INSERT INTO cart_sent_lines (key, upc, description, quantity, sent_at)"
            " VALUES ('grain-white-rice', 'calrose-upc', 'Calrose rice', 1, :at)"
        ),
        {"at": EARLY},
    )


def stored(conn: Connection) -> dict[str, set[tuple]]:
    def rows(sql: str) -> set[tuple]:
        return {tuple(r) for r in conn.execute(text(sql))}

    return {
        "products": rows(
            "SELECT canonical_key, location_id, product_id, user_confirmed"
            " FROM ingredient_product_matches"
        ),
        "foods": rows("SELECT key, fdc_id FROM ingredient_food_matches"),
        "merges": rows("SELECT from_key, to_key FROM ingredient_merges"),
        "dismissals": rows("SELECT key_a, key_b FROM ingredient_merge_dismissals"),
        "checks": rows("SELECT key, status FROM grocery_checks"),
        "cart": rows("SELECT key, upc FROM cart_sent_lines"),
    }


async def test_stored_keys_move_to_the_keys_their_names_have_now(db_url):
    await run(db_url, migrate(BEFORE))
    await run(db_url, seed_the_old_way)

    await run(db_url, migrate(REKEYED))

    after = await run(db_url, stored)
    assert after["products"] == {
        ("hot-sauce", "L1", "hot-sauce-upc", True),
        # "red pepper" still keys here, so its pick stays, and "crushed red
        # pepper" - the flakes the pick was wrong for - starts fresh.
        ("red-pepper", "L1", "bell-pepper-upc", True),
        ("medium-grain-white-rice", "L1", "calrose-upc", True),
        ("tomato", "L1", "roma-upc", False),
        ("dried-red-chili", "L1", "arbol-upc", True),
        ("chili", "L1", "chili-hand-upc", True),
        ("chili", "L2", "chili-hand-upc", True),
    }
    assert after["foods"] == {
        ("mint-leaf", 1001),
        ("thai-basil-leaf", 1002),
        ("cooked-medium-grain-white-rice", 1003),
        ("medium-grain-white-rice", 1004),
        ("hot-sauce", None),
    }
    assert after["merges"] == {
        ("fresh-thai-basil-leaf", "thai-basil-leaf"),
        ("fresh-mint-leaf", "mint-leaf"),
    }
    assert after["dismissals"] == {("hot-sauce", "red-pepper")}
    assert after["checks"] == {("hot-sauce", "bought")}
    assert after["cart"] == {("medium-grain-white-rice", "calrose-upc")}

    # And they are where the app looks.
    for name in ["Hot Sauce", "medium grain white rice", "dried red chilies", "chilis"]:
        assert canonical_key(name) in {key for key, *_ in after["products"]}
    assert nutrition_key("cooked medium grain white rice") in {k for k, _ in after["foods"]}


async def test_downgrade_moves_them_back(db_url):
    await run(db_url, migrate(BEFORE))
    await run(db_url, seed_the_old_way)
    await run(db_url, migrate(REKEYED))

    await run(db_url, migrate(BEFORE, down=True))

    back = await run(db_url, stored)
    assert ("sauce", "L1", "hot-sauce-upc", True) in back["products"]
    assert ("grain-white-rice", "L1", "calrose-upc", True) in back["products"]
    assert ("thai-basil-leave", 1002) in back["foods"]
    assert ("cooked-grain-white-rice", 1003) in back["foods"]
    assert back["merges"] == {
        ("fresh-thai-basil-leave", "thai-basil-leave"),
        ("fresh-mint-leave", "mint-leave"),
    }
    assert back["checks"] == {("sauce", "bought")}


async def test_a_database_with_nothing_stored_migrates(db_url):
    await run(db_url, migrate(BEFORE))
    await run(db_url, migrate("head"))
    await run(db_url, migrate(BEFORE, down=True))
