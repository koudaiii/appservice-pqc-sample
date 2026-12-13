#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
tmp="$(mktemp -d)"
cleanup() {
  find "$tmp" -type f -delete
  find "$tmp" -depth -type d -exec rmdir {} \;
}
trap cleanup EXIT
cp tests/fake-lab-tools.py "$tmp/go"
cp tests/fake-openssl.sh "$tmp/openssl"
chmod +x "$tmp/go" "$tmp/openssl"
export GO="$tmp/go" OPENSSL="$tmp/openssl" FIXTURE_DIR="$PWD/tests/fixtures/evidence"
pass=0
check() {
  local name="$1" expected="$2" directory="$3" rc=0
  shift 3
  bash scripts/e2e.sh --output-dir "$tmp/$directory" "$@" >"$tmp/output" 2>&1 || rc=$?
  if [[ "$rc" != "$expected" ]]; then
    printf 'FAIL %s: expected %s got %s\n' "$name" "$expected" "$rc"
    cat "$tmp/output"
    exit 1
  fi
  printf 'ok %s\n' "$name"
  pass=$((pass + 1))
}
check "complete observations include classical TLS, not an enforcement failure" 0 complete --url https://pq.example
python3 - "$tmp/complete/summary.json" <<'PY'
import json, sys
data = json.load(open(sys.argv[1]))
assert data["status"] == "complete"
assert data["classicalTLS13RefutesPQCRequirement"] is True
assert len(data["observations"]) == 3
PY
FAKE_PROBE=only-unavailable check "failed only probe is inconclusive, never proof of unavailability" 1 unavailable --url https://pq.example
python3 - "$tmp/unavailable/summary.json" <<'PY'
import json, sys
data = json.load(open(sys.argv[1]))
assert data["status"] == "inconclusive"
assert data["observations"][0]["outcome"] == "inconclusive"
PY
FAKE_PROBE=bad-body check "non-inspector response cannot complete a run" 1 bad-body --url https://pq.example
FAKE_PROBE=tool-error check "missing client results cannot complete a run" 1 tool-error --url https://pq.example
check "TLS 1.2 policy mismatch remains an error" 1 policy --url https://legacy.example
python3 - "$tmp/policy/summary.json" <<'PY'
import json, sys
data = json.load(open(sys.argv[1]))
assert data["tlsPolicyVerified"] is False
PY
check "no implicit public target" 2 no-target
check "HTTP origin is refused" 2 http --url http://pq.example
check "existing results never overwritten" 2 complete --url https://pq.example
for reason in local-config timeout handshake; do
  FAKE_TLS12_FAILURE="$reason" check "ambiguous OpenSSL failure ($reason) cannot verify policy" 1 "ambiguous-$reason" --url https://pq.example
  python3 - "$tmp/ambiguous-$reason/summary.json" <<'PY'
import json, sys
data = json.load(open(sys.argv[1]))
assert data["tlsPolicyVerified"] is False
assert data["status"] == "inconclusive"
PY
done
relative="$(python3 - "$tmp/relative" <<'PY'
import os, sys
print(os.path.relpath(sys.argv[1]))
PY
)"
bash scripts/e2e.sh --output-dir "$relative" --url https://pq.example >"$tmp/output" 2>&1 || {
  echo "FAIL relative output directory must survive Go -C"
  cat "$tmp/output"
  exit 1
}
[[ -s "$tmp/relative/only.json" && -s "$tmp/relative/summary.json" ]]
echo "ok relative output directory survives Go -C"
pass=$((pass + 1))
printf '%s passed\n' "$pass"
