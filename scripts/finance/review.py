"""Build a local publication candidate from successful, reviewed state artifacts."""
import argparse
import base64
import gzip
import hashlib
import json
from pathlib import Path

from import_states import SOURCES, encode

PAYMENTS = "colorado-payments.json"


def verified(path):
    data = json.loads(path.read_bytes())
    raw = gzip.decompress(base64.b64decode(data["records"], validate=True))
    if (data["state"] != path.stem or hashlib.sha256(raw).hexdigest() != data["sha256"]
            or len(json.loads(raw)) != data["count"] or not data["count"]):
        raise ValueError("Invalid edition " + path.stem)
    return data


def colorado(folder, edition):
    rows = []
    with gzip.open(folder / "CO-expenditures.ndjson.gz") as stream:
        for line in stream:
            row = json.loads(line)
            if row["day"][:7] in ("2026-10", "2026-11"):
                rows.append(row)
    if not rows:
        raise ValueError("Missing Colorado payment period")
    rows.sort(key=lambda r: (r["day"], r["key"]), reverse=True)
    print("Colorado payment entries", len(rows))
    return {"retrieved": edition["retrieved"], "count": len(rows),
            "records": base64.b64encode(gzip.compress(encode(rows), mtime=0)).decode()}


def publish(files):
    """Write every file in full before replacing any, so a failed write changes nothing."""
    drafts = [(path.with_name(path.name + ".tmp"), path) for path in files]
    try:
        for draft, path in drafts:
            draft.write_bytes(files[path] + b"\n")
        for draft, path in drafts:
            draft.replace(path)
    finally:
        for draft, _ in drafts:
            draft.unlink(missing_ok=True)


def review(folder, destination):
    """Merge reviewed states. Colorado's payments go beside the destination, in PAYMENTS."""
    result = json.loads(destination.read_bytes()) if destination.exists() else {}
    result.pop("payments", None)  # Older editions kept the payments in this file.
    files = {}
    for code in sorted(SOURCES):
        source = folder / (code + ".json")
        if source.exists():
            result[code] = verified(source)
            print(code, result[code]["count"])
            if code == "CO":
                payments = colorado(folder, result[code])
                # Small enough for the linter to check, so it is laid out the way the linter wants.
                files[destination.with_name(PAYMENTS)] = json.dumps(payments, indent=2, sort_keys=True).encode()
    if not result:
        raise ValueError("No verified editions")
    files[destination] = encode(result)
    publish(files)


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("folder", type=Path)
    cli.add_argument("destination", type=Path)
    args = cli.parse_args()
    review(args.folder, args.destination)
