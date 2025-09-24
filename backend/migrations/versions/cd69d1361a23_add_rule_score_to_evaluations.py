"""Add rule_score to evaluations

Revision ID: cd69d1361a23
Revises:
Create Date: 2025-08-27 11:57:41.315744

"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "cd69d1361a23"
down_revision: Union[str, Sequence[str], None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema: add rule_score safely and ensure defaults on scores."""
    # Add rule_score if it's missing (PostgreSQL-safe IF NOT EXISTS)
    op.execute(
        "ALTER TABLE evaluations ADD COLUMN IF NOT EXISTS rule_score double precision DEFAULT 0 NOT NULL"
    )

    # Ensure DB-level defaults for other scores (idempotent on PG)
    op.alter_column(
        "evaluations",
        "llm_score",
        existing_type=sa.Float(),
        server_default="0",
        existing_nullable=False,
    )
    op.alter_column(
        "evaluations",
        "final_score",
        existing_type=sa.Float(),
        server_default="0",
        existing_nullable=False,
    )


def downgrade() -> None:
    """Downgrade schema: remove rule_score and clear defaults."""
    # Drop rule_score only if it exists to keep downgrade safe
    op.execute("ALTER TABLE evaluations DROP COLUMN IF EXISTS rule_score")

    # Optionally remove defaults to revert to prior state
    op.alter_column(
        "evaluations",
        "llm_score",
        existing_type=sa.Float(),
        server_default=None,
        existing_nullable=False,
    )
    op.alter_column(
        "evaluations",
        "final_score",
        existing_type=sa.Float(),
        server_default=None,
        existing_nullable=False,
    )
