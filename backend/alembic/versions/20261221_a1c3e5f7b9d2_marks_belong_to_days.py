"""Marks belong to days

"Have it" marks were keyed by ingredient and lasted until "Start a new
trip", which nobody pressed, so some were months old. They now carry the days
of the list they were made on (ADR 15).

Old marks have no days, so the migration guesses them from the last send,
which is the one dated thing there is. The newest send shopped for a week, W:
the week containing it, or the next one when it was on a Friday, Saturday or
Sunday, which is when next week is shopped for. Every send whose own day
shops for the same W belongs to that shop (a Sunday send and a Tuesday
top-up), and the earliest of them, E, starts it. A mark made before E belongs
to an earlier shop and is dropped. A mark made on or after E was made for W,
and gets W's Monday to Sunday. With no send on
record nothing says which week any mark was for, so all are dropped; a mark is
cheap to say again.

`cart_sent_lines` is read and left alone.

Revision ID: a1c3e5f7b9d2
Revises: e7a9c1d3f5b6
Create Date: 2026-12-21
"""

from collections.abc import Sequence
from datetime import date, datetime, timedelta

import sqlalchemy as sa
from alembic import op

revision: str = "a1c3e5f7b9d2"
down_revision: str | None = "e7a9c1d3f5b6"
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
    marks = op.create_table(
        "grocery_marks",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("key", sa.String(length=300), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("start", sa.Date(), nullable=False),
        sa.Column("end", sa.Date(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_grocery_marks_key"), "grocery_marks", ["key"])

    bind = op.get_bind()
    sent_days = [
        _moment(row[0]).date()
        for row in bind.execute(sa.text("SELECT sent_at FROM cart_sent_lines"))
    ]
    if sent_days:
        start, end = _shopped_week(max(sent_days))
        sent = min(day for day in sent_days if _shopped_week(day) == (start, end))
        kept = []
        for key, status, updated_at in bind.execute(
            sa.text("SELECT key, status, updated_at FROM grocery_checks")
        ):
            updated = _moment(updated_at)
            if updated.date() >= sent:
                kept.append(
                    {
                        "key": key,
                        "status": status,
                        "start": start,
                        "end": end,
                        "updated_at": updated,
                    }
                )
        if kept:
            op.bulk_insert(marks, kept)

    op.drop_table("grocery_checks")


def downgrade() -> None:
    op.create_table(
        "grocery_checks",
        sa.Column("key", sa.String(length=300), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("key"),
    )
    # One row per key, as the older table had. Their days are not kept, since
    # the older table has nowhere to put them.
    op.execute(
        "INSERT INTO grocery_checks (key, status, updated_at) "
        "SELECT key, MAX(status), MAX(updated_at) FROM grocery_marks GROUP BY key"
    )
    op.drop_index(op.f("ix_grocery_marks_key"), "grocery_marks")
    op.drop_table("grocery_marks")
