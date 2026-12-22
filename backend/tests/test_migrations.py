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
    # Stopped where the keys moved: the marks table was rebuilt after.
    await run(db_url, upgrade_to("f1c8d4a7b2e6"))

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


MARKS_BEFORE = "e7a9c1d3f5b6"
# The revision that made marks belong to days. These tests read the old
# `cart_sent_lines`, which the next revision rebuilds.
MARKS_AFTER = "a1c3e5f7b9d2"


def seed_marks(sends: list[str], marks: dict[str, str]) -> Callable[[Connection], None]:
    """Sends by `sent_at` and marks by key and `updated_at`, in the old tables."""

    def seed(conn: Connection) -> None:
        for n, sent_at in enumerate(sends):
            conn.execute(
                text(
                    "INSERT INTO cart_sent_lines (key, upc, description, quantity, sent_at)"
                    " VALUES (:key, '0001', 'Thing', 1, :sent_at)"
                ),
                {"key": f"line-{n}", "sent_at": sent_at},
            )
        for key, updated_at in marks.items():
            conn.execute(
                text(
                    "INSERT INTO grocery_checks (key, status, updated_at)"
                    " VALUES (:key, 'have', :updated_at)"
                ),
                {"key": key, "updated_at": updated_at},
            )

    return seed


def marks_now(conn: Connection) -> list[tuple[str, str, str]]:
    return [
        (key, str(start), str(end))
        for key, start, end in conn.execute(
            text("SELECT key, start, end FROM grocery_marks ORDER BY key")
        )
    ]


async def migrate_marks(db_url, sends, marks):
    await run(db_url, upgrade_to(MARKS_BEFORE))
    await run(db_url, seed_marks(sends, marks))
    await run(db_url, upgrade_to(MARKS_AFTER))
    return await run(db_url, marks_now)


async def test_marks_from_before_the_last_send_are_dropped_and_the_rest_get_next_week(db_url):
    """A send on Sunday 20 Dec is shopping for the week after: Monday 21 to 27."""
    kept = await migrate_marks(
        db_url,
        sends=["2026-12-14 09:00:00.000000", "2026-12-20 18:30:00.000000"],
        marks={
            "old": "2026-12-19 12:00:00.000000",
            "same-day": "2026-12-20 08:00:00.000000",
            "later": "2026-12-21 08:00:00.000000",
        },
    )

    assert kept == [
        ("later", "2026-12-21", "2026-12-27"),
        ("same-day", "2026-12-21", "2026-12-27"),
    ]


async def test_marks_from_the_first_send_of_the_shopped_week_are_kept(db_url):
    """A Sunday 20 Dec send and a Tuesday 22 Dec top-up both shop for 21-27."""
    kept = await migrate_marks(
        db_url,
        sends=["2026-12-20 18:30:00.000000", "2026-12-22 10:00:00.000000"],
        marks={
            "before": "2026-12-19 12:00:00.000000",
            "after-sunday": "2026-12-21 08:00:00.000000",
        },
    )

    assert kept == [("after-sunday", "2026-12-21", "2026-12-27")]


async def test_marks_after_a_midweek_send_get_that_week(db_url):
    """A send on Wednesday 16 Dec shopped for Monday 14 to Sunday 20."""
    kept = await migrate_marks(
        db_url,
        sends=["2026-12-16 12:00:00.000000"],
        marks={"old": "2026-12-15 12:00:00.000000", "new": "2026-12-17 12:00:00.000000"},
    )

    assert kept == [("new", "2026-12-14", "2026-12-20")]


async def test_a_friday_send_shops_for_the_next_week(db_url):
    kept = await migrate_marks(
        db_url,
        sends=["2026-12-18 12:00:00.000000"],
        marks={"new": "2026-12-18 13:00:00.000000"},
    )

    assert kept == [("new", "2026-12-21", "2026-12-27")]


async def test_with_no_sends_every_mark_is_dropped(db_url):
    kept = await migrate_marks(
        db_url, sends=[], marks={"a": "2026-12-17 12:00:00.000000"}
    )

    assert kept == []


async def test_the_marks_migration_leaves_the_sent_lines_alone(db_url):
    await migrate_marks(
        db_url, sends=["2026-12-16 12:00:00.000000"], marks={"a": "2026-12-17 12:00:00.000000"}
    )

    def sent(conn: Connection):
        return conn.execute(text("SELECT key, sent_at FROM cart_sent_lines")).all()

    assert len(await run(db_url, sent)) == 1


async def test_the_marks_migration_can_be_taken_back(db_url):
    await migrate_marks(
        db_url, sends=["2026-12-16 12:00:00.000000"], marks={"a": "2026-12-17 12:00:00.000000"}
    )

    await run(db_url, downgrade_to(MARKS_BEFORE))

    def old(conn: Connection):
        return conn.execute(text("SELECT key, status FROM grocery_checks")).all()

    assert [tuple(r) for r in await run(db_url, old)] == [("a", "have")]



def seed_old_sends(sends: dict[str, str], staples: dict[str, bool]) -> Callable[[Connection], None]:
    """Old cart lines by key and `sent_at`, and staples by name and stock."""

    def seed(conn: Connection) -> None:
        for key, sent_at in sends.items():
            conn.execute(
                text(
                    "INSERT INTO cart_sent_lines (key, upc, description, quantity, sent_at)"
                    " VALUES (:key, '0001', 'Thing', 2, :sent_at)"
                ),
                {"key": key, "sent_at": sent_at},
            )
        for name, in_stock in staples.items():
            conn.execute(
                text("INSERT INTO pantry_items (name, in_stock) VALUES (:name, :in_stock)"),
                {"name": name, "in_stock": in_stock},
            )

    return seed


def sends_now(conn: Connection):
    sends = [
        (str(start), str(end), state, modality)
        for start, end, state, modality in conn.execute(
            text('SELECT start, "end", state, modality FROM cart_sends')
        )
    ]
    lines = [
        tuple(row)
        for row in conn.execute(
            text(
                "SELECT key, quantity, received, restocked, spare_base FROM cart_sent_lines"
                " ORDER BY key"
            )
        )
    ]
    uses = conn.execute(text("SELECT COUNT(*) FROM cart_sent_uses")).scalar()
    staples = dict(conn.execute(text("SELECT name, in_stock FROM pantry_items")).all())
    return sends, lines, uses, staples


async def migrate_sends(db_url, sends, staples):
    await run(db_url, upgrade_to(MARKS_AFTER))
    await run(db_url, seed_old_sends(sends, staples))
    await run(db_url, upgrade_to("head"))
    return await run(db_url, sends_now)


async def test_only_the_newest_days_lines_are_kept_as_one_send_of_the_shopped_week(db_url):
    """A send on Sunday 20 Dec shopped for Monday 21 to 27."""
    sends, lines, uses, staples = await migrate_sends(
        db_url,
        sends={
            "old": "2026-12-14 09:00:00.000000",
            "chicken": "2026-12-20 18:30:00.000000",
            "rice": "2026-12-20 18:30:01.000000",
        },
        staples={"Rice": False, "Salt": False},
    )

    assert sends == [("2026-12-21", "2026-12-27", "sent", "PICKUP")]
    assert lines == [("chicken", 2, 1, 0, None), ("rice", 2, 1, 0, None)]
    assert uses == 0
    # What was sent is in stock, and nothing else moved.
    assert staples == {"Rice": 1, "Salt": 0}


async def test_a_top_up_for_the_same_week_is_kept_beside_the_first_send(db_url):
    """Sunday 20 Dec and Tuesday 22 Dec both shop for 21-27: both survive,
    as one send a day."""
    sends, lines, _, _ = await migrate_sends(
        db_url,
        sends={
            "old": "2026-12-14 09:00:00.000000",
            "chicken": "2026-12-20 18:30:00.000000",
            "milk": "2026-12-22 10:00:00.000000",
        },
        staples={},
    )

    assert sends == [
        ("2026-12-21", "2026-12-27", "sent", "PICKUP"),
        ("2026-12-21", "2026-12-27", "sent", "PICKUP"),
    ]
    assert [line[0] for line in lines] == ["chicken", "milk"]


async def test_staples_are_matched_to_sent_lines_by_ingredient_key_and_merges(db_url):
    await run(db_url, upgrade_to(MARKS_AFTER))

    def merge(conn: Connection) -> None:
        conn.execute(
            text(
                "INSERT INTO ingredient_merges (from_key, to_key, merged_at)"
                " VALUES ('ground-cumin', 'cumin', '2026-12-01 00:00:00')"
            )
        )

    await run(db_url, merge)
    await run(
        db_url,
        seed_old_sends(
            dict.fromkeys(("olive-oil", "egg", "2-milk", "cumin"), "2026-12-16 12:00:00.000000"),
            {
                "Olive oil": False,
                "Eggs": False,
                "2% Milk": False,
                "Ground cumin": False,
                "Salt": False,
            },
        ),
    )
    await run(db_url, upgrade_to("head"))

    _, _, _, staples = await run(db_url, sends_now)

    assert staples == {
        "Olive oil": 1, "Eggs": 1, "2% Milk": 1, "Ground cumin": 1, "Salt": 0
    }


async def test_a_wednesday_send_covers_its_own_week(db_url):
    sends, lines, _, _ = await migrate_sends(
        db_url, sends={"chicken": "2026-12-16 12:00:00.000000"}, staples={}
    )

    assert sends == [("2026-12-14", "2026-12-20", "sent", "PICKUP")]
    assert [line[0] for line in lines] == ["chicken"]


async def test_with_no_sends_there_are_no_sends_afterwards(db_url):
    sends, lines, uses, _ = await migrate_sends(db_url, sends={}, staples={})

    assert (sends, lines, uses) == ([], [], 0)


async def test_the_sends_migration_can_be_taken_back(db_url):
    await migrate_sends(
        db_url, sends={"chicken": "2026-12-16 12:00:00.000000"}, staples={}
    )

    await run(db_url, downgrade_to("a1c3e5f7b9d2"))

    def old(conn: Connection):
        return conn.execute(text("SELECT key, quantity FROM cart_sent_lines")).all()

    assert [tuple(r) for r in await run(db_url, old)] == [("chicken", 2)]
