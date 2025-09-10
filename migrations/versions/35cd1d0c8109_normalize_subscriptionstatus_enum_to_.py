from alembic import op

# revision identifiers, used by Alembic.
revision = "35cd1d0c8109"
down_revision = "fb950eb79336"
branch_labels = None
depends_on = None


def upgrade():
    # 1) drop default that still references the old enum
    op.execute("ALTER TABLE subscriptions ALTER COLUMN status DROP DEFAULT")

    # 2) create the new enum with UPPERCASE labels
    op.execute(
        "CREATE TYPE subscriptionstatus_new AS ENUM ('ACTIVE','CANCELED','PAST_DUE')"
    )

    # 3) change the column type, normalizing existing rows to UPPERCASE
    #    (must cast enum -> text, then UPPER, then to the new enum)
    op.execute(
        "ALTER TABLE subscriptions "
        "ALTER COLUMN status TYPE subscriptionstatus_new "
        "USING UPPER(status::text)::subscriptionstatus_new"
    )

    # 4) drop the old enum type
    op.execute("DROP TYPE subscriptionstatus")

    # 5) rename the new type to the original name so SQLAlchemy models still match
    op.execute("ALTER TYPE subscriptionstatus_new RENAME TO subscriptionstatus")

    # 6) set a new default on the column using the (now) final type name
    op.execute(
        "ALTER TABLE subscriptions ALTER COLUMN status SET DEFAULT 'ACTIVE'::subscriptionstatus"
    )


def downgrade():
    # reverse: go back to lowercase enum
    op.execute("ALTER TABLE subscriptions ALTER COLUMN status DROP DEFAULT")
    op.execute(
        "CREATE TYPE subscriptionstatus_old AS ENUM ('active','canceled','past_due')"
    )
    op.execute(
        "ALTER TABLE subscriptions "
        "ALTER COLUMN status TYPE subscriptionstatus_old "
        "USING LOWER(status::text)::subscriptionstatus_old"
    )
    op.execute("DROP TYPE subscriptionstatus")
    op.execute("ALTER TYPE subscriptionstatus_old RENAME TO subscriptionstatus")
    op.execute(
        "ALTER TABLE subscriptions ALTER COLUMN status SET DEFAULT 'active'::subscriptionstatus"
    )
