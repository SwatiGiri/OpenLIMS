"""Register inventory and record its use in workflow events.

Revision ID: 0003
Revises: 0002
"""

import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "reagent_lots",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("reagent_type", sa.String(100), nullable=False),
        sa.Column("lot_number", sa.String(80), nullable=False, unique=True),
        sa.Column("expires_on", sa.Date(), nullable=False),
    )
    op.create_table(
        "instruments",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("instrument_id", sa.String(80), nullable=False, unique=True),
        sa.Column("instrument_type", sa.String(100), nullable=False),
        sa.Column("calibrated_on", sa.Date(), nullable=False),
        sa.Column("calibration_expires_on", sa.Date(), nullable=False),
        sa.CheckConstraint(
            "calibration_expires_on >= calibrated_on", name="valid_calibration_dates"
        ),
    )
    op.add_column(
        "workflow_events",
        sa.Column("reagent_lot_id", sa.Integer(), sa.ForeignKey("reagent_lots.id")),
    )
    op.add_column(
        "workflow_events",
        sa.Column("instrument_id", sa.Integer(), sa.ForeignKey("instruments.id")),
    )
    op.add_column("workflow_events", sa.Column("instrument_calibrated_on", sa.Date()))
    op.add_column(
        "workflow_events", sa.Column("instrument_calibration_expires_on", sa.Date())
    )


def downgrade() -> None:
    op.drop_column("workflow_events", "instrument_calibration_expires_on")
    op.drop_column("workflow_events", "instrument_calibrated_on")
    op.drop_column("workflow_events", "instrument_id")
    op.drop_column("workflow_events", "reagent_lot_id")
    op.drop_table("instruments")
    op.drop_table("reagent_lots")
