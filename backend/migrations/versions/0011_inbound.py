"""Instrument connections, worklists, inbox, runs and reconciliation."""

from alembic import op
from app.integrations.inbound.schema_v1 import tables

revision = "0011"
down_revision = "0010"


def upgrade():
    for table in tables:
        table.create(op.get_bind(), checkfirst=False)


def downgrade():
    for table in reversed(tables):
        table.drop(op.get_bind(), checkfirst=False)
