"""Create shop profiles separately from legacy sample data."""

import sqlalchemy as sa
from alembic import op

revision = "7b9a37f53a11"
down_revision = "fe56fa70289e"


def upgrade() -> None:
    op.create_table(
        "shop",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "owner_id",
            sa.Uuid(),
            sa.ForeignKey("user.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True)),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("market", sa.String(2), nullable=False),
        sa.Column("shop_code", sa.String(80), nullable=False),
        sa.Column("notes", sa.String(255)),
        sa.UniqueConstraint("market", "shop_code", name="uq_shop_market_code"),
    )
    op.create_index("ix_shop_owner_id", "shop", ["owner_id"])


def downgrade() -> None:
    op.drop_table("shop")
