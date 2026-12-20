"""Warehouse ledger and one-time backfill of completed purchase receipts."""

import sqlalchemy as sa
from alembic import op

revision = "b974802dfc01"
down_revision = "96a0072ad420"
default_id = "00000000-0000-4000-8000-000000000001"


def upgrade() -> None:
    op.create_table(
        "warehouse",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("name", sa.String(80), nullable=False, unique=True),
    )
    op.execute(f"INSERT INTO warehouse (id,name) VALUES ('{default_id}', '默认仓')")
    op.add_column(
        "purchase",
        sa.Column(
            "warehouse_id",
            sa.Uuid(),
            sa.ForeignKey("warehouse.id", name="fk_purchase_warehouse"),
        ),
    )
    op.create_table(
        "safetylevel",
        sa.Column(
            "warehouse_id", sa.Uuid(), sa.ForeignKey("warehouse.id"), primary_key=True
        ),
        sa.Column(
            "variant_id",
            sa.Uuid(),
            sa.ForeignKey("variant.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("minimum", sa.Integer(), nullable=False),
    )
    op.create_table(
        "stockentry",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "warehouse_id", sa.Uuid(), sa.ForeignKey("warehouse.id"), nullable=False
        ),
        sa.Column("variant_id", sa.Uuid(), sa.ForeignKey("variant.id"), nullable=False),
        sa.Column("actor_id", sa.Uuid(), sa.ForeignKey("user.id", ondelete="SET NULL")),
        sa.Column("reference", sa.Uuid(), nullable=False),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("delta", sa.Integer(), nullable=False),
        sa.Column("notes", sa.String(300), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint(
            "reference", "variant_id", "warehouse_id", name="uq_stock_event"
        ),
    )
    for field in ("warehouse_id", "variant_id"):
        op.create_index(f"ix_stockentry_{field}", "stockentry", [field])
    op.execute(
        f"UPDATE purchase SET warehouse_id='{default_id}' WHERE received_at IS NOT NULL"
    )
    op.execute("""INSERT INTO stockentry (id,warehouse_id,variant_id,reference,kind,delta,notes,created_at)
        SELECT gen_random_uuid(),p.warehouse_id,l.variant_id,p.id,'purchase',l.quantity,p.supplier_name,p.received_at
        FROM purchase p JOIN purchaseline l ON l.purchase_id=p.id WHERE p.received_at IS NOT NULL""")


def downgrade() -> None:
    if op.get_bind().scalar(
        sa.text(
            "SELECT EXISTS (SELECT 1 FROM stockentry WHERE kind != 'purchase') OR EXISTS (SELECT 1 FROM safetylevel) OR EXISTS (SELECT 1 FROM warehouse WHERE id != :default_id)"
        ),
        {"default_id": default_id},
    ):
        raise RuntimeError("存在多仓或库存操作，不能直接降级")
    op.drop_table("stockentry")
    op.drop_table("safetylevel")
    op.drop_column("purchase", "warehouse_id")
    op.drop_table("warehouse")
