import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { rmdirSync } from "node:fs";
import { basename, dirname } from "node:path";
import test from "node:test";
import { buildCommands } from "../site/assets/commands.mjs";

const base = {
  origin: "https://demo.example", scenarioId: "tls13-does-not-require-pqc",
  clientMode: "classical", minimumTLS: "1.3",
};

for (const [clientMode, protocol, groups] of [
  ["only", "-tls1_3", "X25519MLKEM768"],
  ["preferred", "-tls1_3", null],
  ["classical", "-tls1_3", "X25519:prime256v1:secp384r1"],
  ["tls12", "-tls1_2", null],
]) {
  test(`commands preserve ${clientMode} TLS and capture conditions`, () => {
    const {tls, http, go} = buildCommands({...base, clientMode});
    assert.match(tls, /^openssl s_client /);
    assert.ok(tls.includes("-connect 'demo.example:443'"));
    assert.ok(tls.includes("-servername 'demo.example'"));
    assert.ok(tls.includes("-verify_hostname 'demo.example'"));
    assert.ok(tls.includes("-verify_return_error"));
    assert.ok(tls.includes(protocol));
    if (groups) assert.ok(tls.includes(`-groups '${groups}'`));
    else assert.doesNotMatch(tls, /-groups/);
    assert.match(tls, /<\/dev\/null$/);
    assert.match(http, /^curl --silent --show-error --max-time 20/m);
    assert.ok(http.includes("--write-out 'HTTP %{http_code}\\n'"));
    assert.ok(http.includes("'https://demo.example/api/inspect?scenario=tls13-does-not-require-pqc'"));
    assert.doesNotMatch(http, /--insecure|--curves|--tls/);
    assert.ok(go.includes(`-mode '${clientMode}'`));
    assert.ok(go.includes("-scenario 'tls13-does-not-require-pqc' -declared-min-tls '1.3'"));
  });
}

test("curl and Go use new dated directories under /tmp even within the same second", (t) => {
  const stubs = `
date() { printf '%s\\n' 20261225-135203; }
capture_output() {
  while [ "$#" -gt 1 ]; do
    case "$1" in
      --output|-output) printf '%s\\n' "$2"; return ;;
    esac
    shift
  done
  return 1
}
curl() { capture_output "$@"; }
go() { capture_output "$@"; }
`;
  const dirs = new Set();
  t.after(() => {
    for (const dir of dirs) rmdirSync(dir);
  });
  const {http, go} = buildCommands(base);
  for (const [command, filename] of [[http, "observed.json"], [go, "evidence.json"]]) {
    for (let run = 0; run < 2; run++) {
      const result = spawnSync("bash", ["-c", stubs + command], {encoding: "utf8", timeout: 5000});
      assert.ifError(result.error);
      assert.equal(result.status, 0, result.stderr);
      const [notice, output] = result.stdout.trimEnd().split("\n");
      assert.match(output ?? notice, /^\/tmp\/appservice-pqc-20261225-135203-[a-zA-Z0-9]{6}\/[^/]+$/);
      const dir = dirname(output);
      assert.ok(!dirs.has(dir), `Reused output directory: ${dir}`);
      dirs.add(dir);
      assert.equal(basename(output), filename);
      assert.equal(notice, `Output directory: ${dir}`);
    }
  }
});

test("both Go group probes run and record separately even if the first fails", (t) => {
  const {goHybrid} = buildCommands({...base, origin: "https://o'brien.example:8443", clientMode: "tls12",
    scenarioId: "minimum-tls-version", minimumTLS: "unknown"});
  const stub = `go() { printf '%s\\n' "$*"; return 1; }\n`;
  const run = spawnSync("bash", ["-ec", stub + goHybrid], {encoding: "utf8", timeout: 5000});
  assert.ifError(run.error);
  const [notice, ...commands] = run.stdout.trimEnd().split("\n");
  const dir = notice.match(/^Output directory: (\/tmp\/appservice-pqc-\d{8}-\d{6}-\w{6})$/)?.[1];
  assert.ok(dir, notice);
  t.after(() => rmdirSync(dir));
  assert.equal(run.status, 1, run.stderr);
  assert.deepEqual(commands, ["SecP256r1MLKEM768", "SecP384r1MLKEM1024"].map(group =>
    `-C clients/go run . -url https://o'brien.example:8443/api/inspect?scenario=compatible-client -mode only -group ${group} -scenario compatible-client -declared-min-tls unknown -marker pqc-demo -output ${dir}/${group}.json`));
});

test("custom ports and scenario changes reach each command", () => {
  const {tls, http, go} = buildCommands({...base, origin: "https://demo.example:8443/", scenarioId: "client-requires-pqc"});
  assert.ok(tls.includes("-connect 'demo.example:8443'"));
  assert.ok(tls.includes("-verify_hostname 'demo.example'"));
  for (const command of [http, go]) {
    assert.ok(command.includes("'https://demo.example:8443/api/inspect?scenario=client-requires-pqc'"));
  }
});

test("IP literals verify certificate IP identities without DNS SNI", () => {
  for (const [origin, address, identity] of [
    ["https://127.0.0.1:8443", "127.0.0.1:8443", "127.0.0.1"],
    ["https://[::1]:8443", "[::1]:8443", "::1"],
  ]) {
    const {tls} = buildCommands({...base, origin});
    assert.ok(tls.includes(`-connect '${address}'`));
    assert.ok(tls.includes(`-verify_ip '${identity}'`));
    assert.doesNotMatch(tls, /-servername|-verify_hostname/);
  }
});

test("origins containing apostrophes stay shell quoted", () => {
  const {tls, http, go} = buildCommands({...base, origin: "https://o'brien.example"});
  assert.ok(tls.includes("-connect 'o'\\''brien.example:443'"));
  for (const command of [http, go]) {
    assert.ok(command.includes("'https://o'\\''brien.example/api/inspect?scenario=tls13-does-not-require-pqc'"));
  }
});

test("server policy changes affect declared Go conditions, not client TLS flags", () => {
  const before = buildCommands(base);
  for (const minimumTLS of ["1.2", "unknown"]) {
    const after = buildCommands({...base, minimumTLS});
    assert.equal(after.tls, before.tls);
    assert.equal(after.http, before.http);
    assert.ok(after.go.includes(`-declared-min-tls '${minimumTLS}'`));
  }
});

test("unsupported origins and conditions do not produce commands", () => {
  for (const origin of ["", "http://demo.example", "https://user:secret@demo.example", "https://demo.example/path", "https://demo.example/?token=x", "https://demo.example/#fragment"]) {
    assert.throws(() => buildCommands({...base, origin}), origin);
  }
  for (const change of [{clientMode: "other"}, {minimumTLS: "2.0"}, {scenarioId: "other"}]) {
    assert.throws(() => buildCommands({...base, ...change}));
  }
});
