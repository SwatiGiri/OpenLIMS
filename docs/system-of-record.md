# OpenLIMS as a system of record

> This document describes the design prototype. See the [workspace guide](../README.md#workspace-links) for the live application, supported roles and available records.

The proposed front end gives each role its own starting point. All three inspect the same sample, its current state, recorded results, linked resources and chronological activity. Keep the selected sample open alongside the working list so users can answer a question without rebuilding a filter.

## Try it

Run `npm ci` and `npm run design` from `frontend`. Append one of the following paths to the printed server URL. `npm run build:design` creates a separate `design-dist` build. The design build uses separate fixtures.

| Entry | First question | Interaction |
| --- | --- | --- |
| `/prototypes.html#bench` | What can I work on now? | Open My work, sorted by due date. Inspect a hold or register a synthetic sample, start processing, enter a result reference and send it for review. |
| `/prototypes.html#manager` | Is Central Lab keeping up? | Compare receipt volume, releases, turnaround or on-time release with the preceding period. Select a day, a workflow or an exception to inspect its records. |
| `/prototypes.html#admin` | Where are records stalled across sites? | Check activity by hour, exception populations and last events by lab. Search the audit log by actor, action or sample. An hourly bar opens distinct affected samples, so the row count can be lower than the event count. |

Use **View as** to switch roles without refreshing. Register one ID, put it on hold with a reason, and find it under On hold as the manager. Open Traceability and follow its reagent lot. As admin, search the audit log for that ID. Return as the lab user and resolve the hold. The prior stage is restored. Reload resets all changes.

The demo uses synthetic records for three labs at a fixed snapshot on December 18, 2026. New events use that snapshot time. Results are illustrative text and file references. No actual files, instrument connections, signed releases, authorization boundaries or immutable audit store are present. Team lists assignees. Resource lists are reverse lookups of records, not full inventory or user administration. Use only synthetic information.

## How to interpret the numbers

- Each selectable metric compares the selected 7, 14 or 30 calendar days, including the snapshot date, with the preceding equal-length period. The change is relative. Today is partial. The lower panels describe the current backlog regardless of chart dates. In production compare partial days through the same local time or default to completed days.
- Receipts count distinct sample IDs received during the period. Releases use the release timestamp. Median turnaround is elapsed receipt-to-release hours for releases in that period. It includes holds. On-time release divides releases at or before the frozen due timestamp by all releases. Its detail list shows the numerator. For an empty denominator display an unavailable metric in production.
- Overdue and due soon apply to open records. Holds can overlap either. Workflow totals count each sample once. Do not sum exception counts. A production dashboard should state the timezone, last successful refresh and scope of the data.
- The sample grid uses client-side filters, grouping, sorting and CSV export in this preview. Production must apply the same authorized query to detail, export, charts, group counts and paging.

## Recommended delivery order

1. **Define the boundaries.** The current [auth layer](../backend/app/auth.py) has lab user and admin. Add labs, account memberships and scoped capabilities before exposing manager routes. Decide whether managers may reassign work, approve results or export. The demo assumes read-only management and broad admin visibility for synthetic data. In production separate system administration from permission to read identifiable sample details. Enforce permissions on every lookup, aggregate, linked record, search and export. Include account and lab scope in query keys.
2. **Build the sample history first.** Preserve stable accession and internal IDs. Model requests, specimens, aliquots, workflow runs, assignments, result revisions and release decisions separately. Persist who did what, when, why, the before and after state and the applicable workflow version. Commit events and state atomically. Reject stale revisions and make retries idempotent. Correct released results through linked amendments. Never infer historical instrument or reagent use from a current reservation.
3. **Pilot the worklist.** Reuse [the existing workflow engine](../backend/app/state_machine.py) and show its permitted transitions, measurements and resource requirements. The linear demo path is illustrative. Store hold reasons, prior stage and resolution. Require result evidence before submission. Confirm reviewer eligibility, any separation of duties and release policy with the lab. Keep existing import, bulk, inventory and workflow editing paths during migration.
4. **Publish scoped reads.** Extend [the list API proposal](ui-api-plan.md) with assigned operator, lab, overdue state, due ranges, linked resources and timestamps. Use bounded pages and a shared snapshot identifier for metrics and record lists. Return a population filter alongside every chart bucket. Check slice counts, median definitions and empty denominators against a known dataset. Translate lab calendar boundaries into UTC server-side.
5. **Separate administrative health from lab throughput.** Add access history, workflow publication history, inbound message failures, stale instrument feeds and audit delivery errors as independently sourced signals. A quiet lab is not proof of an outage. Provide the last successful event, accountable owner and impacted records. Retain the existing admin authoring and user-management capabilities. An assistant may propose a versioned workflow change. Only an authorized explicit action publishes it.
6. **Release by capability.** Pilot read-only traceability with one lab, then operational writes, then dashboards and multi-lab oversight. Exercise role revocation, cross-site deep links, concurrent edits, repeat submissions, amendments, missing inventory history and large exports. Compare old and new counts before removing legacy reads. Test keyboard-only and scanner input with real operators using synthetic records.

## Implementation notes

[ReUI registry](https://reui.io/docs/registry) supplies the Radix Nova Data Grid, faceted column filters, visibility, sorting controls, pagination, badges and Timeline under [system/ui](../frontend/src/system/ui). The chart pages adapt ReUI’s [chart examples](https://reui.io/components/chart) with Recharts and the registry's standard Nova chart primitive. Stock Nova controls supply sheets, tabs, menus, buttons, dialogs and inputs. Registry imports are resolved locally and icon placeholders use Lucide. The registry code is isolated from the old design exploration. [TanStack Query](../frontend/src/system/main.tsx) holds the demo collection, [TanStack Table](../frontend/src/system/Register.tsx) powers the grid, and [TanStack Form](../frontend/src/system/Record.tsx) handles intake.

Run `node --test tests/*.mjs` from the frontend with Node 24. [Preview tests](../frontend/tests/system-preview.test.mjs) check event consistency, rollups and date boundaries. The older theme explorations remain available at `/concepts.html` in development. The production build excludes both prototypes.
