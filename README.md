# OpenLIMS

OpenLIMS is a laboratory sample tracking prototype built with FastAPI, React/Vite, and PostgreSQL. The current workflow covers sample receipt, workflow assignment, review, and a completed or failed outcome.

## Run locally

With Docker and Docker Compose installed, start the stack from the repository root.

```sh
docker compose up --build
```

Open [the workspace](http://localhost:5173) or [the interactive API docs](http://localhost:8000/docs). Compose starts PostgreSQL, applies Alembic migrations, and seeds one workflow and four synthetic samples before starting the API. Both application ports bind to loopback. The demo is intended for synthetic data on a local machine.

Sign in with either local demo account using the password `openlims-demo-only`.

- **Lab user** · `lab-user@openlims.example` registers samples, assigns workflows, and moves samples through their steps.
- **Admin** · `admin@openlims.example` manages accounts and roles from **Users**, publishes workflows, and reviews sample history.

To try the sample workflow, sign in as the lab user.

1. Choose **New sample**, enter a unique sample ID such as `OL-1005`, and select a sample type and container.
2. Open the sample record and choose **Assign workflow**.
3. Move the sample through **Intake check → Review → Completed**, or mark it **Failed** and give a reason.
4. Check **Activity** for the steps, actor, timestamps, notes, and any measurements you entered.

Stop with `Ctrl+C` or `docker compose down`. PostgreSQL data lives in a named volume and survives both. The seed can rerun without overwriting existing records.

## Author a workflow as an admin

1. Open **Workflows → New workflow** and describe where a sample starts, where an operator can move it, and how it ends. For example, “Sample records start in review. Approve them, fail them, or send them back for correction. Corrected records return to review.”
2. Select **Generate JSON draft**. The editor shows a declarative state machine with an `initial_step`, a list of `states`, and the allowed destinations in each state's `next` list. You can edit the draft or use **Use example JSON** to write a workflow locally without a key.
3. Select **Publish workflow** to validate the definition and create version 1 under its unique `code`. Every state must be reachable and have a path to a terminal outcome. A lab user can then assign the workflow to a sample.

### Enable OpenRouter drafts

1. Sign in to [OpenRouter](https://openrouter.ai/) and select the workspace you want to use. Open [API Keys](https://openrouter.ai/settings/keys), choose **Create**, and name the key `openlims-local` or something specific to your deployment. Set a credit limit and copy the key when it appears. See [OpenRouter's key setup guide](https://learn.openrouter.ai/courses/first-request/create-an-api-key).
2. If you use the default paid model, make sure the workspace has [OpenRouter credits](https://openrouter.ai/settings/credits).
3. For Compose, add the key to the git-ignored `.env` file at the repository root. For a standalone or hosted API, set it in the backend process environment or your deployment's secret store.

   ```dotenv
   OPENROUTER_API_KEY=your_key_here
   ```

4. If the Compose stack is already running, apply the change with `docker compose up -d --build api`. For a new stack, use the normal startup command above. On a standalone deployment, restart the API process.
5. Sign in as an OpenLIMS admin and generate a draft from **Workflows → New workflow**.

The default is [`openai/gpt-4.1-mini`](https://openrouter.ai/openai/gpt-4.1-mini). Set `OPENROUTER_MODEL` to use another model with [structured output support](https://openrouter.ai/docs/guides/features/structured-outputs). Drafting sends the typed description to OpenRouter and requests routing to providers that deny data collection. Use generic workflow descriptions and keep patient information and sample identifiers out of prompts.

## Register inventory and use it in a workflow

1. As a lab user, open **Inventory**. Register each reagent lot with the reagent name, type, unique lot number, and expiration date. Use the same reagent name and type for additional lots.
2. Register each instrument with its unique ID, type, calibration date, and the date its calibration is valid through. Use **Update calibration** to record a new calibration for the same instrument.
3. As an admin, open **Workflows**, select **Edit requirements** on the current version, and enter the reagent or instrument type for each step that uses one. Publish the new version. The assignment menu offers the latest version of each workflow, and assigned samples keep their original version.
4. As a lab user, assign the updated workflow to an unassigned sample. When moving the sample out of a step with requirements, select a matching active lot or instrument. If you mark the step as failed, you can provide a reason even when inventory is unavailable. **Activity** records the selections and the instrument’s calibration validity at the time.

Inventory type matching ignores case. Lot numbers and instrument IDs are unique across the workspace within their own categories and are saved in uppercase. A lot remains active through its expiration date, and an instrument remains active through its calibration valid-through date. Set `OPENLIMS_LAB_TIMEZONE` to the lab’s IANA time zone, such as `America/Los_Angeles`, to use its local calendar date. The default is UTC.

## Where to start in the code

- `frontend/src/App.tsx` loads the sample queues and connects the React views to the API.
- `backend/app/main.py` exposes the sample and workflow endpoints. `backend/app/auth.py` handles sign-in and role checks, and `backend/app/admin.py` handles account management.
- `backend/app/inventory.py` exposes reagent lot and instrument registration, availability, and calibration updates.
- `backend/app/workflow.py` validates allowed transitions and writes activity. Each run points to a versioned definition, with one run per sample in this milestone. If an earlier screen submits a stale revision, the API responds with a conflict.
- `backend/app/workflow_authoring.py` generates and validates state machine JSON and publishes new workflow definitions.
- `backend/migrations/` contains the database migration. `backend/app/seed.py` defines the example workflow and synthetic records.

To develop with PostgreSQL already running, install `backend/requirements.txt` in a Python 3.12 virtual environment. From `backend/`, set `DATABASE_URL` to a `postgresql+psycopg://` URL and `OPENLIMS_DEMO_MODE=1`, then run `alembic upgrade head`, `python -m app.seed --examples`, and `uvicorn app.main:app --reload`. From `frontend/`, run `npm ci` and `npm run dev` using Node 24. Vite proxies `/api` to port 8000. Use `npm run build` for the TypeScript check and static build.

## Verify permissions, inventory, and workflow authoring

The tests create synthetic users, samples, workflow versions, and inventory. Run them against a disposable demo stack from `backend/` with the backend requirements installed and `DATABASE_URL` set.

```sh
OPENLIMS_TEST_URL=http://127.0.0.1:5173 python -m unittest discover -s tests
```

The local browser origins on ports 5173 and 8000 are enabled when `OPENLIMS_DEMO_MODE=1`. For command-line write requests against the local API, include an `Origin` header matching the address you use.

## Deployment direction

The intended first infrastructure-as-code target is one AWS staging environment, if AWS is confirmed. The scratchboard's layout maps to a static Vite build on S3/CloudFront, a FastAPI container on ECS, and RDS PostgreSQL. Run Alembic as a deployment step before starting the new API version. A hosted environment needs HTTPS, its public origin configured in `OPENLIMS_ORIGIN`, and a way to provision the first admin with private credentials. An email worker can be provisioned when notifications are implemented.
