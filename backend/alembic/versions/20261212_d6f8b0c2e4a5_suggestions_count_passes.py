"""Suggestions count passes

Each week remembers how many presses of "Suggest dinners" replaced each
recipe it showed, so pressing again moves on through the box instead of
trading back and forth between two weeks.

Existing rows were shown at most once before this, and nothing says whether
they were replaced, so they start at zero.

Revision ID: d6f8b0c2e4a5
Revises: c5e7a9b1d3f4
Create Date: 2026-12-12
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "d6f8b0c2e4a5"
down_revision: str | None = "c5e7a9b1d3f4"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "suggestions_shown",
        sa.Column("passed_over", sa.Integer(), nullable=False, server_default="0"),
    )


def downgrade() -> None:
    with op.batch_alter_table("suggestions_shown") as batch:
        batch.drop_column("passed_over")
