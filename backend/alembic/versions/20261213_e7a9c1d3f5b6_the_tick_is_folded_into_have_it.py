"""The tick is folded into "have it"

A grocery line carried two marks, "bought" (the tick) and "have". In use they
did the same job - take the line off what is still to get - and the owner
kept reaching for "have it". The tick goes, and lines ticked this trip become
"have it": both leave the line out of the cart, which is the part that
matters before a trip, and neither is still to buy. See ADR 14.

Revision ID: e7a9c1d3f5b6
Revises: d6f8b0c2e4a5
Create Date: 2026-12-13
"""

from collections.abc import Sequence

from alembic import op

revision: str = "e7a9c1d3f5b6"
down_revision: str | None = "d6f8b0c2e4a5"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("UPDATE grocery_checks SET status = 'have' WHERE status = 'bought'")


def downgrade() -> None:
    # Nothing to undo: "have" is a mark the older schema already knows, and
    # which lines were once ticked is not recorded anywhere.
    pass
