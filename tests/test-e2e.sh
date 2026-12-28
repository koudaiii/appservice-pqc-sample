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
cp tests/fake-lab-tools.py "$tmp/curl"
cp tests/fake-azure.py "$tmp/az"
cp tests/fake-openssl.sh "$tmp/openssl"
chmod +x "$tmp/go" "$tmp/curl" "$tmp/az" "$tmp/openssl"
unset AZURE_SUBSCRIPTION_ID AZURE_RESOURCE_GROUP AZURE_WEBAPP_NAME PQC_URL PQC_MIN_TLS PQC_OUTPUT_DIR
export GO="$tmp/go" CURL="$tmp/curl" AZ="$tmp/az" OPENSSL="$tmp/openssl"
export FIXTURE_DIR="$PWD/tests/fixtures/evidence" SCRIPT_AZ_LOG="$tmp/azure.log"
pass=0
check() {
  local name="$1" expected="$2" directory="$3" rc=0
  shift 3
  bash scripts/e2e.sh --output-dir "$tmp/$directory" "$@" >"$tmp/output" 2>"$tmp/stderr" || rc=$?
  if [[ "$rc" != "$expected" ]]; then
    printf 'FAIL %s: expected %s got %s\n' "$name" "$expected" "$rc"
    cat "$tmp/output" "$tmp/stderr"
    exit 1
  fi
  printf 'ok %s\n' "$name"
  pass=$((pass + 1))
}
expect_output() {
  if ! grep -Fxq -- "$1" "$tmp/output"; then
    printf 'FAIL expected output: %s\n' "$1"
    cat "$tmp/output"
    exit 1
  fi
}
expect_check() {
  local row
  row="$(printf '  %s  %-40s %s' "$1" "$2" "${3:-}")"
  if ! grep -Fq -- "$row" "$tmp/output"; then
    printf 'FAIL expected check: %s\n' "$row"
    cat "$tmp/output"
    exit 1
  fi
}
check "complete observations include classical TLS, not an enforcement failure" 0 complete --url https://pq.example
expect_check PASS 'OpenSSL PQ hybrid (X25519MLKEM768)' 'TLSv1.3 / X25519MLKEM768'
expect_check PASS 'OpenSSL server certificate' 'verify return code 0'
for group in SecP256r1MLKEM768 SecP384r1MLKEM1024; do
  expect_check INFO "OpenSSL PQ hybrid ($group)" 'peer protocol_version alert (before ServerHello); certificate not reached'
  expect_check INFO "Go only ($group)" 'peer protocol_version alert; certificate not reached; HTTP not sent'
done
expect_check INFO 'OpenSSL classical groups only (TLS 1.3)' 'accepted; TLSv1.3 / X25519 (certificate verified)'
expect_check PASS 'TLS 1.2 policy' 'default minimum TLS 1.3; TLS 1.2 rejected (peer protocol_version alert)'
expect_check SKIP 'OpenSSL downgrade sentinel (TLS 1.2)'
expect_check PASS 'Go only (X25519MLKEM768)' 'TLS 1.3 / X25519MLKEM768; certificate verified; HTTP 200 (inspector verified)'
expect_check PASS 'Go preferred' 'TLS 1.3 / X25519MLKEM768; certificate verified; HTTP 200 (inspector verified)'
expect_check PASS 'Go classical' 'TLS 1.3 / X25519; certificate verified; HTTP 200 (inspector verified)'
expect_output '== HTTP observations (separate connection; TLS group not measured)'
expect_check PASS 'curl /api/inspect' 'HTTP 200 (inspector verified)'
expect_check SKIP Cleanup 'not run (E2E is read-only)'
python3 - "$tmp/output" <<'PY'
import re, sys
output = open(sys.argv[1]).read().splitlines()
assert re.fullmatch(r"UTC start: \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z", output[0])
assert output[1].startswith("OpenSSL version: OpenSSL 3.5.4 ")
assert output[3] == "== pq.example:443"
assert output[-1] == "RESULT: PASS"
assert not any("summary.json" in line for line in output)
PY
[[ -s "$tmp/complete/only.json" && ! -e "$tmp/complete/summary.json" ]]
mkdir "$tmp/json-mode"
TMPDIR="$tmp/json-mode" bash scripts/e2e.sh --url https://pq.example -o json >"$tmp/output" 2>"$tmp/stderr" || {
  cat "$tmp/output" "$tmp/stderr"
  exit 1
}
[[ -z "$(ls -A "$tmp/json-mode")" ]]
python3 - "$tmp/output" <<'PY'
import json, sys
data = json.load(open(sys.argv[1]))
assert data["status"] == "complete"
assert data["cleanup"] == "not-run" and data["failedChecks"] == []
assert data["opensslVersion"].startswith("OpenSSL 3.5.4 ")
assert data["classicalTLS13RefutesPQCRequirement"] is True
assert len(data["observations"]) == 3
assert data["curl"]["httpStatus"] == 200 and data["curl"]["outcome"] == "observed"
groups = data["hybridGroups"]
assert [entry["requestedGroup"] for entry in groups] == [
    "X25519MLKEM768", "SecP256r1MLKEM768", "SecP384r1MLKEM1024"]
assert groups[0]["openssl"]["outcome"] == groups[0]["go"]["outcome"] == "negotiated"
for entry in groups[1:]:
    assert entry["openssl"]["outcome"] == entry["go"]["outcome"] == "peer-protocol-version"
    assert entry["go"]["httpRequestState"] == "not-sent"
PY
echo "ok JSON output is one document and leaves no probe files by default"
pass=$((pass + 1))
[[ ! -e "$SCRIPT_AZ_LOG" ]]
AZURE_RESOURCE_GROUP=rg-env PQC_URL=https://pq.example check "explicit environment URL bypasses Azure" 0 env-url
[[ ! -e "$SCRIPT_AZ_LOG" ]]
FAKE_ALTERNATIVES=accepted check "both tools record newly accepted groups" 0 accepted --url https://pq.example
for group in SecP256r1MLKEM768 SecP384r1MLKEM1024; do
  expect_check PASS "OpenSSL PQ hybrid ($group)" "TLSv1.3 / $group; certificate verified"
  expect_check PASS "Go only ($group)" "TLS 1.3 / $group; certificate verified; HTTP 200 (inspector verified)"
done
FAKE_ALTERNATIVES=local-alert FAKE_PROBE=alternative-timeout \
  check "local alert and timeout do not prove peer rejection; the next group still runs" 1 local-alert --url https://pq.example
expect_check FAIL 'OpenSSL PQ hybrid (SecP256r1MLKEM768)' 'inconclusive (no verified negotiation or peer protocol_version alert)'
expect_check FAIL 'Go only (SecP256r1MLKEM768)' 'connection or certificate not verified; HTTP not sent'
expect_check INFO 'OpenSSL PQ hybrid (SecP384r1MLKEM1024)' 'peer protocol_version alert'
expect_check INFO 'Go only (SecP384r1MLKEM1024)' 'peer protocol_version alert; certificate not reached; HTTP not sent'
[[ "$(grep -c '^  FAIL  ' "$tmp/output")" == 2 && "$(tail -n1 "$tmp/output")" == 'RESULT: FAIL (2)' ]]
check "a received classical alert is reported separately from the Go result" 0 classical-peer --url https://pqonly.example
expect_check INFO 'OpenSSL classical groups only (TLS 1.3)' 'rejected; peer handshake_failure alert (before ServerHello)'
check "an unverified certificate does not prove classical rejection" 1 badcert --url https://badcert.example
expect_check FAIL 'OpenSSL server certificate' 'verify return code 20'
expect_check INFO 'OpenSSL classical groups only (TLS 1.3)' 'inconclusive (no verified connection or peer rejection)'
[[ "$(tail -n1 "$tmp/output")" == 'RESULT: FAIL (1)' ]]
FAKE_CURL_RESPONSE=wrong-body check "curl HTTP 200 without the inspector is incomplete" 1 curl-body --url https://pq.example
expect_check FAIL 'curl /api/inspect' 'HTTP 200 (inspector not verified)'
[[ "$(tail -n1 "$tmp/output")" == 'RESULT: FAIL (1)' ]]
FAKE_CURL_RESPONSE=wrong-body check "failed verification still emits only JSON with --output json" 1 curl-json \
  --url https://pq.example --output json
python3 - "$tmp/output" <<'PY'
import json, sys
data = json.load(open(sys.argv[1]))
assert data["status"] == "inconclusive" and data["failedChecks"] == ["curl HTTP"]
PY
FAKE_PROBE=only-unavailable check "failed only probe is inconclusive, never proof of unavailability" 1 unavailable --url https://pq.example
expect_check PASS 'OpenSSL PQ hybrid (X25519MLKEM768)' 'TLSv1.3 / X25519MLKEM768'
expect_check FAIL 'Go only (X25519MLKEM768)' 'connection or certificate not verified; HTTP not sent'
FAKE_PROBE=bad-body check "non-inspector response cannot complete a run" 1 bad-body --url https://pq.example
expect_check FAIL 'Go only (X25519MLKEM768)' 'TLS 1.3 / X25519MLKEM768; certificate verified; HTTP 200 (inspector not verified)'
expect_check FAIL 'TLS 1.2 policy' 'default minimum TLS 1.3; expected TLS 1.2 rejection;'
FAKE_PROBE=tool-error check "missing client results cannot complete a run" 1 tool-error --url https://pq.example
check "TLS 1.2 policy mismatch remains an error" 1 policy --url https://legacy.example
expect_check FAIL 'TLS 1.2 policy' 'default minimum TLS 1.3; expected TLS 1.2 rejection;'
grep -Eq '^  FAIL  TLS 1\.2 policy +.*TLSv1\.2 / prime256v1' "$tmp/output"
FAKE_VERSION=3.4.0 check "missing OpenSSL results display counted failures" 2 old-openssl --url https://pq.example
expect_check FAIL 'OpenSSL probe'
expect_check FAIL 'OpenSSL PQ hybrid (X25519MLKEM768)' 'no OpenSSL result'
expect_check SKIP 'OpenSSL server certificate' 'no OpenSSL result'
expect_check FAIL 'TLS 1.2 policy' 'default minimum TLS 1.3; expected TLS 1.2 rejection; no OpenSSL result'
[[ "$(grep -c '^  FAIL  ' "$tmp/output")" == 5 && "$(tail -n1 "$tmp/output")" == 'RESULT: FAIL (5)' ]]
SCRIPT_AZ_E2E_GROUPS=none check "no tagged lab means no implicit target; errors stay JSON" 2 no-target -o json
python3 - "$tmp/output" <<'PY'
import json, sys
data = json.load(open(sys.argv[1]))
assert data["status"] == "error" and "--resource-group" in data["error"]
PY
SCRIPT_AZ_E2E_GROUPS=multiple check "multiple tagged labs require an explicit group" 2 many-groups
SCRIPT_AZ_E2E_APPS=multiple check "multiple web apps require an explicit app" 2 many-apps --resource-group rg-cli
[[ ! -e "$tmp/no-target" && ! -e "$tmp/many-groups" && ! -e "$tmp/many-apps" ]]
mkdir "$tmp/auto"
: >"$SCRIPT_AZ_LOG"
TMPDIR="$tmp/auto" bash scripts/e2e.sh >"$tmp/output" 2>"$tmp/stderr" || { cat "$tmp/output" "$tmp/stderr"; exit 1; }
expect_check PASS 'TLS 1.2 policy' 'Azure minimum TLS 1.3; TLS 1.2 rejected (peer protocol_version alert)'
[[ -z "$(ls -A "$tmp/auto")" ]]
[[ "$(tail -n1 "$tmp/output")" == 'RESULT: PASS' ]]
python3 - "$SCRIPT_AZ_LOG" <<'PY'
import json, sys
from pathlib import Path
commands = [json.loads(line)["args"] for line in Path(sys.argv[1]).read_text().splitlines()]
assert [c[:2] for c in commands] == [["account", "show"], ["group", "list"], ["webapp", "list"], ["webapp", "config"]]
PY
echo "ok bare invocation discovers only the tagged lab and leaves no probe files"
pass=$((pass + 1))
SCRIPT_AZ_E2E_MIN=1.2 SCRIPT_AZ_E2E_HOST=pqpref.azurewebsites.net \
  check "Azure minimum TLS 1.2 selects the TLS 1.2 acceptance check" 0 azure-12 --resource-group rg-cli
expect_check PASS 'TLS 1.2 policy' 'Azure minimum TLS 1.2; TLS 1.2 accepted'
expect_check PASS 'OpenSSL downgrade sentinel (TLS 1.2)'
expect_check PASS 'OpenSSL TLS 1.2 static RSA kx'
AZURE_RESOURCE_GROUP=rg-env AZURE_WEBAPP_NAME=demo-app PQC_MIN_TLS=1.3 SCRIPT_AZ_E2E_MIN=1.2 \
  check "Azure environment selects the lab and overrides the configured minimum" 0 env-target
expect_check PASS 'TLS 1.2 policy' 'test minimum TLS 1.3 overrides Azure minimum TLS 1.2; TLS 1.2 rejected (peer protocol_version alert)'
PQC_URL=https://legacy.example PQC_OUTPUT_DIR="$tmp/not-used" PQC_MIN_TLS=1.2 \
  AZURE_SUBSCRIPTION_ID=env-subscription AZURE_RESOURCE_GROUP=rg-env AZURE_WEBAPP_NAME=other-app \
  SCRIPT_AZ_E2E_APPS=multiple SCRIPT_AZ_E2E_MIN=1.2 \
  check "explicit arguments override environment and warnings do not mix with JSON" 0 cli-target \
  --subscription cli-subscription --resource-group rg-cli --app-name demo-app --min-tls 1.3 -o json
grep -q 'Warning: using minimum TLS 1.3' "$tmp/stderr"
python3 - "$tmp" "$SCRIPT_AZ_LOG" "$tmp/output" <<'PY'
import json, sys
from pathlib import Path
root = Path(sys.argv[1])
cli = json.loads(Path(sys.argv[3]).read_text())
assert cli["azure"]["resourceGroup"] == "rg-cli" and cli["azure"]["appName"] == "demo-app"
assert cli["declaredMinTLS"] == "1.3" and cli["configurationSource"] == "user"
assert cli["azure"]["minTlsVersion"] == "1.2" and cli["tlsPolicyVerified"]
assert not (root / "not-used").exists()
commands = [json.loads(line)["args"] for line in Path(sys.argv[2]).read_text().splitlines()]
account = [args for args in commands if args[:2] == ["account", "show"]][-1]
assert account[account.index("--subscription") + 1] == "cli-subscription"
assert sum(args[:2] == ["group", "list"] for args in commands) == 1
PY
check "HTTP origin is refused" 2 http --url http://pq.example
check "existing results never overwritten" 2 complete --url https://pq.example
for reason in local-config timeout handshake; do
  FAKE_TLS12_FAILURE="$reason" check "ambiguous OpenSSL failure ($reason) cannot verify policy" 1 "ambiguous-$reason" --url https://pq.example
  expect_check FAIL 'TLS 1.2 policy' 'default minimum TLS 1.3; expected TLS 1.2 rejection;'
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
[[ -s "$tmp/relative/only.json" && ! -e "$tmp/relative/summary.json" ]]
echo "ok relative output directory survives Go -C"
pass=$((pass + 1))
printf '%s passed\n' "$pass"
