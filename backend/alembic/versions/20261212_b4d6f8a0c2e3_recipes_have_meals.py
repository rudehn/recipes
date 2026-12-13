"""Recipes have meals

A recipe says which of the Planner's slots it is for (breakfast, lunch,
dinner, snack), apart from its search tags. The week's dinner suggestions
draw only on recipes marked for dinner.

Filled from the tags that already say it: breakfast, lunch, snack, and both
dinner and main course for dinner. Tags are left as they are.

Revision ID: b4d6f8a0c2e3
Revises: a8c3e5f7b9d1
Create Date: 2026-12-12
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "b4d6f8a0c2e3"
down_revision: str | None = "a8c3e5f7b9d1"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# The tags that already say a recipe's meal, frozen here: the importer's own
# reading of a category may grow, and this migration must not move with it.
FROM_TAGS = {
    "breakfast": ("breakfast",),
    "lunch": ("lunch",),
    "dinner": ("dinner", "main course"),
    "snack": ("snack",),
}


def upgrade() -> None:
    op.create_table(
        "recipe_meals",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("recipe_id", sa.Integer(), nullable=False),
        sa.Column("meal", sa.String(length=20), nullable=False),
        sa.ForeignKeyConstraint(["recipe_id"], ["recipes.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("recipe_id", "meal"),
    )
    op.create_index("ix_recipe_meals_recipe_id", "recipe_meals", ["recipe_id"])
    tags = sa.table("recipe_tags", sa.column("recipe_id"), sa.column("name"))
    meals = sa.table("recipe_meals", sa.column("recipe_id"), sa.column("meal"))
    for meal, names in FROM_TAGS.items():
        tagged = (
            sa.select(tags.c.recipe_id, sa.literal(meal))
            .where(tags.c.name.in_(names))
            .distinct()
        )
        op.execute(meals.insert().from_select(["recipe_id", "meal"], tagged))


def downgrade() -> None:
    op.drop_index("ix_recipe_meals_recipe_id", table_name="recipe_meals")
    op.drop_table("recipe_meals")
