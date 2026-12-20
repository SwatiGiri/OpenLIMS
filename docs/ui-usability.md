# Can a first-time user find the next action?

Home now offers a workbench in all five themes. Samples keeps the full table for comparing records. Both views share synthetic records. The workbench assumes the simple [seed workflow](../backend/app/seed.py) and keyboard-style barcode input. A real scanner and real lab users have not been tested.

## Walkthrough

1. On Home, type OL-1248. Compare its ID, type, container and workflow. Choose Send for review, inspect the destination and cancel. The sample should remain in intake.
2. Enter NEW-001. Register the missing ID, choose a workflow, confirm assignment and inspect the updated record. Pressing Enter in lookup never saves a change.
3. Open Samples. Filter to Review, open a record and mark it failed. The reason is required. Close the record and check that the list still has the same filter.
4. Switch to Admin. Inspect the failure, actor and activity. Check that sample actions are absent. On a phone, select the record from the list first.

## What to validate with users

Recruit both occasional and frequent lab users and at least one admin. Start each session with a fresh demo. Give the prompts below without naming controls. Alternate the starting screen between Home and Samples. Keep the theme fixed during each comparison.

| Prompt | Observe | What to change if users struggle |
| --- | --- | --- |
| “This tube just arrived. Its ID is NEW-001. Record it and leave it ready for intake.” | Can they find registration, avoid retyping, and identify the first workflow step? | Put registration and assignment into a continuous two-step flow with a visible leave-unassigned choice. |
| “Find OL-1248. Where would it go next? Leave it unchanged.” | Can they explain current and next state without committing an action? | Label the primary action with the destination and show any missing requirements beside it. |
| “Review two records. Someone interrupts you after the first. Resume where you stopped.” | Do they reopen completed work, lose the filter or choose the wrong record? | Offer a session-only resume link showing queue, ID and last action. Recheck the record before resuming. |
| “Which samples in this batch still need review?” | Do users confuse the batch's starting step with current member positions? | Show a batch progress summary with clickable counts for each current step. |
| “Why did OL-1244 fail? Can you change its outcome?” | Does an admin find the reason and understand that the record is closed? | Show the failed step, reason, actor and timestamp together above the timeline. |

Record first click, completion without assistance, time, backtracking and wrong-record attempts. Compare with the current app. Treat any wrong-record write as a release blocker. Avoid logging identifiers and free text.

## Next ideas in priority order

1. **Resolve scans explicitly.** Match an exact accession across the whole lab before offering registration. Distinguish partial matches, duplicates, offline lookups and unknown IDs. Keep physical scanner focus visible. Require a deliberate choice for ambiguous matches.
2. **Explain blocked actions.** Show the missing measurement, unavailable lot or calibration issue beside the relevant field. Offer a direct path to fix it and preserve entered values. The API decides eligibility.
3. **Remember the operator’s place.** Preserve filters, scroll, selected IDs and focus across records. Restore only within the same account. Show changed rows and require fresh confirmation after a conflict.
4. **Let people preview a bulk change.** Show eligible, skipped and hidden IDs, reasons and destination before submission. Keep failed rows available for retry without resending successes.
5. **Make workflow editing explainable.** Show an admin a plain-language summary of added steps, removed transitions and affected future assignments before publishing an assistant-generated draft. Link each difference to the diagram and simulator.

For production derive available actions from the assigned workflow version. A branching workflow needs actual history and allowed destinations. The linear preview progress indicator would be misleading for loops or alternate outcomes. Keep global search on Cmd/Ctrl K in production and include exact sample lookup within it.
