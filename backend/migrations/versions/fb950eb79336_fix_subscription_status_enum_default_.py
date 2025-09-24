"""fix subscription.status enum default active

Revision ID: fb950eb79336
Revises: cefffc728471
Create Date: 2025-08-28 00:27:33.150647

"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


# revision identifiers, used by Alembic.
revision: str = "fb950eb79336"
down_revision: Union[str, Sequence[str], None] = "cefffc728471"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema: ensure enum exists, coerce values, change column to enum, default to 'active'."""
    # 0) Ensure the enum type exists and add any missing values
    #    Postgres requires a COMMIT after adding new enum values before they can be used.
    op.execute(
        """
        DO $$
        BEGIN
            IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'subscriptionstatus') THEN
                CREATE TYPE subscriptionstatus AS ENUM ('active', 'canceled', 'past_due', 'inactive');
            ELSE
                -- add any missing labels safely
                IF NOT EXISTS (
                    SELECT 1 FROM pg_type t JOIN pg_enum e ON t.oid = e.enumtypid
                    WHERE t.typname = 'subscriptionstatus' AND e.enumlabel = 'active'
                ) THEN
                    ALTER TYPE subscriptionstatus ADD VALUE 'active';
                END IF;

                IF NOT EXISTS (
                    SELECT 1 FROM pg_type t JOIN pg_enum e ON t.oid = e.enumtypid
                    WHERE t.typname = 'subscriptionstatus' AND e.enumlabel = 'canceled'
                ) THEN
                    ALTER TYPE subscriptionstatus ADD VALUE 'canceled';
                END IF;

                IF NOT EXISTS (
                    SELECT 1 FROM pg_type t JOIN pg_enum e ON t.oid = e.enumtypid
                    WHERE t.typname = 'subscriptionstatus' AND e.enumlabel = 'past_due'
                ) THEN
                    ALTER TYPE subscriptionstatus ADD VALUE 'past_due';
                END IF;

                IF NOT EXISTS (
                    SELECT 1 FROM pg_type t JOIN pg_enum e ON t.oid = e.enumtypid
                    WHERE t.typname = 'subscriptionstatus' AND e.enumlabel = 'inactive'
                ) THEN
                    ALTER TYPE subscriptionstatus ADD VALUE 'inactive';
                END IF;
            END IF;
        END$$;
        """
    )

    # 0b) Transaction barrier so new enum labels are visible in subsequent statements
    op.get_bind().execute(sa.text("COMMIT"))

    # 1) Normalize any NULL/invalid values to 'active' so the USING cast won't fail
    op.execute(
        sa.text(
            """
            UPDATE subscriptions
            SET status = 'active'
            WHERE status IS NULL OR status NOT IN ('active','canceled','past_due','inactive');
            """
        )
    )

    # 2) Drop any existing default during the type change
    op.alter_column(
        "subscriptions", "status", server_default=None, existing_type=sa.TEXT()
    )

    # 3) Convert column to the enum type
    op.execute(
        """
        ALTER TABLE subscriptions
        ALTER COLUMN status TYPE subscriptionstatus
        USING status::subscriptionstatus;
        """
    )

    # 4) Set new default to 'active' and enforce NOT NULL
    op.execute(
        "ALTER TABLE subscriptions ALTER COLUMN status SET DEFAULT 'active'::subscriptionstatus;"
    )
    op.alter_column("subscriptions", "status", nullable=False)


def downgrade() -> None:
    """Downgrade schema: remove default (keep enum type intact to avoid data loss)."""
    op.alter_column("subscriptions", "status", server_default=None)
