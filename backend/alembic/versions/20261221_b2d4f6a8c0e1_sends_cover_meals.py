"""A send covers meals, not a trip

`cart_sent_lines` was one row per ingredient, kept until "Start a new trip",
which nobody pressed, so a send from October still held chicken back in
December. A send now has its own row, and its lines know the meals they were
for (ADR 15).

Old lines have no meals, so the migration keeps only what the newest send
could still be holding: the lines sent on the day of the newest send, D, as
one send covering the week it was shopping for, W. They have no uses, so they
cover that ingredient on any list that shares a day with W. Everything older
is dropped. A staple the kept lines name is put back in stock, since sending
it did that.

D and W are the ones the marks migration used.

Revision ID: b2d4f6a8c0e1
Revises: a1c3e5f7b9d2
Create Date: 2026-12-21
"""

import uuid
from collections.abc import Sequence
from datetime import date, datetime, timedelta

import sqlalchemy as sa
from alembic import op

revision: str = "b2d4f6a8c0e1"
down_revision: str | None = "a1c3e5f7b9d2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _moment(value: datetime | str) -> datetime:
    """A stored timestamp as a datetime.

    SQLite hands back the text it stored; Postgres hands back a datetime.
    """
    return datetime.fromisoformat(value) if isinstance(value, str) else value


def _shopped_week(sent: date) -> tuple[date, date]:
    """Monday to Sunday of the week a send on this day was shopping for."""
    monday = sent - timedelta(days=sent.weekday())
    if sent.weekday() >= 4:
        monday += timedelta(days=7)
    return monday, monday + timedelta(days=6)


def upgrade() -> None:
    bind = op.get_bind()
    old = list(
        bind.execute(
            sa.text("SELECT key, upc, description, quantity, sent_at FROM cart_sent_lines")
        )
    )
    op.drop_table("cart_sent_lines")

    sends = op.create_table(
        "cart_sends",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("start", sa.Date(), nullable=False),
        sa.Column("end", sa.Date(), nullable=False),
        sa.Column("modality", sa.String(length=16), nullable=False),
        sa.Column("state", sa.String(length=16), nullable=False),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("result", sa.Text(), nullable=True),
        sa.PrimaryKeyConstraint("id"),
    )
    lines = op.create_table(
        "cart_sent_lines",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("send_id", sa.String(length=36), nullable=False),
        sa.Column("key", sa.String(length=300), nullable=False),
        sa.Column("upc", sa.String(length=32), nullable=False),
        sa.Column("description", sa.String(length=300), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("received", sa.Boolean(), server_default=sa.true(), nullable=False),
        sa.Column("restocked", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("spare_dimension", sa.String(length=16), nullable=True),
        sa.Column("spare_base", sa.Float(), nullable=True),
        sa.ForeignKeyConstraint(["send_id"], ["cart_sends.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_cart_sent_lines_key"), "cart_sent_lines", ["key"])
    op.create_table(
        "cart_sent_uses",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("line_id", sa.Integer(), nullable=False),
        sa.Column("meal_key", sa.String(length=40), nullable=False),
        sa.Column("plan_date", sa.Date(), nullable=False),
        sa.Column("recipe_id", sa.Integer(), nullable=False),
        sa.Column("unit", sa.String(length=40), nullable=True),
        sa.Column("quantity", sa.Float(), nullable=True),
        sa.ForeignKeyConstraint(["line_id"], ["cart_sent_lines.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_cart_sent_uses_meal_key"), "cart_sent_uses", ["meal_key"])
    op.create_index(op.f("ix_cart_sent_uses_plan_date"), "cart_sent_uses", ["plan_date"])

    if not old:
        return
    newest = max(_moment(row.sent_at) for row in old)
    day = newest.date()
    kept = [row for row in old if _moment(row.sent_at).date() == day]
    start, end = _shopped_week(day)
    send_id = str(uuid.uuid4())
    op.bulk_insert(
        sends,
        [
            {
                "id": send_id,
                "start": start,
                "end": end,
                "modality": "PICKUP",
                "state": "sent",
                "sent_at": newest,
                "result": None,
            }
        ],
    )
    op.bulk_insert(
        lines,
        [
            {
                "send_id": send_id,
                "key": row.key,
                "upc": row.upc,
                "description": row.description,
                "quantity": row.quantity,
                "received": True,
                "restocked": False,
                "spare_dimension": None,
                "spare_base": None,
            }
            for row in kept
        ],
    )

    keys = {row.key for row in kept}
    for staple_id, name in list(bind.execute(sa.text("SELECT id, name FROM pantry_items"))):
        if name.lower() in keys:
            bind.execute(
                sa.text("UPDATE pantry_items SET in_stock = :stocked WHERE id = :id"),
                {"stocked": True, "id": staple_id},
            )


def downgrade() -> None:
    bind = op.get_bind()
    # One row per key, the latest send's, as the older table had.
    rows = list(
        bind.execute(
            sa.text(
                "SELECT l.key, l.upc, l.description, l.quantity, s.sent_at"
                " FROM cart_sent_lines l JOIN cart_sends s ON s.id = l.send_id"
                " ORDER BY s.sent_at, l.id"
            )
        )
    )
    latest = {row.key: row for row in rows}
    op.drop_index(op.f("ix_cart_sent_uses_plan_date"), "cart_sent_uses")
    op.drop_index(op.f("ix_cart_sent_uses_meal_key"), "cart_sent_uses")
    op.drop_table("cart_sent_uses")
    op.drop_index(op.f("ix_cart_sent_lines_key"), "cart_sent_lines")
    op.drop_table("cart_sent_lines")
    op.drop_table("cart_sends")
    old = op.create_table(
        "cart_sent_lines",
        sa.Column("key", sa.String(length=300), nullable=False),
        sa.Column("upc", sa.String(length=32), nullable=False),
        sa.Column("description", sa.String(length=300), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("key"),
    )
    if latest:
        op.bulk_insert(
            old,
            [
                {
                    "key": row.key,
                    "upc": row.upc,
                    "description": row.description,
                    "quantity": row.quantity,
                    "sent_at": _moment(row.sent_at),
                }
                for row in latest.values()
            ],
        )
