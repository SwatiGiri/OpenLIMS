# OpenLIMS

OpenLIMS is a laboratory sample tracking prototype built with FastAPI, React/Vite, and PostgreSQL. The current workflow covers sample receipt, workflow assignment, review, and a completed or failed outcome.

## Run locally

With Docker and Docker Compose installed, start the stack from the repository root.

```sh
docker compose up --build
```

Open [the workspace](http://localhost:5173) or [the interactive API docs](http://localhost:8000/docs). Compose starts PostgreSQL, applies Alembic migrations, and seeds one workflow and four synthetic samples before starting the API. Both application ports bind to loopback. The demo is intended for synthetic data on a local machine.

Sign in with a local demo account using the password `openlims-demo-only`.

- **Lab user** · `lab-user@openlims.example` registers samples, assigns workflows, and moves samples through their steps.
- **Lab manager** · `manager@openlims.example` reviews performance, workload and sample activity with read-only access.
- **Admin** · `admin@openlims.example` manages accounts and roles from **Users**, publishes workflows, and reviews sample history.

Lab users start on **Worklist**. Managers start on **Lab performance**, and administrators start on **System overview**. Each installation represents one laboratory. The audit log covers sample receipt and workflow events. Performance periods use UTC days, including today.

## Workspace links

- [Worklist](http://localhost:5173/samples) supports filtering, sorting, grouping, export and selection. Opening a sample keeps the queue in view. The URL records the selected sample, queue, structured filters, sorting, grouping and page. Free-text searches and checkbox selections stay local.
- [Batches](http://localhost:5173/batches) opens the batch index. A member record has a link like `/batches/1/samples/2`. **Traceability** links individual events to instrument and lot records while retaining the calibration dates recorded for that event.
- [Workflows](http://localhost:5173/workflows) opens the catalog. Choose **View diagram** to inspect a particular version. Admins can [create a workflow](http://localhost:5173/workflows/new), edit the latest version or configure step requirements from its diagram.
- [Overview](http://localhost:5173/overview) and the [sample audit log](http://localhost:5173/audit-log) let managers and admins drill into sample activity. Admins manage [users](http://localhost:5173/users).
- Sign-in returns you to the requested record if your role allows it. Other static hosts must rewrite workspace routes to `/index.html` and preserve `/api/*` and asset URLs. The included CloudFront configuration does this.

To try the sample workflow, sign in as the lab user.

1. Choose **New sample**, enter a unique sample ID such as `OL-1005`, and select a sample type and container.
2. Open the sample record and choose **Assign workflow**.
3. Move the sample through **Intake check → Review → Completed**, or mark it **Failed** and give a reason.
4. Check **Activity** for the steps, actor, timestamps, notes, and any measurements you entered.

Stop with `Ctrl+C` or `docker compose down`. PostgreSQL data lives in a named volume and survives both. The seed can rerun without overwriting existing records.

## Register multiple samples

As a lab user, choose **Worklist → Add multiple samples**. In **Enter in OpenLIMS**, set a shared sample type, container and optional expiration date. Enter a first ID such as `OL-001` and a count, then choose **Add rows** to generate consecutive IDs. Leave the first ID blank to enter IDs individually. You can also paste one ID per line or tab-separated rows in the order ID, type, container, expiration date. Use YYYY-MM-DD for dates.

Edit individual rows as needed. Empty fields inherit the group defaults. Enter a dash to omit a shared expiration date for one sample. Choose **Review samples** and correct any flagged rows before registering. The limit is 1,000 samples per submission. A duplicate or invalid row prevents the entire group from being saved. After registration, choose **Assign workflow** to continue with those samples, or **Done** to leave them unassigned.

**Upload Excel** is optional. Download the template, fill in the yellow cells starting on row 7 and upload the single-sheet `.xlsx` file (up to 2 MB). Keep IDs as text and paste values without formulas. The preview uses the original worksheet row numbers.

## Bulk actions

Choose **Select samples** and click each row, or start with a checkbox. Search keeps earlier selections. The header checkbox toggles only visible matches. Use **Cancel selection** to return to opening records. Switching queues, batches or workflow steps clears the selection. Admins can click a selected ID to review its record.

As a lab user, choose **Bulk actions** to assign an active workflow to unassigned samples or move samples that share a workflow version and current step.

Review the eligible and skipped IDs before applying. Any inventory choices and note or failure reason apply to every eligible sample. Use individual records for measurements. Each save is independent. Check the results for conflicts before retrying failed records.

## Track samples in batches

1. As a lab user, open **Worklist** and choose a step under **All steps**. Select at least two samples at the same workflow version and step.
2. Choose **Create batch**, review the IDs, and enter a unique name. The batch records its creator, creation time, workflow version, and starting step. Creating it does not move samples.
3. Reopen a batch from **Batches** or a member’s sample record. Choose a step count to see its members and use **Bulk actions** to move eligible samples. Refresh to see changes made by other users.

Membership is fixed. A sample can belong to multiple batches, so you can group a subset again at a later step without losing its earlier batch. Admins can view batches.

## Search the workspace

Choose **Search OpenLIMS** in the header or press **⌘ K** on Mac or **Ctrl K** on Windows and Linux. Search across all sample queues, batch names, workflow versions, reagent lots, and instruments. Admins can also find users by name or email.

Use **All types** to narrow results to one record type. Search returns 20 results per page. Combine terms such as `blood review` to match multiple fields. Use **↑** and **↓** to move through matches, **Enter** to open the selected record, and **Esc** to dismiss search. Opening a sample or inventory item clears the destination’s local filter.

## Author a workflow as an admin

1. Open **Workflows → New workflow** and send the workflow assistant a description of where a sample starts, where an operator can move it, and how it ends. For example, “Sample records start in review. Approve them, fail them, or send them back for correction. Corrected records return to review.”
2. Review the state diagram. Answer follow-up questions in the same chat or ask for a change. To inspect or edit the draft directly, choose **Edit JSON**. **Use example JSON** lets you start from a template without an API key.
3. Select **Publish workflow** to validate the definition and create version 1 under its unique `code`. Every state must be reachable and have a path to a terminal outcome. Use **View diagram** in the workflow catalog to review the published definition. A lab user can assign it to a sample, and `python-statemachine` executes the published transitions.

The JSON editor shows the declarative graph under `statechart.states`. Mark the starting state with `initial: true`, terminal states with `final: true`, and allowed moves with `event` and `target` entries in each state's `transitions` list. The `steps` object contains OpenLIMS labels, statuses, and optional inventory requirements keyed by state ID.

### Edit and test published workflows

1. Select **Edit workflow** on the latest published version. Update the draft in chat or through **Edit JSON**.
2. Select **Test workflow** and move the simulated sample through the allowed states. Use **Reset test** to try another path. Tests exercise the state machine without creating a sample or recording activity. Inventory and failure notes are checked during actual sample runs.
3. When ready, select **Publish version**. Samples that already have a workflow keep their assigned version.

Select **Deactivate** on the latest version to stop new assignments across all versions of that workflow. Existing sample runs can continue. **Reactivate** makes the latest version available for new assignments again.

### Enable OpenRouter drafts

1. Sign in to [OpenRouter](https://openrouter.ai/) and select the workspace you want to use. Open [API Keys](https://openrouter.ai/settings/keys), choose **Create**, and name the key `openlims-local` or something specific to your deployment. Set a credit limit and copy the key when it appears. See [OpenRouter's key setup guide](https://learn.openrouter.ai/courses/first-request/create-an-api-key).
2. If you use the default paid model, make sure the workspace has [OpenRouter credits](https://openrouter.ai/settings/credits).
3. For Compose, add the key to the git-ignored `.env` file at the repository root. For a standalone or hosted API, set it in the backend process environment or your deployment's secret store.

   ```dotenv
   OPENROUTER_API_KEY=your_key_here
   ```

4. If the Compose stack is already running, apply the change with `docker compose up -d --build api`. For a new stack, use the normal startup command above. On a standalone deployment, restart the API process.
5. Sign in as an OpenLIMS admin and generate a draft from **Workflows → New workflow**.

The default is [`openai/gpt-4.1-mini`](https://openrouter.ai/openai/gpt-4.1-mini). Set `OPENROUTER_MODEL` to use another model with [structured output support](https://openrouter.ai/docs/guides/features/structured-outputs). Sending a chat message also sends recent conversation messages and the current draft to OpenRouter. OpenLIMS requests routing to providers that deny data collection. Use generic workflow details and keep patient information and sample identifiers out of messages and drafts.

## Register inventory and use it in a workflow

1. As a lab user, open **Resources → Reagent lots**. Register each reagent lot with the reagent name, type, unique lot number, and expiration date. Use the same reagent name and type for additional lots.
2. In **Instruments**, register each instrument with its unique ID, type, calibration date, and the date its calibration is valid through. Use **Update calibration** to record a new calibration for the same instrument.
3. As an admin, open **Workflows → View diagram**, select **Edit requirements** on the current version, and enter the reagent or instrument type for each step that uses one. Publish the new version. The assignment menu offers the latest version of each workflow, and assigned samples keep their original version.
4. As a lab user, assign the updated workflow to an unassigned sample. When moving the sample out of a step with requirements, select a matching active lot or instrument. If you mark the step as failed, you can provide a reason even when inventory is unavailable. **Activity** records the selections and the instrument’s calibration validity at the time.

Inventory type matching ignores case. Lot numbers and instrument IDs are unique across the workspace within their own categories and are saved in uppercase. A lot remains active through its expiration date, and an instrument remains active through its calibration valid-through date. Set `OPENLIMS_LAB_TIMEZONE` to the lab’s IANA time zone, such as `America/Los_Angeles`, to use its local calendar date. The default is UTC.

## Where to start in the code

- `frontend/src/routes.tsx` defines TanStack Router paths and search parameters. `App.tsx` scopes TanStack Query caches to each session and role. ReUI components live in `frontend/src/system/ui`. The worklist uses TanStack Table and the main forms use TanStack Form.
- `backend/app/reporting.py` serves the sample audit log. Migration `0008` adds the manager role. Apply `alembic upgrade head` before starting an updated API.
- `backend/app/main.py` exposes the sample and workflow endpoints. `backend/app/auth.py` handles sign-in and role checks, and `backend/app/admin.py` handles account management.
- `backend/app/search.py` handles authenticated `GET /api/search?q=blood&kind=sample&limit=20&offset=0` requests. The optional `kind` filter accepts `sample`, `batch`, `workflow`, `instrument`, `reagent`, or `user` (admins only). Responses contain `items` and `has_more`. PostgreSQL matches every term as a literal case-insensitive substring and ranks exact field matches ahead of prefixes and other matches. Migration `0007` enables `pg_trgm` and creates GIN indexes. If the migration role cannot install extensions, have the database administrator enable `pg_trgm` before upgrading.
- `backend/app/inventory.py` exposes reagent lot and instrument registration, availability, and calibration updates.
- `backend/app/state_machine.py` loads the declarative graph with `python-statemachine`. `backend/app/workflow.py` checks inventory requirements and writes activity. Each run points to a versioned definition, with one run per sample in this milestone. If an earlier screen submits a stale revision, the API responds with a conflict.
- `backend/app/workflow_authoring.py` generates and validates state machine JSON and publishes new workflow definitions.
- `backend/migrations/` contains the database migration. `backend/app/seed.py` defines the example workflow and synthetic records.

To develop with PostgreSQL already running, install `backend/requirements.txt` in a Python 3.12 virtual environment. From `backend/`, set `DATABASE_URL` to a `postgresql+psycopg://` URL and `OPENLIMS_DEMO_MODE=1`, then run `alembic upgrade head`, `python -m app.seed --examples`, and `uvicorn app.main:app --reload`. From `frontend/`, run `npm ci` and `npm run dev` using Node 24. Vite proxies `/api` to port 8000. Use `npm run build` for the TypeScript check and static build.

## Verify the workspace

From `frontend/`, run `node --test tests/*.mjs` with Node 24. To include the three browser tests, start a fresh local demo, run `npx playwright install chromium`, then run `OPENLIMS_TEST_URL=http://127.0.0.1:5173 node --test tests/*.mjs`. To use an installed Chrome instead, set `OPENLIMS_BROWSER_CHANNEL=chrome`. The browser tests use demo logins and do not publish or save records.

## Verify permissions, inventory, and workflow authoring

The tests create synthetic users, samples, workflow versions, and inventory. Run them against a disposable demo stack from `backend/` with the backend requirements installed and `DATABASE_URL` set.

```sh
OPENLIMS_TEST_URL=http://127.0.0.1:5173 python -m unittest discover -s tests
```

The local browser origins on ports 5173 and 8000 are enabled when `OPENLIMS_DEMO_MODE=1`. For command-line write requests against the local API, include an `Origin` header matching the address you use.

## Outbound webhooks

Administrators can open [Integrations](http://localhost:5173/integrations) to subscribe an application to sample, workflow and batch events. Compose runs the delivery worker and persists its signing key in a separate volume. Start with synthetic data and an approved receiver. See the [receiver and operations guide](docs/webhooks.md) for payloads, verification, retries and deployment.

## AWS deployments

Use [Deploy OpenLIMS](https://github.com/SwatiGiri/OpenLIMS/actions/workflows/deploy.yml) on main to manually release [staging](https://staging.openlims.dev) or [production](https://app.openlims.dev). Pushes and pull requests run checks only. See the [CDK setup and operations guide](infra/README.md) for configuration, administrator access and recovery. Docker Compose remains the local demo environment.

## Public project site

The landing page at `frontend/site` shares the application's brand, type and ReUI components. It has its own build so the public site can be hosted at `openlims.dev` separately from the authenticated workspace at `app.openlims.dev`. All screenshots show synthetic records from a local demo. The public site needs no database, account or API credentials.

From `frontend/`, run `npm ci` and `npm run site` to preview the homepage. Append `?view=journal` or `?view=tour` for the alternative designs. Run `npm run build:site` to generate the static files in `site-dist/`. Serve this directory at the root of a dedicated static host. The main application deployment publishes only `dist/`.

To test the built site, serve `site-dist/` on a local port, for example with `python3 -m http.server 5199 --bind 127.0.0.1 --directory site-dist`. With Playwright Chromium installed, run `OPENLIMS_SITE_TEST_URL=http://127.0.0.1:5199 node --test tests/site.test.mjs` from `frontend/`.

## Inbound instrument simulation

Open **Instrument runs** for source registration, batch worklists, reports, plate maps and exceptions. See the [Hamilton simulator walkthrough](docs/hamilton.md) for the synthetic workflow, relay, event contract and verification instructions. The simulation uses fictional reports and has no equipment driver.
