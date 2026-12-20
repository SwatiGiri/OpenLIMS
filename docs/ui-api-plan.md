# API plan for the OpenLIMS worklists

These are proposed contracts. Ship additive reads first, switch consumers behind a feature flag, then retire unbounded reads after checking usage. Existing writes keep their semantics.

## 1. Start with the sample queue

[App.tsx](../frontend/src/App.tsx) fetches complete sample, workflow and batch lists. It uses them for navigation, selection, counts and membership. Changing [list_samples](../backend/app/main.py) to return one page would silently break those consumers. Leave it available while introducing a separate FastAPI router.

```http
GET /api/worklists/samples?status=in-progress&sample_type=blood&sample_type=plasma&sort=expires_on&sort=-received_at&limit=50&offset=0
```

Return `{items: SampleView[], total: number, limit: number, offset: number}`. Keep the current [SampleView](../backend/app/schemas.py) fields. Count distinct matching samples before paging, including on an empty page. Fetch detail directly by numeric ID for search hits and deep links, independent of the loaded page.

| Parameter | Proposed behavior |
| --- | --- |
| `q` | Up to 254 characters and 20 terms. Match all literal terms across accession, type, container, status and step label using [search.py](../backend/app/search.py) escaping and candidate logic. Keep global search separate. |
| `status`, `sample_type`, `container_type` | Repeat enum values to match any within a field. Combine fields with AND. Omit an empty filter. |
| `workflow_id`, `current_step`, `batch_id` | Single values. A step requires a workflow version ID. Use membership EXISTS so a sample in several batches appears once. |
| `received_from`, `received_before` | Timezone-aware instants, inclusive start and exclusive end. |
| `expires_from`, `expires_to`, `has_expiry` | Inclusive calendar dates. A range excludes missing dates. Reject ranges combined with false. |
| `sort` | Up to three distinct fields from accession, received_at, expires_on, sample_type and status. Prefix descending keys with a minus. Nulls last, default newest received first. Always append descending numeric ID. |
| `limit`, `offset` | Default 50 and 0. Allow 1–100 rows and nonnegative offsets. Reset offset on filter or sort changes. |

Validate with Pydantic, reject unknown keys, invalid ranges and unsupported operators with 422. Map field names to fixed SQLAlchemy expressions and bind values. Left join runs and workflows, derive status and label from the assigned version's JSON step metadata, and treat missing runs as unassigned. Project list fields only. Use one database snapshot for page and total. Offset pages may shift during edits, so refresh after writes and retain selection by ID.

## 2. Move counts and grouping before removing the full fetch

- Add `GET /api/worklists/samples/groups?by=step` with the same filters. Support one of status, sample_type, container_type, workflow_id or step. Return `{total, groups: [{key, label, count, filters}]}` over all matches. Use version ID plus step ID for step keys. Include an unassigned bucket when applicable. Expand a group by intersecting its filters with the current query and paging rows independently. Keep batch as a filter because memberships overlap.
- For filter option counts, call the same grouping endpoint with just the target field's restriction removed. Load on opening the menu. Keep zero-count selected values removable.
- Add `GET /api/dashboard/activity` with in-progress, unassigned and distinct running batch totals, plus workflow versions and steps with counts and up to five recent sample links per step. Match [activity.ts](../frontend/src/activity.ts) on occupied historical versions, empty active latest versions, terminal steps, and batches spanning steps. Count a running batch once overall and once per occupied in-progress step. Use current member positions, never the batch's creation step.
- Add paged batch summaries with member counts, a per-batch step breakdown and sample membership links on detail. Replace full sample lookups in batch views and bulk review. Provide a bounded read-only lookup by explicit selected IDs for review across pages. Keep the header checkbox page-scoped and display hidden selection counts. Clear selection on queue, batch or step changes.

## 3. Extend the pattern and verify rollout

Reuse the page envelope for reagent lots and instruments, retaining type, active-only and [lab date rules](../backend/app/inventory.py). Add expiry or calibration date sorting. Separate workflow summaries from full version diagrams. Compute admin home totals from latest versions by code and counts by role. Keep user pages and account aggregates behind Admin.

Both roles can read sample worklists through CurrentUser. Preserve LabOperator checks on registration, assignment, transitions, batch creation and inventory changes. Preserve Admin checks on publishing and account changes. Never trust client eligibility. Keep per-record revision checks, show 409 conflicts individually and refetch affected details, pages, groups and dashboard totals. Keep imports atomic. Clear query caches on account or role changes. Avoid persisting raw search terms in shared URLs or analytics and redact query strings from request logs.

**Release checks**

1. Extend the disposable PostgreSQL harness in [test_search.py](../backend/tests/test_search.py) with role checks, invalid parameters, literal wildcard characters, combined filters, date boundaries, nulls, tied sorts, empty pages, and duplicates across batches. Compare all pages and groups against legacy results on fixed fixtures. Exercise inactive versions, same labels on different steps, and a transition between reads.
2. Run browser tests for direct links outside page one, back navigation, hidden selections, mixed bulk outcomes, role changes and stale responses. Verify normal startup stops downloading complete lists once migrated.
3. Benchmark synthetic 100k-sample data with overlapping batches. Capture p95 latency, payload size, query count and PostgreSQL EXPLAIN ANALYZE with buffers for common, rare and deep-page queries. Reuse [migration 0007](../backend/migrations/versions/0007_global_search.py) trigram and workflow-step indexes. Test indexes on samples(received_at, id) and batch_members(sample_id, batch_id) before adding an Alembic migration. If deep offsets dominate, introduce cursors over the full sort tuple plus ID.
4. Compare old and new counts in staging before enabling each role. Roll back by switching the read flag while legacy routes remain available.
