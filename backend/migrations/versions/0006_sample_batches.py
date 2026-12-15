"""Track sample groups at a workflow step."""

import sqlalchemy as sa
from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "batches",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("name", sa.String(100), nullable=False, unique=True),
        sa.Column("workflow_id", sa.Integer, sa.ForeignKey("workflows.id"), nullable=False),
        sa.Column("step", sa.String(50), nullable=False),
        sa.Column("created_by_id", sa.Integer, sa.ForeignKey("lab_users.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_table(
        "batch_members",
        sa.Column("batch_id", sa.Integer, sa.ForeignKey("batches.id"), primary_key=True),
        sa.Column("sample_id", sa.Integer, sa.ForeignKey("samples.id"), primary_key=True),
    )


def downgrade() -> None:
    op.drop_table("batch_members")
    op.drop_table("batches")
