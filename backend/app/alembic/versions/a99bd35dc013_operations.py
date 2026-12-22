"""Operations workspace, gallery and reconciliation."""

import sqlalchemy as sa
from alembic import op

revision = "a99bd35dc013"
down_revision = "d9cf5672be10"


def upgrade() -> None:
    op.add_column(
        "sale", sa.Column("expenses", sa.JSON, nullable=False, server_default="{}")
    )
    op.add_column("sale", sa.Column("payout", sa.BigInteger))
    op.create_table(
        "deskentry",
        sa.Column("id", sa.Uuid, primary_key=True),
        sa.Column(
            "owner_id",
            sa.Uuid,
            sa.ForeignKey("user.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column("kind", sa.String(24), nullable=False, index=True),
        sa.Column("title", sa.String(160), nullable=False),
        sa.Column("details", sa.JSON, nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, index=True),
    )
    op.create_table(
        "galleryimage",
        sa.Column("id", sa.Uuid, primary_key=True),
        sa.Column(
            "product_id",
            sa.Uuid,
            sa.ForeignKey("product.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column("data", sa.Text, nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "activity",
        sa.Column("id", sa.Uuid, primary_key=True),
        sa.Column("actor", sa.Uuid, index=True, nullable=False),
        sa.Column("method", sa.String, nullable=False),
        sa.Column("route", sa.String, nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, index=True),
    )


def downgrade() -> None:
    if (
        op.get_bind()
        .execute(
            sa.text(
                "SELECT EXISTS (SELECT FROM deskentry UNION ALL SELECT FROM galleryimage UNION ALL SELECT FROM activity UNION ALL SELECT FROM sale WHERE payout IS NOT NULL OR expenses::text <> '{}')"
            )
        )
        .scalar()
    ):
        raise RuntimeError("已有运营或对账数据，请使用升级前的备份恢复")
    for name in ("activity", "galleryimage", "deskentry"):
        op.drop_table(name)
    op.drop_column("sale", "expenses")
    op.drop_column("sale", "payout")
