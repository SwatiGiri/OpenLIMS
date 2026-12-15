"""Index literal substring searches across workspace records."""

from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")
    # Views keep the indexed expressions and the search predicates identical.
    for table, columns, expression in (
        (
            "samples",
            "accession, sample_type, container_type",
            "accession || ' ' || sample_type || ' ' || container_type",
        ),
        (
            "reagent_lots",
            "name, reagent_type, lot_number",
            "name || ' ' || reagent_type || ' lot ' || lot_number",
        ),
        (
            "instruments",
            "instrument_id, instrument_type",
            "instrument_id || ' ' || instrument_type",
        ),
        ("lab_users", "name, email", "name || ' ' || email"),
        ("batches", "name, workflow_id", "name"),
        (
            "workflows",
            "name, code, version, active, description, steps",
            """name || ' ' || code || ' v' || version::text || ' ' ||
            description || CASE WHEN active THEN '' ELSE ' inactive' END || ' ' ||
            jsonb_path_query_array(steps, '$.*.label')::text""",
        ),
    ):
        op.execute(
            f"CREATE INDEX ix_{table}_search ON {table} USING gin (({expression}) gin_trgm_ops)"
        )
        op.execute(
            f"CREATE VIEW search_{table} AS SELECT id, {columns}, ({expression})::text AS document FROM {table}"
        )
    op.create_index(
        "ix_runs_search_step", "workflow_runs", ["workflow_id", "current_step"]
    )


def downgrade() -> None:
    op.drop_index("ix_runs_search_step", table_name="workflow_runs")
    for table in (
        "samples",
        "reagent_lots",
        "instruments",
        "lab_users",
        "batches",
        "workflows",
    ):
        op.execute(f"DROP VIEW search_{table}")
        op.drop_index(f"ix_{table}_search", table_name=table)
    # Other applications may also use pg_trgm.
