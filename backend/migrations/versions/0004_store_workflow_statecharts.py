"""Store workflow transitions in python-statemachine's declarative format.

Revision ID: 0004
Revises: 0003
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("workflows", sa.Column("statechart", JSONB()))
    op.execute("""
        UPDATE workflows AS workflow
        SET statechart = jsonb_build_object('states', (
                SELECT COALESCE(jsonb_object_agg(step.id, jsonb_build_object(
                    'initial', step.id = workflow.initial_step,
                    'final', step.details ->> 'status' IN ('completed', 'failed'),
                    'transitions', (
                        SELECT COALESCE(jsonb_agg(
                            jsonb_build_object('event', destination.id, 'target', destination.id)
                            ORDER BY destination.position
                        ), '[]'::jsonb)
                        FROM jsonb_array_elements_text(step.details -> 'next')
                            WITH ORDINALITY AS destination(id, position)
                    )
                )), '{}'::jsonb)
                FROM jsonb_each(workflow.steps) AS step(id, details)
            )),
            steps = (
                SELECT COALESCE(jsonb_object_agg(step.id, step.details - 'next'), '{}'::jsonb)
                FROM jsonb_each(workflow.steps) AS step(id, details)
            )
    """)
    op.alter_column("workflows", "statechart", nullable=False)


def downgrade() -> None:
    op.execute("""
        UPDATE workflows AS workflow
        SET steps = (
            SELECT COALESCE(jsonb_object_agg(step.id, step.details || jsonb_build_object(
                'next', (
                    SELECT COALESCE(jsonb_agg(move.definition -> 'target' ORDER BY move.position), '[]'::jsonb)
                    FROM jsonb_array_elements(workflow.statechart -> 'states' -> step.id -> 'transitions')
                        WITH ORDINALITY AS move(definition, position)
                )
            )), '{}'::jsonb)
            FROM jsonb_each(workflow.steps) AS step(id, details)
        )
    """)
    op.drop_column("workflows", "statechart")
