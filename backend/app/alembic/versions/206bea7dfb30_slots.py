"""Per-warehouse default pick location."""

import sqlalchemy as sa
from alembic import op

revision = "206bea7dfb30"
down_revision = "105eead09ce0"


def upgrade() -> None:
    for key in ("zone", "rack", "bin_code"):
        op.add_column(
            "safetylevel",
            sa.Column(key, sa.String(32), nullable=False, server_default=""),
        )


def downgrade() -> None:
    for key in ("bin_code", "rack", "zone"):
        op.drop_column("safetylevel", key)
