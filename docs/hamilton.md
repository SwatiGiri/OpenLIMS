# Hamilton simulation in OpenLIMS

This integration tests record exchange with synthetic samples. The Python simulator and agent are separate processes. Neither has database credentials or instrument control capabilities. The worklist manifest and CSV layout are OpenLIMS fixtures. Compatibility with a particular installed VENUS method is unverified.

## Start a disposable workspace

Run `docker compose up --build` in the repository root. The migration service applies revision 0011, and Compose starts the API and both workers. For an existing native Mac installation, the repository's restart-local.command upgrades the database and restarts the API and both workers. Back up existing records before upgrading. The application and workers must use the same database. Keep the API signing master stable across restarts.

1. As a lab user, open **Instruments** and register a synthetic instrument such as SIM-01 with type **Liquid handler** and calibration dates covering today.
2. As an admin, open **Instrument runs → Sources**, select that instrument and register a source. Save the numeric ID and one-time key outside the repository. **Rotate key** invalidates the previous key immediately. **Disable** blocks new submissions and sends unprocessed reports to review.
3. In **Workflows → New workflow**, open the JSON editor and publish [workflow.json](../simulators/hamilton/workflow.json). Its protocol label is Synthetic v1. In **Edit requirements**, admins can change the protocol and routing for a new version. Blank routing holds the result for manual review. Only distinct non-terminal next steps are eligible.
4. As a lab user, register 96 synthetic records and assign **Hamilton simulation**. In **Worklist**, filter to **Awaiting instrument report**, select the rows, and create a batch. Batch creation needs at least two records at the same workflow version and step.
5. Open **Instrument runs → New worklist**. Choose the batch, review the selected IDs, choose the connection and enter two new plate IDs. Confirm the displayed routes and create the worklist. Each worklist accepts 1–96 members. The preview assigns wells by ascending internal sample ID, row by row. This is a planning view, not evidence of a physical transfer.
6. Use the commands below from the repository root with Python 3.12. Replace the numeric examples with the source and worklist IDs shown in your workspace.

## Browser simulator

In a running local simulation workspace, select **Instrument runs → Open Hamilton simulator**. Select **Refresh** to retrieve new pending worklists. Confirm the worklist number and plate IDs. Click any occupied wells to mark failures, or leave all wells passed. Use **Run simulation → Send to OpenLIMS**. **Simulate abort** sends no sample results. The preview does not claim a worklist. Confirmation claims it once, submits signed events, and polls OpenLIMS for the final status. The browser never receives the signing credential. Reopen recent submissions to check results or retry an interrupted delivery.

For a new installation, start the loopback simulator service once with the same source environment as the agent below, using `python3 -m simulators.hamilton.web "$HOME/.openlims-web-sim" --workspace http://127.0.0.1:5173` from the repository root. Set the workspace argument to the local UI origin. The service uses the connector's HTTP client and a private SQLite delivery journal. No separate file watcher is needed for browser submissions. Open http://127.0.0.1:5176/ or enable the link by setting VITE_LOCAL_SIMULATOR=1 at frontend startup or build time. Only use a disposable local source. Anyone with local access to the simulator can submit results for that source.

## Optional file relay demo

In a zsh terminal, enter the source credential at the hidden prompt. Use a dedicated private directory per server and source. The relay defaults to the loopback API on port 8000. Set OPENLIMS_URL to the HTTPS origin for a separate test server.

```sh
export SOURCE_ID=1
read -rs 'SOURCE_SECRET?Source key: '
export SOURCE_SECRET
python3 connectors/hamilton/agent.py "$HOME/.openlims-sim" --claim 1
```

In a second terminal, run the simulator when the relay prints the manifest path.

```sh
python3 simulators/hamilton/simulate.py "$HOME/.openlims-sim/WL-1.json" --fail B03 F08 --csv --duplicate
```

The run should show 94 successful records and two exceptions. Select B03 or F08 on the plate. Check **Exceptions**, **Events**, and the corresponding sample history. The demo workflow routes those two records to investigation and 94 to review. The two copies of each notification share an event ID. Each applicable transition emits one existing sample.step_changed event. To observe delivery, enable a verified outbound subscription before the test.

Record an exception resolution, then use the sample workflow to return approved records to the original step. Create a new worklist for the two eligible records with new plate IDs. Stop the relay with Ctrl+C and restart with the new worklist ID. Do not reuse a completed run ID. A cancelled worklist only closes the OpenLIMS record.

### Additional scenarios

- Use a fresh worklist for each scenario. The simulator accepts `--sequence started,paused,resumed,completed`, `--sequence started,aborted`, `--missing A02`, `--mismatch` and `--seconds 2`. To submit separate lifecycle events, reuse the same `--run` identifier across invocations.
- Stop the relay, generate reports, then start it without a claim argument. It imports files atomically from incoming, archives originals, persists a SQLite queue and retries network failures. Use `--once` for one pass. Malformed simulator CSV files go to rejected. Permanent HTTP rejections remain in queue.db with state rejected. Keep the local directory private and clean up synthetic reports after testing.
- A changed sample revision, missing result or invalid inventory holds the affected result. Duplicate wells, unmatched identities or changed calibration hold the report. Inspect a held report before cancelling an outstanding worklist. Resolving an exception documents the decision without changing sample state. An authorized operator can subsequently use the standard workflow.
- The dashboard shows the latest 100 jobs, events and history entries, plus up to 500 exceptions with open cases first. Refresh after processing before building a new worklist.

## Interface and operations

The [event schema](../contracts/instrument-events/v1.json) is generated from the backend contract. The simulator emits JSON or a fictional two-line CSV header with a JSON metadata field and item rows. The relay translates CSV into JSON. The server keeps the original HTTP body and its SHA-256 digest. The original CSV stays with the relay.

Machine paths under `/api/inbound/v1` require X-Source, X-Timestamp and X-Signature. The signature is hexadecimal HMAC-SHA256 with the displayed credential as UTF-8 text over the Unix timestamp, uppercase method, absolute path and exact body, separated by newlines. Requests have a five-minute clock window and a 256 KiB limit. No session cookie is needed.

| Request | Purpose |
|---|---|
| POST /heartbeat | Record source connectivity |
| GET /worklists | List pending IDs for the source |
| POST /worklists/{id}/claim | Reserve a pending worklist |
| GET /worklists/{id} | Retrieve the authorized manifest |
| POST /events | Persist a signed report and return 202 |
| GET /events/{event_id} | Read the asynchronous outcome |

The worker locks an inbox record, reconciles the report, and writes results, sample changes, audit entries and outbound notifications in one transaction. Source and event ID identify duplicates. Conflicting reuse returns 409. Out-of-order lifecycle events require review. A failed transaction retries up to five total attempts. Admins can retry technical failures from **Events**. A review decision cannot replay a completed transition.

The CDK configuration adds one inbound Fargate service and forwards worker errors to the existing CloudWatch alarm. It uses the application database role without signing credentials. Apply the migration and updated grants before starting the worker. No cloud storage or retention policy is provisioned for original files. Document retention, access controls, clock synchronization, report mapping and acceptance tests before considering a physical installation.

## Verification

From backend with dependencies installed and a DATABASE_URL configured, run `python -m unittest discover -s tests -p test_inbound.py`. The default tests use an in-memory database and intercept outbound publication. The dedicated CI job sets OPENLIMS_INBOUND_CI=1 against a disposable PostgreSQL database to exercise real publication under the application role. Never run that mode on an active installation.
