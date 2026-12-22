"""Keep offline order exercises separate from sales."""

import sqlalchemy as sa
from alembic import op

revision = "37d27b7a0a26"
down_revision = "206bea7dfb30"


def upgrade() -> None:
    op.create_table(
        "orderlab",
        sa.Column(
            "owner_id",
            sa.Uuid(),
            sa.ForeignKey("user.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("market", sa.String(2), primary_key=True),
        sa.Column("snapshot", sa.JSON(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("orderlab")
