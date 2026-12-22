"""Product copy, ordered images and private drafts."""

import sqlalchemy as sa
from alembic import op

revision = "d14e6a5783ad"
down_revision = "ce020a97b61f"


def upgrade() -> None:
    op.add_column(
        "product",
        sa.Column("description", sa.String(12000), nullable=False, server_default=""),
    )
    op.add_column(
        "galleryimage",
        sa.Column("position", sa.Integer, nullable=False, server_default="8"),
    )
    op.create_table(
        "productdraft",
        sa.Column("id", sa.Uuid, primary_key=True),
        sa.Column(
            "owner_id",
            sa.Uuid,
            sa.ForeignKey("user.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column("title", sa.String(150), nullable=False),
        sa.Column("content", sa.JSON, nullable=False),
        sa.Column("updated_at", sa.DateTime, nullable=False),
        sa.Column("revision", sa.Uuid, nullable=False),
    )


def downgrade() -> None:
    op.drop_table("productdraft")
    op.drop_column("galleryimage", "position")
    op.drop_column("product", "description")
