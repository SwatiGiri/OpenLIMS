"""Generate synthetic reports for the local relay. No equipment drivers."""

import argparse
import csv
import json
import os
import time
from datetime import UTC, datetime
from pathlib import Path
from uuid import uuid4


def report(job, run, kind, failed=(), missing=()):
    data = {
        "event_id": str(uuid4()),
        "schema_version": "1.0",
        "event_type": "instrument." + ("error" if kind == "error" else "run." + kind),
        "occurred_at": datetime.now(UTC).isoformat(),
        "instrument_id": job["instrument_id"],
        "protocol": job["protocol"],
        "worklist_id": job["id"],
        "run_id": run,
        "source_plate": job["plates"]["source"],
        "destination_plate": job["plates"]["destination"],
        "operator": "Simulation",
    }
    if kind == "completed":
        data["results"] = [
            {
                "worklist_item_id": i["id"],
                "sample_id": i["accession"],
                "well": i["well"],
                "status": "FAILED" if i["well"] in failed else "SUCCESS",
                "error_message": "Simulated exception" if i["well"] in failed else "",
            }
            for i in job["items"]
            if i["well"] not in missing
        ]
    return data


def main():
    os.umask(0o077)
    p = argparse.ArgumentParser()
    p.add_argument("manifest", type=Path)
    p.add_argument("--fail", nargs="*", default=[])
    p.add_argument("--missing", nargs="*", default=[])
    p.add_argument("--sequence", default="started,completed")
    p.add_argument("--seconds", type=float, default=1)
    p.add_argument("--csv", action="store_true")
    p.add_argument("--duplicate", action="store_true")
    p.add_argument("--mismatch", action="store_true")
    p.add_argument("--run", default="SIM-" + str(uuid4()))
    args = p.parse_args()
    job = json.loads(args.manifest.read_text())
    if job.get("simulation_only") is not True:
        p.error("Requires simulation manifest")
    if set(args.fail + args.missing) - {i["well"] for i in job["items"]}:
        p.error("Unknown simulated well")
    for kind in args.sequence.split(","):
        if kind not in (
            "started",
            "paused",
            "resumed",
            "aborted",
            "failed",
            "completed",
            "error",
        ):
            p.error("Unknown event")
        data = report(job, args.run, kind, args.fail, args.missing)
        if args.mismatch and data.get("results"):
            data["results"][0]["sample_id"] = "UNKNOWN"
        for _ in range(2 if args.duplicate else 1):
            path = (
                args.manifest.parent
                / "incoming"
                / f"{time.time_ns()}-{data['event_id']}.json"
            )
            if kind == "completed" and args.csv:
                path = path.with_suffix(".csv")
                with path.with_suffix(".tmp").open(
                    "w", newline="", encoding="utf-8"
                ) as stream:
                    writer = csv.writer(stream)
                    writer.writerow(
                        [
                            "OpenLIMS-SIM-1",
                            json.dumps(
                                {k: v for k, v in data.items() if k != "results"}
                            ),
                        ]
                    )
                    writer.writerow(["Item", "Barcode", "Well", "Outcome", "Reason"])
                    for row in data["results"]:
                        writer.writerow(
                            [
                                row[k]
                                for k in (
                                    "worklist_item_id",
                                    "sample_id",
                                    "well",
                                    "status",
                                    "error_message",
                                )
                            ]
                        )
            else:
                path.with_suffix(".tmp").write_text(json.dumps(data))
            path.with_suffix(".tmp").replace(path)
            print(args.run, kind, path.name, flush=True)
        time.sleep(args.seconds)


if __name__ == "__main__":
    main()
