# OpenLIMS outbound webhooks

## Connect a receiver

1. Start the workspace with `docker compose up --build`. Compose runs migrations through 0010 and starts the API and worker. For a manual installation, set the same random `OPENLIMS_WEBHOOK_KEY` (at least 32 characters, generated from 32 random bytes or more) for both processes. Run `alembic upgrade head` as the owner and apply the runtime grants in `app.initialize_staging` for AWS. Run `python -m app.integrations.worker` from the backend directory alongside the API.
2. Sign in as an administrator. Open **Integrations → Add endpoint**. Enter a unique name, HTTPS URL and at least one event. Use an approved public DNS hostname with IPv4 connectivity on port 443. Credentials, query strings, fragments, private IPs and HTTP redirects are unsupported. The worker checks every IPv4 answer and connects to a validated address with certificate verification against the original hostname.
3. New endpoints start disabled. Copy the one-time `whsec_` value into the receiving application's secret store. Use only synthetic data while validating an integration. Never put secrets in URL paths. URLs and settings appear in the configuration log.
4. Choose **Send test**. The selected receiver gets a signed `webhook.test` with `data.synthetic=true`, regardless of filters. A queued test can still fail. Open **Delivery history** to confirm a 2xx response and inspect the attempt record. Confirm the intended application received and verified the test before choosing **Enable**.
5. Register a synthetic sample, assign an active workflow, then move it to a new step. Confirm the event IDs and revisions at the receiver. Test a transient outage and verify repeated delivery produces only one downstream change.

## Subscription rules

Event types are exact. A workflow code or sample type filter applies to every selected event. Both must match when configured. A missing property fails that filter. For example, registrations have no workflow code, and batch and workflow events have no sample type. Use distinct receiver paths for independent sets of filters. Endpoint URLs are immutable to prevent moving queued data to another destination.

| Event | Data |
| --- | --- |
| `sample.registered` | Sample ID, accession, sample and container types. One event per successful single or imported sample. |
| `sample.workflow_assigned` | Sample fields, workflow ID, code and version, run ID, revision, previous step (null), current step and status |
| `sample.step_changed` | Same fields at each transition, including terminal transitions |
| `sample.completed`, `sample.failed` | Additional event with its own ID at the terminal revision |
| `workflow.published`, `workflow.version_published` | Workflow ID, code, version, name, active flag and initial step. Requirements changes publish a version too. |
| `workflow.activated`, `workflow.deactivated` | Workflow code and active flag, once for the entire code across versions |
| `batch.created` | Batch ID, name, workflow ID, code and version, starting step, sample count and member IDs |

Batches have fixed membership. A sample can appear in multiple batches and progress independently. There is no batch completion event. Drafts, simulations, previews and seed scripts do not generate messages. Notes, measurements and staff identities are excluded. Accessions, names and membership can still be sensitive. Review data sharing and retention before using live data.

## Example payload

```json
{
  "id": "0e80ab44-bc7a-48fe-ad94-030156055c68",
  "type": "sample.step_changed",
  "source": "openlims",
  "specversion": "1.0",
  "schema_version": "1.0",
  "subject": "samples/125",
  "time": "2026-12-20T18:30:00+00:00",
  "data": {
    "sample_id": 125,
    "accession": "OL-1005",
    "sample_type": "blood",
    "container_type": "tube",
    "workflow_id": 12,
    "workflow_code": "sample-intake",
    "workflow_version": 2,
    "run_id": 456,
    "revision": 2,
    "previous_step": "intake",
    "current_step": "review",
    "status": "in-progress"
  }
}
```

## Receiver contract

Use a Standard Webhooks verifier with the endpoint secret, unmodified request bytes and case-insensitive HTTP headers. Reject invalid signatures and stale timestamps. The signed input is the webhook ID, Unix timestamp in seconds and raw body separated by periods. Each space-separated `v1,` signature is a base64 HMAC-SHA256 digest. During the 24 hours following rotation the worker signs with the new and immediately previous keys. Rotating again ends the older overlap.

Example verification for a Python HTTP framework with case-insensitive headers follows. Treat missing or malformed fields and verification errors as unauthorized requests.

```python
import base64
import hmac
import json
import time

def verify(headers, raw_body, secret):
    event_id = headers["webhook-id"]
    stamp = headers["webhook-timestamp"]
    if abs(time.time() - int(stamp)) > 300:
        raise ValueError("Stale request")
    key = base64.b64decode(secret.removeprefix("whsec_"), validate=True)
    message = f"{event_id}.{stamp}.".encode() + raw_body
    expected = b"v1," + base64.b64encode(hmac.digest(key, message, "sha256"))
    if not any(hmac.compare_digest(expected, sig.encode())
               for sig in headers["webhook-signature"].split()):
        raise ValueError("Bad signature")
    event = json.loads(raw_body)
    if event["id"] != event_id:
        raise ValueError("Event ID mismatch")
    return event
```

Acknowledge with 2xx after durable acceptance. Store the event ID under a unique constraint alongside the downstream update or inbox insert. Return 2xx for a duplicate already accepted. Retries keep the ID and snapshot and refresh the signature timestamp. Multiple workers can deliver out of order. For workflow definitions and availability, track the highest revision per workflow code to prevent stale availability updates. Revisions can have gaps. Use run ID and revision to protect current-state views. A terminal transition and its outcome share a revision and have separate event IDs. Subscribe to one of these if either would trigger the same downstream action.

## Delivery and operations

OpenLIMS inserts event snapshots and matching delivery rows in the business transaction. Subscriptions are evaluated at publication time. Workers claim deliveries with row locks and two-minute leases, release the locks, then send HTTPS requests. An expired lease can produce another attempt. Only the current lease holder can record the result. The worker uses four threads and eight-second socket timeouts and a 25-second total deadline per attempt.

- HTTP 408, 429, 5xx and network errors retry with jitter. The default eight total attempts use delays of 30 seconds, 2 minutes, 10 minutes, 30 minutes, 2 hours, 6 hours and 12 hours. A valid Retry-After can extend a delay up to 24 hours. Other non-2xx responses and blocked destinations fail immediately.
- Choose **Failed** or **Retrying** in delivery history. Inspect the response code and sanitized error. Fix the receiver before selecting **Retry now**. This resets the attempt budget and preserves the snapshot, ID and previous history. Successful deliveries to other subscribers are unaffected.
- Disabling pauses queued deliveries and excludes new events. In-flight requests can finish. Re-enabling resumes outstanding deliveries. Editing filters affects future routing only. Reduce the attempt limit cautiously because the worker reads it on each claim.
- Inspect the latest 100 configuration actions in **View configuration history**. The database retains all snapshots, including events with no recipient, attempts and audit records until separately archived or purged. Define a retention policy and monitor storage before production use.
- AWS runs a separate Fargate service with the same backend image. Keep the environment signing master in Secrets Manager stable across redeployments and restores. Replacing it invalidates all receiver secrets. Preserve the local Compose key volume with database backups. Disable outbound processing before restoring production data in another environment.
- The CloudWatch alarm tracks dead letters and worker errors. Subscribe the approved operations destination to the stack's **WebhookAlertTopic** SNS output. No recipient is provisioned automatically. Check ECS task health and oldest pending delivery separately if deliveries stall.
- For an isolated database test run, follow the verification workflow with `OPENLIMS_WEBHOOK_CI=1`, the demo API and no active delivery worker. These tests simulate outbound responses. Never run the suite against a shared queue.
