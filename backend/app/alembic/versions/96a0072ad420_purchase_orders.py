"""purchase_orders

Revision ID: 96a0072ad420
Revises: 84c12376bc10
Create Date: 2026-12-20 21:33:49.885262

"""

import sqlalchemy as sa
import sqlmodel.sql.sqltypes
from alembic import op

# revision identifiers, used by Alembic.
revision = "96a0072ad420"
down_revision = "84c12376bc10"
branch_labels = None
depends_on = None


def upgrade() -> None:

    op.create_table(
        "supplier",
        sa.Column("name", sqlmodel.sql.sqltypes.AutoString(length=120), nullable=False),
        sa.Column(
            "contact", sqlmodel.sql.sqltypes.AutoString(length=100), nullable=False
        ),
        sa.Column("phone", sqlmodel.sql.sqltypes.AutoString(length=50), nullable=False),
        sa.Column(
            "notes", sqlmodel.sql.sqltypes.AutoString(length=300), nullable=False
        ),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("owner_id", sa.Uuid(), nullable=False),
        sa.ForeignKeyConstraint(
            ["owner_id"],
            ["user.id"],
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("owner_id", "name", name="uq_supplier_owner_name"),
    )
    op.create_index(
        op.f("ix_supplier_owner_id"), "supplier", ["owner_id"], unique=False
    )
    op.create_table(
        "purchase",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("supplier_id", sa.Uuid(), nullable=False),
        sa.Column(
            "supplier_name",
            sqlmodel.sql.sqltypes.AutoString(length=120),
            nullable=False,
        ),
        sa.Column(
            "notes", sqlmodel.sql.sqltypes.AutoString(length=300), nullable=False
        ),
        sa.Column("created_at", sqlmodel.sql.sqltypes.UTCDateTime(), nullable=False),
        sa.Column("received_at", sqlmodel.sql.sqltypes.UTCDateTime(), nullable=True),
        sa.Column("cancelled_at", sqlmodel.sql.sqltypes.UTCDateTime(), nullable=True),
        sa.ForeignKeyConstraint(
            ["supplier_id"],
            ["supplier.id"],
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_purchase_supplier_id"), "purchase", ["supplier_id"], unique=False
    )
    op.create_table(
        "purchaseline",
        sa.Column("purchase_id", sa.Uuid(), nullable=False),
        sa.Column("code", sqlmodel.sql.sqltypes.AutoString(length=64), nullable=False),
        sa.Column("variant_id", sa.Uuid(), nullable=True),
        sa.Column(
            "product_name", sqlmodel.sql.sqltypes.AutoString(length=150), nullable=False
        ),
        sa.Column("spec", sqlmodel.sql.sqltypes.AutoString(length=100), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("price_cents", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["purchase_id"], ["purchase.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(
            ["variant_id"],
            ["variant.id"],
        ),
        sa.PrimaryKeyConstraint("purchase_id", "code"),
    )
    op.create_index(
        op.f("ix_purchaseline_variant_id"), "purchaseline", ["variant_id"], unique=False
    )


def downgrade() -> None:
    op.drop_table("purchaseline")
    op.drop_table("purchase")
    op.drop_table("supplier")
