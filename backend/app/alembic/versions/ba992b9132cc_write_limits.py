"""Write restrictions for operators."""

import sqlalchemy as sa
from alembic import op

revision = "ba992b9132cc"
down_revision = "a99bd35dc013"


def upgrade() -> None:
    op.add_column(
        "user",
        sa.Column("locked_modules", sa.JSON, nullable=False, server_default="[]"),
    )


def downgrade() -> None:
    if (
        op.get_bind()
        .execute(
            sa.text(
                'SELECT EXISTS (SELECT FROM "user" WHERE json_array_length(locked_modules)>0)'
            )
        )
        .scalar()
    ):
        raise RuntimeError("请先取消模块权限限制")
    op.drop_column("user", "locked_modules")
