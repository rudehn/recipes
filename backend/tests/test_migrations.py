"""Migrations, and the handover from the create_all era.

The risk these cover is data loss: a database built before Alembic existed has
no `alembic_version` table, and treating it as a fresh one would mean creating
tables that already hold recipes. Every test here runs against its own
throwaway SQLite file rather than the shared test database.
"""

from collections.abc import Callable

import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy import Connection, inspect, text
from sqlalchemy.ext.asyncio import create_async_engine

from alembic import command
from app.db import Base
from app.migrations import _upgrade, alembic_config

INITIAL_SCHEMA = "9c1a7f4b2e05"

# The furthest a create_all-era database can have got. Nothing past this
# revision was ever built by anything but Alembic, so this - not head - is the
# shape the adoption path has to recognise, and head moves away from it every
# time a migration lands.
SERVINGS_ADDED = "b3d6e82a41f7"


@pytest.fixture
def db_url(tmp_path) -> str:
    return f"sqlite+aiosqlite:///{tmp_path}/migrate.db"


async def run(db_url: str, fn: Callable[[Connection], object]):
    """Run a sync callable against its own connection, as the app does."""
    engine = create_async_engine(db_url)
    try:
        async with engine.begin() as conn:
            return await conn.run_sync(fn)
    finally:
        await engine.dispose()


def upgrade_to(revision: str) -> Callable[[Connection], None]:
    def apply(conn: Connection) -> None:
        command.upgrade(alembic_config(conn), revision)

    return apply


def downgrade_to(revision: str) -> Callable[[Connection], None]:
    def apply(conn: Connection) -> None:
        command.downgrade(alembic_config(conn), revision)

    return apply


def forget_alembic(conn: Connection) -> None:
    """Turn a migrated database back into a create_all-era one."""
    conn.execute(text("DROP TABLE alembic_version"))


def current_revision(conn: Connection) -> str | None:
    return MigrationContext.configure(conn).get_current_revision()


def head_revision(conn: Connection) -> str:
    script = ScriptDirectory.from_config(alembic_config(conn))
    return script.get_current_head()


def columns_of(table: str) -> Callable[[Connection], set[str]]:
    return lambda conn: {c["name"] for c in inspect(conn).get_columns(table)}


def table_names(conn: Connection) -> set[str]:
    return set(inspect(conn).get_table_names())


def seed_recipe(conn: Connection) -> None:
    conn.execute(
        text(
            "INSERT INTO recipes (id, title, description, instructions,"
            " created_at, updated_at)"
            " VALUES (1, 'Carbonara', '', 'Boil water', '2026-07-01', '2026-07-01')"
        )
    )
    conn.execute(
        text(
            "INSERT INTO meal_plan_entries (plan_date, meal, recipe_id, created_at)"
            " VALUES ('2026-07-02', 'dinner', 1, '2026-07-01')"
        )
    )


def recipe_titles(conn: Connection) -> list[str]:
    return [r[0] for r in conn.execute(text("SELECT title FROM recipes"))]


async def test_upgrade_builds_the_schema_the_models_describe(db_url):
    """Guards against migrations and models drifting apart.

    Compared the way alembic/env.py compares, server defaults included, so
    this fails exactly when `alembic check` would. Comparing less let a
    server default the models did not declare sit unnoticed until the next
    autogenerate tried to drop it.
    """
    await run(db_url, _upgrade)

    def differences(conn: Connection):
        context = MigrationContext.configure(
            conn, opts={"compare_type": True, "compare_server_default": True}
        )
        return compare_metadata(context, Base.metadata)

    assert await run(db_url, differences) == []


async def test_fresh_database_lands_on_head(db_url):
    await run(db_url, _upgrade)

    assert await run(db_url, current_revision) == await run(db_url, head_revision)


async def test_upgrade_is_idempotent(db_url):
    await run(db_url, _upgrade)
    await run(db_url, _upgrade)

    assert await run(db_url, current_revision) == await run(db_url, head_revision)


async def test_pre_alembic_database_keeps_its_data(db_url):
    """The production case: a create_all-era schema, real rows, no
    alembic_version.

    Built to `SERVINGS_ADDED` rather than to head on purpose. A real
    pre-Alembic database stops there, because every later table exists only
    because a migration made it, so adopting one means stamping *and* then
    migrating forward. Building this to head would stamp a database that is
    already current and then try to create tables it already has.
    """
    await run(db_url, upgrade_to(SERVINGS_ADDED))
    await run(db_url, forget_alembic)
    await run(db_url, seed_recipe)

    await run(db_url, _upgrade)

    assert await run(db_url, recipe_titles) == ["Carbonara"]
    assert await run(db_url, current_revision) == await run(db_url, head_revision)
    # The forward migration really ran, rather than the database merely being
    # stamped and left where it was.
    assert "app_settings" in await run(db_url, table_names)


async def test_pre_alembic_database_without_servings_is_upgraded(db_url):
    """An older deployment that never ran the startup ALTER still catches up."""
    await run(db_url, upgrade_to(INITIAL_SCHEMA))
    await run(db_url, forget_alembic)
    await run(db_url, seed_recipe)
    assert "servings" not in await run(db_url, columns_of("meal_plan_entries"))

    await run(db_url, _upgrade)

    assert "servings" in await run(db_url, columns_of("meal_plan_entries"))
    assert await run(db_url, recipe_titles) == ["Carbonara"]
    assert await run(db_url, current_revision) == await run(db_url, head_revision)


async def test_downgrade_returns_to_the_initial_schema(db_url):
    await run(db_url, _upgrade)

    await run(db_url, downgrade_to(INITIAL_SCHEMA))

    assert "servings" not in await run(db_url, columns_of("meal_plan_entries"))
    assert await run(db_url, current_revision) == INITIAL_SCHEMA


async def test_misparsed_ingredients_are_re_read_and_their_keys_moved(db_url):
    """A row saved with the amount inside its name is parsed again, and the
    product remembered under its old key follows it to the new one."""
    before = "e3a9c5d17b04"
    await run(db_url, upgrade_to(before))

    def seed(conn: Connection) -> None:
        conn.execute(
            text(
                "INSERT INTO recipes "
                "(id, title, description, instructions, created_at, updated_at) "
                "VALUES (1, 'Salsa', '', '', '2026-09-01', '2026-09-01')"
            )
        )
        conn.execute(
            text(
                "INSERT INTO ingredients (id, recipe_id, name, quantity, unit, position) VALUES "
                "(1, 1, 'Optional: 1 diced ripe avocado', NULL, NULL, 0), "
                "(2, 1, 'salt', NULL, NULL, 1)"
            )
        )
        conn.execute(
            text(
                "INSERT INTO ingredient_product_matches (canonical_key, location_id, "
                "product_id, user_confirmed, matcher_version, resolved_at) "
                "VALUES ('1-avocado', '01400765', '0002', 1, 2, '2026-09-01')"
            )
        )
        conn.execute(
            text(
                "INSERT INTO grocery_checks (key, status, updated_at) "
                "VALUES ('1-avocado', 'have', '2026-09-01')"
            )
        )

    await run(db_url, seed)
    await run(db_url, upgrade_to("head"))

    def check(conn: Connection) -> None:
        row = conn.execute(
            text("SELECT name, quantity, unit, source_line FROM ingredients WHERE id = 1")
        ).one()
        assert row == ("diced ripe avocado (optional)", 1.0, None, "Optional: 1 diced ripe avocado")
        # Untouched: nothing to re-read.
        assert conn.execute(text("SELECT name, quantity FROM ingredients WHERE id = 2")).one() == (
            "salt", None
        )
        assert conn.execute(
            text("SELECT canonical_key FROM ingredient_product_matches")
        ).scalars().all() == ["avocado"]
        assert conn.execute(text("SELECT key FROM grocery_checks")).scalars().all() == ["avocado"]

    await run(db_url, check)


async def test_meals_are_read_from_tags(db_url):
    """A recipe tagged for a meal is marked for it once, however many of its
    tags say so; a tag that names no meal marks nothing."""
    await run(db_url, upgrade_to("a8c3e5f7b9d1"))

    def seed(conn: Connection) -> None:
        conn.execute(
            text(
                "INSERT INTO recipes "
                "(id, title, description, instructions, created_at, updated_at) "
                "VALUES (1, 'Curry', '', '', '2026-09-01', '2026-09-01'), "
                "(2, 'Oats', '', '', '2026-09-01', '2026-09-01'), "
                "(3, 'Larb', '', '', '2026-09-01', '2026-09-01')"
            )
        )
        conn.execute(
            text(
                "INSERT INTO recipe_tags (recipe_id, name) VALUES "
                "(1, 'dinner'), (1, 'main course'), (1, 'thai'), (2, 'breakfast'), (3, 'thai')"
            )
        )

    await run(db_url, seed)
    await run(db_url, upgrade_to("head"))

    def check(conn: Connection) -> None:
        rows = conn.execute(text("SELECT recipe_id, meal FROM recipe_meals")).all()
        assert set(rows) == {(1, "dinner"), (2, "breakfast")}
        assert len(rows) == 2

    await run(db_url, check)
