#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
tmp="$(mktemp -d)"
cleanup() { rm -f -- "$tmp/az" "$tmp/record.json"; rmdir -- "$tmp"; }
trap cleanup EXIT
cp tests/fake-lab-tools.py "$tmp/az"
chmod +x "$tmp/az"
export AZ="$tmp/az" FAKE_AZ_RECORD="$tmp/record.json"
bash scripts/deploy-app.sh --resource-group rg-demo --app-name demo-app
python3 - "$FAKE_AZ_RECORD" <<'PY'
import json, os, sys
value = json.load(open(sys.argv[1]))
assert value["files"] == ["backend/app.mjs", "backend/server.mjs"]
assert value["group"] == "rg-demo" and value["app"] == "demo-app"
assert not os.path.exists(value["archive"]), "temporary package was not cleaned up"
print("ok deployment targets and backend-only package")
PY
