"""Run after Alembic in the migration task only."""

import os

from psycopg import sql
from pydantic import TypeAdapter
from sqlalchemy import select
from sqlalchemy.orm import Session

from .auth import DEMO_EMAILS, Email, password_hasher
from .db import engine
from .models import LabUser, UserRole


def initialize() -> None:
    email = TypeAdapter(Email).validate_python(os.environ["ADMIN_EMAIL"]).lower()
    if email in DEMO_EMAILS:
        raise ValueError("Choose a non-demo administrator address")
    with Session(engine) as session, session.begin():
        # Only the migration task has DDL privileges. Do not log the role password.
        with session.connection().connection.driver_connection.cursor() as cursor:
            cursor.execute("SELECT 1 FROM pg_roles WHERE rolname = 'openlims_app'")
            if not cursor.fetchone():
                verifier = cursor.connection.pgconn.encrypt_password(
                    os.environ["APP_PASSWORD"].encode(),
                    b"openlims_app",
                    b"scram-sha-256",
                ).decode()
                cursor.execute(
                    sql.SQL("CREATE ROLE openlims_app LOGIN PASSWORD {}").format(
                        sql.Literal(verifier)
                    )
                )
            cursor.execute("GRANT USAGE ON SCHEMA public TO openlims_app")
            cursor.execute(
                "GRANT SELECT ON ALL TABLES IN SCHEMA public TO openlims_app"
            )
            cursor.execute(
                "GRANT INSERT ON lab_users, auth_sessions, samples, workflow_runs, workflow_events, workflows, reagent_lots, instruments, batches, batch_members TO openlims_app"
            )
            cursor.execute(
                "GRANT UPDATE ON lab_users, samples, workflows, workflow_runs, reagent_lots, instruments TO openlims_app"
            )
            cursor.execute("GRANT INSERT ON integration_events, webhook_audit, webhook_delivery_attempts TO openlims_app")
            cursor.execute("GRANT INSERT, UPDATE ON webhook_endpoints, webhook_deliveries TO openlims_app")
            cursor.execute("GRANT INSERT, DELETE ON webhook_subscriptions TO openlims_app")
            cursor.execute("GRANT DELETE ON auth_sessions TO openlims_app")
            cursor.execute("REVOKE ALL ON alembic_version FROM openlims_app")
            cursor.execute(
                "GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO openlims_app"
            )
        if (
            session.scalar(
                select(LabUser.id).where(LabUser.role == UserRole.ADMIN).limit(1)
            )
            is None
        ):
            session.add(
                LabUser(
                    name=os.getenv("DEPLOY_ENV", "staging").capitalize() + " administrator",
                    email=email,
                    role=UserRole.ADMIN,
                    password_hash=password_hasher.hash(os.environ["ADMIN_PASSWORD"]),
                )
            )


if __name__ == "__main__":
    initialize()
