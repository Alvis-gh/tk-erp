"""product_catalog

Revision ID: 84c12376bc10
Revises: 7b9a37f53a11
Create Date: 2026-12-20 11:51:58.689392

"""

import sqlalchemy as sa
import sqlmodel.sql.sqltypes
from alembic import op

# revision identifiers, used by Alembic.
revision = "84c12376bc10"
down_revision = "7b9a37f53a11"
branch_labels = None
depends_on = None


def upgrade() -> None:

    op.create_table(
        "product",
        sa.Column("name", sqlmodel.sql.sqltypes.AutoString(length=150), nullable=False),
        sa.Column(
            "category", sqlmodel.sql.sqltypes.AutoString(length=80), nullable=False
        ),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("owner_id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sqlmodel.sql.sqltypes.UTCDateTime(), nullable=False),
        sa.ForeignKeyConstraint(
            ["owner_id"],
            ["user.id"],
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_product_owner_id"), "product", ["owner_id"], unique=False)
    op.create_table(
        "variant",
        sa.Column("code", sqlmodel.sql.sqltypes.AutoString(length=64), nullable=False),
        sa.Column("spec", sqlmodel.sql.sqltypes.AutoString(length=100), nullable=False),
        sa.Column("cost_cents", sa.Integer(), nullable=False),
        sa.Column("weight_g", sa.Integer(), nullable=False),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("owner_id", sa.Uuid(), nullable=False),
        sa.Column("product_id", sa.Uuid(), nullable=False),
        sa.ForeignKeyConstraint(
            ["owner_id"],
            ["user.id"],
        ),
        sa.ForeignKeyConstraint(["product_id"], ["product.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("owner_id", "code", name="uq_variant_owner_code"),
    )
    op.create_index(
        op.f("ix_variant_product_id"), "variant", ["product_id"], unique=False
    )


def downgrade() -> None:
    op.drop_table("variant")
    op.drop_table("product")
