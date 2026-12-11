"""Add account roles and sessions.

Revision ID: 0002
Revises: 0001
"""

import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "lab_users",
        sa.Column("role", sa.String(16), nullable=False, server_default="lab_user"),
    )
    op.add_column(
        "lab_users", sa.Column("password_hash", sa.String(255), nullable=True)
    )
    op.create_check_constraint(
        "valid_user_role", "lab_users", "role IN ('lab_user', 'admin')"
    )
    op.create_table(
        "auth_sessions",
        sa.Column("token_digest", sa.String(64), primary_key=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("lab_users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_auth_sessions_user_id", "auth_sessions", ["user_id"])
    op.create_index("ix_auth_sessions_expires_at", "auth_sessions", ["expires_at"])


def downgrade() -> None:
    op.drop_table("auth_sessions")
    op.drop_constraint("valid_user_role", "lab_users", type_="check")
    op.drop_column("lab_users", "password_hash")
    op.drop_column("lab_users", "role")
