"""Outbound events, durable per-recipient queue and audit trail."""

from alembic import op

revision = "0009"
down_revision = "0008"


def upgrade():
    schema = """
    CREATE TABLE webhook_endpoints (
        id uuid PRIMARY KEY, name text NOT NULL UNIQUE, url text NOT NULL UNIQUE,
        active boolean NOT NULL DEFAULT true,
        salt uuid NOT NULL, previous_salt uuid, overlap_until timestamptz,
        max_attempts int NOT NULL CHECK (max_attempts BETWEEN 1 AND 8),
        created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE webhook_subscriptions (
        endpoint_id uuid REFERENCES webhook_endpoints, event_type text,
        workflow_code text, sample_type text,
        PRIMARY KEY(endpoint_id,event_type)
    );
    CREATE TABLE integration_events (
        id uuid PRIMARY KEY, event_type text NOT NULL, subject text NOT NULL,
        occurred_at timestamptz NOT NULL, payload jsonb NOT NULL
    );
    CREATE TABLE webhook_deliveries (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        event_id uuid NOT NULL REFERENCES integration_events,
        endpoint_id uuid NOT NULL REFERENCES webhook_endpoints,
        status text NOT NULL DEFAULT 'pending'
          CHECK(status IN ('pending','processing','retrying','delivered','dead_letter')),
        attempts int NOT NULL DEFAULT 0, next_at timestamptz DEFAULT now(),
        lease uuid, response_code int, error text, delivered_at timestamptz,
        UNIQUE(event_id,endpoint_id)
    );
    CREATE INDEX webhook_endpoint_history ON webhook_deliveries(endpoint_id,id DESC);
    CREATE INDEX webhook_success ON webhook_deliveries(endpoint_id,delivered_at DESC);
    CREATE INDEX webhook_failures ON webhook_deliveries(endpoint_id) WHERE status IN ('retrying','dead_letter');
    CREATE INDEX webhook_due ON webhook_deliveries(next_at,id) WHERE next_at IS NOT NULL;
    CREATE INDEX webhook_status ON webhook_deliveries(status,id DESC);
    CREATE TABLE webhook_delivery_attempts (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        delivery_id bigint NOT NULL REFERENCES webhook_deliveries,
        attempted_at timestamptz NOT NULL DEFAULT now(), response_code int, error text
    );
    CREATE INDEX webhook_history ON webhook_delivery_attempts(delivery_id,id);
    CREATE TABLE webhook_audit (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        actor_id int NOT NULL REFERENCES lab_users, endpoint_id uuid NOT NULL REFERENCES webhook_endpoints,
        action text NOT NULL, details jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
    )
    """
    for statement in schema.split(";"):
        op.execute(statement.strip())


def downgrade():
    op.execute(
        "DROP TABLE webhook_audit, webhook_delivery_attempts, webhook_deliveries, integration_events, webhook_subscriptions, webhook_endpoints"
    )
