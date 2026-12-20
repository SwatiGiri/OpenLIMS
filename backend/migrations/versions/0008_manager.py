"""Allow a read-only manager in the existing single-laboratory deployment."""

from alembic import op

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_constraint("valid_user_role", "lab_users", type_="check")
    op.create_check_constraint(
        "valid_user_role", "lab_users", "role IN ('lab_user', 'admin', 'manager')"
    )


def downgrade() -> None:
    # Fail transactionally if managers still exist. Never grant them write access.
    op.drop_constraint("valid_user_role", "lab_users", type_="check")
    op.create_check_constraint(
        "valid_user_role", "lab_users", "role IN ('lab_user', 'admin')"
    )
