"""Verify webhook destinations and version configuration changes."""

from alembic import op

revision = "0010"
down_revision = "0009"


def upgrade():
    op.execute("ALTER TABLE webhook_endpoints ALTER COLUMN active SET DEFAULT false")
    op.execute(
        "ALTER TABLE webhook_endpoints ADD COLUMN revision bigint NOT NULL DEFAULT 1"
    )
    op.execute("CREATE SEQUENCE workflow_notification_revision")
    op.execute(
        "CREATE INDEX webhook_processing ON webhook_deliveries(endpoint_id,next_at) WHERE status='processing'"
    )


def downgrade():
    op.execute("DROP INDEX webhook_processing")
    op.execute("DROP SEQUENCE workflow_notification_revision")
    op.execute("ALTER TABLE webhook_endpoints DROP COLUMN revision")
    op.execute("ALTER TABLE webhook_endpoints ALTER COLUMN active SET DEFAULT true")
