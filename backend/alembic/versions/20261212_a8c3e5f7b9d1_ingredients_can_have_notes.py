"""Ingredients can have notes

The owner can keep one note on an ingredient, shown on every recipe line,
grocery line and Ingredients row that is that ingredient.

Nothing existing changes: the new table starts empty.

Revision ID: a8c3e5f7b9d1
Revises: f7a2c5d9b4e8
Create Date: 2026-12-12
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "a8c3e5f7b9d1"
down_revision: str | None = "f7a2c5d9b4e8"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "ingredient_notes",
        sa.Column("key", sa.String(length=300), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("key"),
    )


def downgrade() -> None:
    op.drop_table("ingredient_notes")
