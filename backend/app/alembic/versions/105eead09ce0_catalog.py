"""Reusable product metadata."""

import sqlalchemy as sa
from alembic import op

revision = "105eead09ce0"
down_revision = "f176a4cda927"


def upgrade() -> None:
    for name, length in (("brand", 80), ("tags", 240), ("attributes", 2000)):
        op.add_column(
            "product",
            sa.Column(name, sa.String(length), nullable=False, server_default=""),
        )


def downgrade() -> None:
    for name in ("attributes", "tags", "brand"):
        op.drop_column("product", name)
