"""sales_and_permissions

Revision ID: d9cf5672be10
Revises: b974802dfc01
Create Date: 2026-12-20 21:59:22.988401

"""

import sqlalchemy as sa
import sqlmodel.sql.sqltypes
from alembic import op

# revision identifiers, used by Alembic.
revision = "d9cf5672be10"
down_revision = "b974802dfc01"
branch_labels = None
depends_on = None


def upgrade() -> None:

    op.create_table(
        "sale",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("shop_id", sa.Uuid(), nullable=False),
        sa.Column("warehouse_id", sa.Uuid(), nullable=False),
        sa.Column(
            "number", sqlmodel.sql.sqltypes.AutoString(length=80), nullable=False
        ),
        sa.Column(
            "currency", sqlmodel.sql.sqltypes.AutoString(length=3), nullable=False
        ),
        sa.Column("rate_e8", sa.BigInteger(), nullable=False),
        sa.Column("fee_cents", sa.Integer(), nullable=False),
        sa.Column("shipping_cents", sa.Integer(), nullable=False),
        sa.Column("refund_cents", sa.BigInteger(), nullable=False),
        sa.Column("mode", sqlmodel.sql.sqltypes.AutoString(length=16), nullable=False),
        sa.Column(
            "status", sqlmodel.sql.sqltypes.AutoString(length=20), nullable=False
        ),
        sa.Column(
            "carrier", sqlmodel.sql.sqltypes.AutoString(length=80), nullable=False
        ),
        sa.Column(
            "tracking", sqlmodel.sql.sqltypes.AutoString(length=100), nullable=False
        ),
        sa.Column("created_at", sqlmodel.sql.sqltypes.UTCDateTime(), nullable=False),
        sa.Column("shipped_at", sqlmodel.sql.sqltypes.UTCDateTime(), nullable=True),
        sa.Column("delivered_at", sqlmodel.sql.sqltypes.UTCDateTime(), nullable=True),
        sa.ForeignKeyConstraint(
            ["shop_id"],
            ["shop.id"],
        ),
        sa.ForeignKeyConstraint(
            ["warehouse_id"],
            ["warehouse.id"],
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("shop_id", "number", name="uq_sale_shop_number"),
    )
    op.create_index(op.f("ix_sale_created_at"), "sale", ["created_at"], unique=False)
    op.create_index(op.f("ix_sale_shop_id"), "sale", ["shop_id"], unique=False)
    op.create_index(op.f("ix_sale_status"), "sale", ["status"], unique=False)
    op.create_index(
        op.f("ix_sale_warehouse_id"), "sale", ["warehouse_id"], unique=False
    )
    op.create_table(
        "saleevent",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("sale_id", sa.Uuid(), nullable=False),
        sa.Column("actor_id", sa.Uuid(), nullable=True),
        sa.Column(
            "action", sqlmodel.sql.sqltypes.AutoString(length=20), nullable=False
        ),
        sa.Column("note", sqlmodel.sql.sqltypes.AutoString(length=300), nullable=False),
        sa.Column("created_at", sqlmodel.sql.sqltypes.UTCDateTime(), nullable=False),
        sa.ForeignKeyConstraint(["actor_id"], ["user.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["sale_id"], ["sale.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_saleevent_sale_id"), "saleevent", ["sale_id"], unique=False
    )
    op.create_table(
        "saleline",
        sa.Column("sale_id", sa.Uuid(), nullable=False),
        sa.Column("variant_id", sa.Uuid(), nullable=False),
        sa.Column("name", sqlmodel.sql.sqltypes.AutoString(length=150), nullable=False),
        sa.Column("code", sqlmodel.sql.sqltypes.AutoString(length=64), nullable=False),
        sa.Column("spec", sqlmodel.sql.sqltypes.AutoString(length=100), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("cost_cents", sa.Integer(), nullable=False),
        sa.Column("price_cents", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["sale_id"], ["sale.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(
            ["variant_id"],
            ["variant.id"],
        ),
        sa.PrimaryKeyConstraint("sale_id", "variant_id"),
    )
    op.create_index(
        op.f("ix_saleline_variant_id"), "saleline", ["variant_id"], unique=False
    )
    op.add_column(
        "user",
        sa.Column("read_only", sa.Boolean(), server_default=sa.false(), nullable=False),
    )


def downgrade() -> None:
    if op.get_bind().scalar(
        sa.text(
            'SELECT EXISTS (SELECT 1 FROM sale) OR EXISTS (SELECT 1 FROM "user" WHERE read_only)'
        )
    ):
        raise RuntimeError("已有订单或只读成员，请先备份并迁移数据")
    op.drop_table("saleevent")
    op.drop_table("saleline")
    op.drop_table("sale")
    op.drop_column("user", "read_only")
