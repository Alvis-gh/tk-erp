"""Partial receipts, SKU image references and AI preferences."""

import sqlalchemy as sa
from alembic import op

revision = "f176a4cda927"
down_revision = "d14e6a5783ad"


def upgrade() -> None:
    op.add_column(
        "variant",
        sa.Column("image_ref", sa.String(36), nullable=False, server_default=""),
    )
    op.add_column(
        "purchaseline",
        sa.Column("received", sa.Integer, nullable=False, server_default="0"),
    )
    op.execute(
        "UPDATE purchaseline SET received=quantity FROM purchase WHERE purchase.id=purchaseline.purchase_id AND purchase.received_at IS NOT NULL"
    )
    op.create_check_constraint(
        "ck_received", "purchaseline", "received >= 0 AND received <= quantity"
    )
    op.create_table(
        "aipreference",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("enabled", sa.Boolean, nullable=False),
        sa.Column("model", sa.String(160), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("aipreference")
    op.drop_constraint("ck_received", "purchaseline", type_="check")
    op.drop_column("purchaseline", "received")
    op.drop_column("variant", "image_ref")
