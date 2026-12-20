# OpenLIMS navigation and workflow plan

[Access checks](../backend/app/auth.py) and [the client account model](../frontend/src/api.ts) define two roles. They have different write permissions. A review step is part of a workflow. It does not confer a separate reviewer permission. Treat intake, bench work and inventory as tasks within the lab user role. Validate any demand for separate sign-off or assignment to individuals before introducing roles or a personal queue.

## Proposed navigation

Keep the same destination names across themes. Adapt the first screen, order and primary actions to the signed-in user. Build on the two existing [home views](../frontend/src/Dashboard.tsx).

| Role | Home and first action | Navigation in order | Read-only areas |
| --- | --- | --- | --- |
| Lab user | Unassigned count, in-progress steps by workflow version, running batches. **New sample** with a separate **Add multiple** option. | Home, Samples, Batches, Inventory, Workflows | Workflow definitions and diagrams. Omit Users everywhere, including search. |
| Admin | Current workflow versions and availability, access counts by role. **New workflow** and **Manage users**. | Home, Workflows, Users, Samples, Batches, Inventory | Sample records, activity, batches and inventory. Hide operational writes even on direct links. |

Promote Batches from a [sample filter](../frontend/src/App.tsx) to a searchable index. Open a batch in the shared sample table scoped to its fixed membership. Keep All, Unassigned, In progress, Completed and Failed as sample views with counts. Link each home count directly to its matching scope.

- Use routes for each destination and record. Keep queue, workflow version, step, batch, sort, grouping and page in validated search parameters. Keep free text, draft values and selected IDs out of URLs. Restore them in memory on Back within the same session and scope.
- Keep [global search](../frontend/src/GlobalSearch.tsx) available via ⌘/Ctrl K. Opening a result bypasses hiding filters. Back restores the prior view, scroll and keyboard focus. Show the record beside the list on wide screens and as a full page on small screens.
- Use shadcn controls with visible labels, focus rings and text for statuses. Make the ID a record link and the checkbox a distinct selection control. Announce result counts and save errors. Distinguish no records, no matches, loading and unavailable counts. Keep Refresh and show when results last updated.

## Lab user paths

| Task | Path and interaction | Guardrail |
| --- | --- | --- |
| Receive samples | New sample → ID, type, container, optional expiration → Save → Assign workflow or leave unassigned. Multiple entry supports paste, generated IDs and Excel. | Preserve row numbers and edits through validation. [Import](../frontend/src/ImportSamples.tsx) accepts up to 1,000 records. One invalid row blocks the whole submission. |
| Process a step | Home → workflow version → step → sample. Pin ID, status, version and allowed next actions above activity. Show inventory requirements before the user starts entering measurements. | Offer latest active versions for assignment. Keep older and deactivated versions visible for existing runs. Derive choices from the run. Require a reason for failure. Show terminal records as history. |
| Work in groups | Filter by version and step → select two or more eligible samples → Create batch → review name and IDs. Reopen from Batches or any member. | Creation never moves a sample. A member can belong to several batches. Count a running batch once overall and once per occupied in-progress step. Never sum step counts to derive a total. |
| Apply a shared action | Select → [bulk review](../frontend/src/bulk.ts) → choose action → show eligible and skipped IDs, shared inventory and note → Apply. | Group moves by workflow definition ID and current step. Enter measurements individually. Report each save independently. Re-fetch conflicts before retrying only failed IDs. |
| Replenish inventory | Inventory → Reagent lots or Instruments → register or update calibration. From a blocked step, open matching inventory and return to the sample. | Use [server availability](../backend/app/inventory.py) through the lab-local validity date. Preserve the failure path when no inventory qualifies. Keep historical calibration evidence in activity. |

**Selection rules.** The header selects the current page only. Preserve explicit IDs across paging, sorting and local search. Show the selected total and how many are hidden, with Review and Clear actions. Clear selection when changing queue, batch, workflow version or step. Recheck eligibility on submit. A stale revision should show the new step and actor when available, preserve unsaved input for review and require a fresh decision.

## Admin paths

- **Publish a workflow.** Workflows → latest version → inspect diagram and requirements → edit → compare with published version → simulate paths → confirm publication. Surface validation on the affected state. Label simulation as excluding real inventory and failure-note checks. Explain before deactivation that new assignments stop and existing runs continue.
- **Use the assistant.** In [authoring](../frontend/src/WorkflowAuthoring.tsx), explain before sending that recent messages and the draft go to OpenRouter. Prompt for generic details without patient or sample identifiers. Keep JSON editing and the example available when generation fails or is unconfigured. Only explicit publication changes the catalog.
- **Manage access.** Users → filter by role or search → create account or change another user’s role. Confirm the identity, old role and new role. Explain [self-change restrictions](../backend/app/admin.py). On session expiry or permission loss, invalidate user-scoped queries and selection, recheck identity and route to sign-in or the permitted home.
- **Investigate a failure.** Failed → group by workflow version and step → open activity → inspect actor, time, reason, measurements and inventory evidence → return to the same group. Show missing historical values explicitly.

## Release checks for every theme

Run each path with synthetic records, keyboard alone and a narrow viewport. Add browser checks alongside the existing [backend tests](../backend/tests) and [client tests](../frontend/tests).

1. Direct links, navigation and search agree with the API for both roles. Change a role in a second session and verify the first loses the old controls and cached privileged data on revalidation.
2. Start from a home count, open a record on page two, then return. Verify the same filters, page, row focus and count. Verify an unavailable count never displays as zero.
3. Select across two pages, hide one ID with search and introduce a concurrent move. Confirm review includes hidden IDs, successful saves remain saved and retry excludes successes. Verify changing queue clears selection.
4. Import a duplicate and confirm no rows persist. Correct it and assign a workflow. Publish a new version and deactivate it. The original run can still advance and new assignment is blocked.
5. Check an expiring instrument on its last valid lab date and the following day. Verify failure with a reason remains possible and the earlier activity retains its original calibration value.
