"""Daily reference prices and shared fetch schedule."""

import sqlalchemy as sa
from alembic import op

revision = "ce020a97b61f"
down_revision = "ba992b9132cc"


def upgrade() -> None:
    op.create_table(
        "fxday",
        sa.Column("day", sa.String(10), primary_key=True),
        sa.Column("published", sa.BigInteger, nullable=False),
        sa.Column("next_update", sa.BigInteger, nullable=False),
        sa.Column("rates", sa.JSON, nullable=False),
    )
    schedule = op.create_table(
        "fxsync",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("attempted", sa.BigInteger, nullable=False),
        sa.Column("success", sa.BigInteger, nullable=False),
        sa.Column("retry_at", sa.BigInteger, nullable=False),
        sa.Column("failed", sa.Boolean, nullable=False),
    )
    op.bulk_insert(
        schedule,
        [{"id": 1, "attempted": 0, "success": 0, "retry_at": 0, "failed": False}],
    )


def downgrade() -> None:
    op.drop_table("fxsync")
    op.drop_table("fxday")
