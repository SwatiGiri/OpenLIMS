# OpenLIMS

OpenLIMS is a laboratory sample tracking prototype built with FastAPI, React/Vite, and PostgreSQL. The current workflow covers sample receipt, workflow assignment, review, and a completed or failed outcome.

## Run locally

With Docker and Docker Compose installed, start the stack from the repository root.

```sh
docker compose up --build
```

Open [the workspace](http://localhost:5173) or [the interactive API docs](http://localhost:8000/docs). Compose starts PostgreSQL, applies Alembic migrations, and seeds one workflow and four synthetic samples before starting the API. Both application ports bind to loopback. The demo uses a shared lab user and is intended for synthetic data on a local machine.

1. Choose **New sample**, enter a unique sample ID such as `OL-1005`, and select a sample type and container.
2. Open the sample record and choose **Assign workflow**.
3. Move the sample through **Intake check → Review → Completed**, or mark it **Failed** and give a reason.
4. Check **Activity** for the steps, actor, timestamps, notes, and any measurements you entered.

Stop with `Ctrl+C` or `docker compose down`. PostgreSQL data lives in a named volume and survives both. The seed can rerun without overwriting existing records.

## Where to start in the code

- `frontend/src/App.tsx` loads the sample queues and connects the React views to the API.
- `backend/app/main.py` exposes the API endpoints and controls write transactions.
- `backend/app/workflow.py` validates allowed transitions and writes activity. Each run points to a versioned definition, with one run per sample in this milestone. If an earlier screen submits a stale revision, the API responds with a conflict.
- `backend/migrations/` contains the database migration. `backend/app/seed.py` defines the example workflow and synthetic records.

To develop with PostgreSQL already running, install `backend/requirements.txt` in a Python 3.12 virtual environment. From `backend/`, set `DATABASE_URL` to a `postgresql+psycopg://` URL and `OPENLIMS_DEMO_MODE=1`, then run `alembic upgrade head`, `python -m app.seed --examples`, and `uvicorn app.main:app --reload`. From `frontend/`, run `npm ci` and `npm run dev` using Node 24. Vite proxies `/api` to port 8000. Use `npm run build` for the TypeScript check and static build.

## Deployment direction

The intended first infrastructure-as-code target is one AWS staging environment, if AWS is confirmed. The scratchboard's layout maps to a static Vite build on S3/CloudFront, a FastAPI container on ECS, and RDS PostgreSQL. Run Alembic as a deployment step before starting the new API version. Configure authentication and authorization before hosting the app for a shared lab. An email worker can be provisioned when notifications are implemented.
