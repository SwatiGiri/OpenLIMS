# Earlier OpenLIMS theme exploration

The [system-of-record plan](system-of-record.md) supersedes the theme recommendation below. The active preview uses ReUI and three role-specific entry points.

**Start with Iris and offer Signal’s compact rows as a density preference.** The highest-value change is a queue that retains the operator’s place while they inspect a sample, act on it and return. Keep status, ID and any hidden selection obvious, even when users switch filters. Test this recommendation with lab users and admins before choosing a production theme.

[Role journeys and acceptance checks](ui-workflows.md) · [FastAPI contracts and migration](ui-api-plan.md) · [Preview source](../frontend/src/preview/main.tsx)

## Try the five designs

From `frontend`, run `npm ci` and `npm run design`. Open the printed URL with `/concepts.html` appended. The fragment selects a theme such as `#grove`. This earlier comparison is available in development. The main Vite entry stays on the existing application.

| Direction | Design decision | What to test |
| --- | --- | --- |
| Iris | Violet accents, light navigation, labeled status cards and 54 px rows | Can occasional users find a queue and recover from a filter with no matches? |
| Tide | Navy rail and continuous status band, teal actions, 47 px rows | Is the distinction between overall counts and filtered rows clear? |
| Folio | Warm paper, serif headings and horizontal navigation on desktop | Does extra table width justify moving shortcuts out of the sidebar? |
| Signal | Dark surfaces, monospaced identifiers and 41 px rows | Can frequent operators spot similar IDs and failures without selecting the wrong row? |
| Grove | Green header, larger targets and a right-hand status column on wide screens | Do larger targets offset the narrower table on a lab laptop? |

Home opens the [lab workbench](../frontend/src/preview/Workbench.tsx). Select Samples or open `/concepts.html?samples#iris` to start with the table. See the [workbench walkthrough and usability tests](ui-usability.md).

Use the same queue and switch themes mid-task. Filter Blood and Plasma, group by status, sort by receipt, select on two pages, then search for one ID. Check the off-page count and open a record. Try a duplicate ID before adding a sample. Switch to Admin and inspect Workflows, Users and a read-only record. On phones scroll the table sideways with the ID pinned.

**Scope.** The preview uses 248 synthetic rows, a single version per example workflow, preset shortcuts, in-memory registration and simulated transitions following the seed intake workflow. The cards count all records in the current collection before filtering. Each sparkline uses its own scale for 14 half-day receipt bins, grouped by current status. It cannot show historical state transitions. Home and secondary indexes illustrate navigation. No authentication, publishing, model calls, persisted views, real batch operations or writes run in this preview. Reload resets the demo. The role picker exists only in the design entry.

## Where the current app needs work

- [App.tsx](../frontend/src/App.tsx) manages session, destinations, list downloads, record selection, refresh and dialogs in one component. Queue changes can select a record automatically. A record reached through search can depend on a complete in-memory list. Separate navigation from fetched data and make opening a record deliberate.
- [Samples.tsx](../frontend/src/Samples.tsx), [Batches.tsx](../frontend/src/Batches.tsx) and [activity.ts](../frontend/src/activity.ts) depend on full collections for filtering, eligibility, counts and membership. **Paging the current endpoint first would silently change results.** Keep old reads until summaries, direct detail and selected-ID lookup are ready.
- [styles.css](../frontend/src/styles.css) and hand-built controls span the app. Introduce consistent keyboard behavior, focus, error placement and spacing one feature at a time. Keep React Flow and Dagre for diagrams and retain the existing global search shortcuts.
- FastAPI owns permissions, versioned state transitions, inventory validity and imports. [Workflow authoring](../backend/app/workflow_authoring.py) sends draft context to OpenRouter. The assistant belongs in the admin editor. The server remains responsible for validating and publishing every draft.

## Delivery sequence

| Change | Implementation | Exit check |
| --- | --- | --- |
| 1. Establish a baseline | Record current task time, wrong selections, network bytes and errors on synthetic data. Add browser fixtures for both roles, two workflow versions with matching step labels, inactive runs and overlapping batches. | Reproduce intake, batch review, failure investigation and workflow publication on the current app. |
| 2. Introduce the shell | Extract session and navigation from App. Add TanStack Router routes for home, samples, sample detail, batch detail, inventory, workflows and admin users. Use a feature flag. Mount route guards from the session. Scope Tailwind resets during migration. Move shadcn primitives into shared use with color, spacing, focus, density and status tokens. | Deep links survive reload. Back restores focus, scroll and query. Sign-out removes privileged state. Existing pages retain their layout. |
| 3. Build the read APIs | Implement the [paged reads, aggregates and lookups](ui-api-plan.md) alongside legacy endpoints. Add receipt bins only if usability tests support the charts. Return time bounds, bin width, timezone and current-status definitions. | Compare counts and membership on the same fixtures. Record latency and query plans before enabling the new reads. |
| 4. Pilot Samples and Batches | Adapt the preview table to server filtering, sorting and paging. Migrate home counts, step links, global search destinations and batch detail together. Pair a desktop record panel with a mobile record route. Keep edits on the existing endpoints. | No full sample download. A record outside the first page opens directly. Mixed bulk results retain failures and never resubmit successes. |
| 5. Migrate operational forms | Start with single registration. Follow with workflow assignment, transitions, inventory, then bulk review and import. Keep scan-friendly focus, inline validation, unit labels, expiration dates and failure reasons. Use the existing preview endpoint for Excel and paste. | Duplicate, stale revision, expired inventory, partial bulk failure and atomic import scenarios pass against PostgreSQL. |
| 6. Complete admin work | Add role-filtered accounts and version-aware workflow navigation. Keep assistant, diagram, JSON and simulation on the same draft. Show differences, stale-version recovery, explicit publication and an explanation of which runs retain their version. | Validate provider outage, malformed drafts, no-key editing, concurrent publication and permission loss. Verify simulation creates no sample activity. |
| 7. Roll out by role | Compare both experiences in staging. Enable read-only inspection first, then operational actions and admin tools. Keep per-feature rollback until usage and parity checks pass. | Remove old list calls and unused CSS only after checking all consumers. Keep existing data and write contracts intact through rollback. |

## Component and state boundaries

- **shadcn/ui** supplies Button, Input, Dialog, Checkbox and Popover in the preview. Add Sheet, Command, Field, Combobox and AlertDialog as their routes migrate. Promote one tested theme with optional density. Keep status text and icons independent of brand color.
- **Niko Table and TanStack Table v9** supply the [table primitive](../frontend/src/components/ui/table.tsx), [feature configuration](../frontend/src/preview/niko/lib/data-table-features.ts) and extended filters. The [queue](../frontend/src/preview/Queue.tsx) owns the custom toolbar, client-side grouping and paging. Registry sources come from [Niko core](https://niko-table.com/r/data-table-core.json), [table UI](https://niko-table.com/r/data-table-ui.json) and [shadcn](https://ui.shadcn.com/). Review registry diffs before updates. Keep one adapter between table state and typed API parameters. Do not group only the current server page.
- **TanStack Query** owns the preview collection. In production reuse [api.ts](../frontend/src/api.ts) with AbortSignal. Key reads by account, resource, normalized filters, sort and page. Debounce text input, cancel obsolete reads, mark stale results, and invalidate affected detail, list, group and dashboard keys after writes. Never retry a write automatically. Remove account caches on logout or role change.
- **TanStack Router** is a proposed production addition. Validate URL state against field allowlists. Keep text searches and selected IDs in memory. Store column order, visibility and density by account and table. Start saved views with named presets and validate demand before storing user-authored filters.
- **TanStack Form** controls [new sample](../frontend/src/preview/NewSample.tsx). Production should map server errors to fields, preserve edits on conflicts and focus the first invalid field. Keep [bulk eligibility](../frontend/src/bulk.ts) and [sample entry](../frontend/src/SampleEntry.tsx) rules outside reusable display controls.

## Decide what to ship

Run the same tasks before and after with representative lab users and admins. Alternate theme order. Track completion, median time, navigation reversals, requests and wrong-record actions without recording sample identifiers or draft text. Proposed targets are zero wrong-record writes, exact count parity, no role leaks, no keyboard traps and a 20% improvement in median queue-to-record time. Establish the baseline before evaluating these targets. At 390 px and 200% zoom, verify the page fits, the table has its own scroll area and primary actions remain reachable. Include loading, empty, offline, retry and interrupted-edit states in the review.
