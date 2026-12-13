"""Weeks have suggestions

A pick can be one the app suggested (open to replacement until it is on the
plan), and each week remembers the recipes its suggestions have shown and
which were turned down.

Every existing pick was the owner's, so the new flag starts false.

Revision ID: c5e7a9b1d3f4
Revises: b4d6f8a0c2e3
Create Date: 2026-12-12
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "c5e7a9b1d3f4"
down_revision: str | None = "b4d6f8a0c2e3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "plan_picks",
        sa.Column("suggested", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.create_table(
        "suggestions_shown",
        sa.Column("week_start", sa.Date(), nullable=False),
        sa.Column("recipe_id", sa.Integer(), nullable=False),
        sa.Column("turned_down", sa.Boolean(), nullable=False),
        sa.ForeignKeyConstraint(["recipe_id"], ["recipes.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("week_start", "recipe_id"),
    )


def downgrade() -> None:
    op.drop_table("suggestions_shown")
    with op.batch_alter_table("plan_picks") as batch:
        batch.drop_column("suggested")
