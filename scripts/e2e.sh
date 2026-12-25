#!/usr/bin/env bash
set -euo pipefail
umask 077
URL=""
OUTPUT=""
MIN_TLS="1.3"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --url) [[ $# -ge 2 ]] || exit 2; URL="$2"; shift 2 ;;
    --output-dir) [[ $# -ge 2 ]] || exit 2; OUTPUT="$2"; shift 2 ;;
    --min-tls) [[ $# -ge 2 ]] || exit 2; MIN_TLS="$2"; shift 2 ;;
    *) echo "Usage: bash scripts/e2e.sh --url <authorized-https-origin> --output-dir <new-dir> [--min-tls 1.2|1.3]" >&2; exit 2 ;;
  esac
done
if [[ -z "$URL" || -z "$OUTPUT" || ( "$MIN_TLS" != "1.2" && "$MIN_TLS" != "1.3" ) ]]; then
  echo "An explicit authorized origin, new output directory and valid minimum TLS are required." >&2
  exit 2
fi
GO="${GO:-go}"
OPENSSL="${OPENSSL:-openssl}"
for tool in "$GO" "$OPENSSL" python3; do
  command -v "$tool" >/dev/null || { echo "Missing required tool: $tool" >&2; exit 2; }
done
ORIGIN="$(python3 - "$URL" <<'PY'
import sys, urllib.parse
try:
    u = urllib.parse.urlsplit(sys.argv[1])
    assert u.scheme == "https" and u.hostname and not u.username and not u.password
    assert u.path in ("", "/") and not u.query and not u.fragment
    assert not any(c.isspace() for c in u.netloc)
    if u.port is not None:
        assert u.port == 443
    print("https://" + u.netloc)
except (AssertionError, ValueError):
    sys.exit(2)
PY
)" || { echo "Provide an HTTPS origin on port 443, without a path, query or credentials." >&2; exit 2; }
if ! mkdir -m 700 -- "$OUTPUT"; then
  echo "Output directory must not already exist." >&2
  exit 2
fi
OUTPUT="$(cd "$OUTPUT" && pwd)"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
for mode in only preferred classical; do
  scenario="compatible-client"
  [[ "$mode" != "classical" ]] || scenario="tls13-does-not-require-pqc"
  "$GO" -C "$ROOT/clients/go" run . -url "$ORIGIN/api/inspect?scenario=$scenario" \
    -mode "$mode" -scenario "$scenario" -declared-min-tls "$MIN_TLS" -marker pqc-demo \
    -output "$OUTPUT/$mode.json" >"$OUTPUT/$mode.stdout" 2>"$OUTPUT/$mode.stderr" || true
done
HOST="$(python3 - "$ORIGIN" <<'PY'
import sys, urllib.parse
print(urllib.parse.urlsplit(sys.argv[1]).hostname)
PY
)"
probe_rc=0
OPENSSL="$OPENSSL" bash "$ROOT/scripts/verify-pqc.sh" --host "$HOST" --min-tls "$MIN_TLS" --json \
  >"$OUTPUT/tls-probe.jsonl" 2>"$OUTPUT/tls-probe.stderr" || probe_rc=$?
python3 - "$OUTPUT" "$ORIGIN" "$MIN_TLS" "$probe_rc" <<'PY'
from datetime import datetime, timezone
from pathlib import Path
import json, sys
directory, origin, minimum, probe_rc = Path(sys.argv[1]), sys.argv[2], sys.argv[3], int(sys.argv[4])
observations, values = [], {}
missing = False
for mode in ("only", "preferred", "classical"):
    try:
        value = json.loads((directory / f"{mode}.json").read_text())
        values[mode] = value
        observed = (value.get("ok") is True and value.get("tls", {}).get("handshake") == "succeeded"
                    and value["tls"].get("certificateValidation") == "passed"
                    and value.get("http", {}).get("responseValidation") == "valid"
                    and value["http"].get("status") == 200)
        observations.append({"mode": mode, "outcome": "observed" if observed else "inconclusive",
                             "group": value.get("group"), "failure": value.get("failure")})
    except (OSError, ValueError, TypeError, KeyError):
        missing = True
        observations.append({"mode": mode, "outcome": "error", "reason": "No valid client evidence"})
try:
    checks = json.loads((directory / "tls-probe.jsonl").read_text().splitlines()[0])["checks"]
except (OSError, ValueError, IndexError, KeyError):
    checks = []
check_name = "TLS 1.2 rejected" if minimum == "1.3" else "TLS 1.2 accepted"
positive = any(item["outcome"] == "observed" for item in observations)
policy = positive and any(item.get("check") == check_name and item.get("result") == "PASS" for item in checks)
classical = values.get("classical", {})
refuted = (observations[2]["outcome"] == "observed" and classical.get("tlsVersion") == "TLS 1.3"
           and classical.get("group") in ("X25519", "CurveP256"))
complete = not missing and policy and probe_rc == 0 and all(item["outcome"] == "observed" for item in observations)
summary = {"time": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
           "targetOrigin": origin, "declaredMinTLS": minimum, "configurationSource": "user",
           "status": "complete" if complete else "error" if missing else "inconclusive",
           "tlsPolicyVerified": policy, "classicalTLS13RefutesPQCRequirement": refuted,
           "observations": observations, "workerKeyExchange": "unobservable"}
(directory / "summary.json").write_text(json.dumps(summary, indent=2) + "\n")
print(f'{summary["status"]}: {directory / "summary.json"}')
sys.exit(2 if probe_rc == 2 else 0 if complete else 1)
PY
