import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { predict } from "../site/assets/scenarios.mjs";
import { parseEvidence, compareEvidence } from "../site/assets/evidence.mjs";

const load = name => readFile(new URL(`./fixtures/evidence/synthetic-${name}.json`, import.meta.url), "utf8");
const classical = JSON.parse(await load("classical"));
const hybrid = JSON.parse(await load("hybrid"));
const failed = JSON.parse(await load("failure"));
const base = {
  scenarioId: "tls13-does-not-require-pqc", targetUrl: classical.url, clientMode: "classical",
  minimumTLS: "1.3", frontendHybrid: "unknown", endToEndTLS: true,
};

test("prediction separates protocol version from supported groups", () => {
  for (const [changes, connection, group] of [
    [{}, "accepted", "classical"],
    [{clientMode: "tls12"}, "rejected", "unknown"],
    [{clientMode: "tls12", minimumTLS: "unknown"}, "conditional", "unknown"],
    [{clientMode: "tls12", minimumTLS: "1.2"}, "accepted", "classical"],
    [{clientMode: "only", frontendHybrid: "available"}, "accepted", "hybrid"],
    [{clientMode: "only", frontendHybrid: "unavailable"}, "rejected", "unknown"],
    [{clientMode: "only"}, "conditional", "unknown"],
    [{clientMode: "preferred", frontendHybrid: "available"}, "conditional", "unknown"],
    [{scenarioId: "worker-boundary"}, "unobservable", "unknown"],
    [{scenarioId: "worker-boundary", endToEndTLS: false}, "unobservable", "unknown"],
  ]) {
    const prediction = predict({...base, ...changes});
    assert.equal(prediction.connection, connection, JSON.stringify(changes));
    assert.equal(prediction.group, group, JSON.stringify(changes));
  }
});

test("supported evidence fixtures parse without changing their meaning", async () => {
  for (const name of ["classical", "hybrid", "failure"]) {
    const text = await load(name);
    assert.deepEqual(parseEvidence(text), JSON.parse(text));
  }
});

test("single-group evidence separates the requested and negotiated groups", () => {
  const requestedGroup = "SecP256r1MLKEM768";
  const failure = parseEvidence(JSON.stringify({...failed, requestedGroup}));
  assert.equal(failure.requestedGroup, requestedGroup);
  assert.equal(failure.tls.group, undefined);
  assert.throws(() => parseEvidence(JSON.stringify({...hybrid, requestedGroup})));
  assert.throws(() => parseEvidence(JSON.stringify({...classical, requestedGroup})));
  const value = {...hybrid, requestedGroup, group: requestedGroup, tls: {...hybrid.tls, group: requestedGroup}};
  const evidence = parseEvidence(JSON.stringify(value));
  const conditions = {...base, targetUrl: hybrid.url, scenarioId: hybrid.scenarioId,
    clientMode: "only", frontendHybrid: "available"};
  assert.equal(compareEvidence(conditions, evidence).status, "not-comparable");
});

test("malformed or inconsistent evidence is refused", () => {
  const mutations = [
    value => { value.schemaVersion = 2; },
    value => { value.ok = "true"; },
    value => { value.time = "tomorrow"; },
    value => { value.time = "2026-02-30T12:00:00Z"; },
    value => { value.url = "http://demo.example"; },
    value => { value.url = "https://user:secret@demo.example"; },
    value => { value.url += "#secret"; },
    value => { value.group = "X25519MLKEM768"; },
    value => { value.httpStatus = 500; },
    value => { value.http.inspection.headers.authorization = "secret"; },
    value => { value.http.inspection.query = []; },
    value => { value.http.inspection.instance = "x".repeat(257); },
    value => { value.http.inspection = null; },
    value => { value.tls.certificateValidation = "failed"; },
    value => { value.tool = null; },
  ];
  assert.throws(() => parseEvidence("{"));
  assert.throws(() => parseEvidence(" ".repeat(1048577)));
  for (const mutate of mutations) {
    const value = structuredClone(classical);
    mutate(value);
    assert.throws(() => parseEvidence(JSON.stringify(value)));
  }
});

test("comparison requires the same target, scenario, mode and declared policy", () => {
  assert.equal(compareEvidence(base, classical).status, "match");
  for (const change of [
    {url: classical.url.replace("demo.example", "other.example")},
    {url: classical.url.replace("/api/inspect", "/other")},
    {url: classical.url + "&marker=other"},
    {scenarioId: "compatible-client"},
    {mode: "preferred"},
    {declaredConfig: {source: "user", minTlsVersion: "1.2"}},
  ]) {
    assert.equal(compareEvidence(base, {...classical, ...change}).status, "not-comparable");
  }
});

test("impossible mode, TLS and unsent response combinations are refused", () => {
  for (const [mode, version, group] of [
    ["classical", "TLS 1.2", "X25519"],
    ["preferred", "TLS 1.2", "X25519"],
    ["only", "TLS 1.2", "X25519MLKEM768"],
    ["tls12", "TLS 1.3", "X25519"],
    ["classical", "TLS 1.3", "X25519MLKEM768"],
  ]) {
    const value = structuredClone(classical);
    Object.assign(value, {mode, tlsVersion: version, group});
    Object.assign(value.tls, {version, group});
    assert.throws(() => parseEvidence(JSON.stringify(value)), `${mode}: ${version} / ${group}`);
  }
  const unsent = structuredClone(classical);
  unsent.http.requestState = "not-sent";
  assert.throws(() => parseEvidence(JSON.stringify(unsent)), "a response cannot belong to an unsent request");
});

test("uncertain request transmission cannot confirm a prediction", () => {
  const value = structuredClone(classical);
  value.http.requestState = "unknown";
  const evidence = parseEvidence(JSON.stringify(value));
  assert.equal(compareEvidence(base, evidence).status, "inconclusive");
});

test("application evidence must describe the recorded GET path and permitted query", () => {
  for (const change of [
    {method: "HEAD"},
    {path: "/another-app"},
    {query: {scenario: ["another-scenario"]}},
    {query: {}},
  ]) {
    const value = structuredClone(classical);
    Object.assign(value.http.inspection, change);
    assert.throws(() => parseEvidence(JSON.stringify(value)), "mixed application evidence must be refused");
  }
});

test("application query correlation accepts Go replacement of a split UTF-16 surrogate", () => {
  const value = structuredClone(classical);
  value.url += "&marker=" + encodeURIComponent("a".repeat(255) + "\u{1f600}");
  value.http.inspection.query.marker = ["a".repeat(255) + "\ufffd"];
  assert.doesNotThrow(() => parseEvidence(JSON.stringify(value)));
});

test("unobserved worker TLS never inherits external TLS evidence", () => {
  const conditions = {...base, scenarioId: "worker-boundary"};
  const evidence = {...classical, scenarioId: "worker-boundary"};
  assert.equal(compareEvidence(conditions, evidence).status, "inconclusive");
});

test("failed requests do not prove deliberate PQC refusal", () => {
  const conditions = {...base, scenarioId: failed.scenarioId, targetUrl: failed.url,
    clientMode: "only", frontendHybrid: "unavailable"};
  for (const stage of ["dns", "connect", "certificate", "tls", "http"]) {
    const evidence = {...failed, failure: {stage, message: "Synthetic"}};
    assert.equal(compareEvidence(conditions, evidence).status, "inconclusive");
  }
});

test("hybrid observations compare only against a definite prediction", () => {
  const conditions = {...base, targetUrl: hybrid.url, scenarioId: hybrid.scenarioId,
    clientMode: "only", frontendHybrid: "available"};
  assert.equal(compareEvidence(conditions, hybrid).status, "match");
  assert.equal(compareEvidence({...conditions, frontendHybrid: "unknown"}, hybrid).status, "inconclusive");
  assert.equal(compareEvidence({...conditions, frontendHybrid: "unavailable"}, hybrid).status, "mismatch");
  assert.equal(compareEvidence(base, {...classical, http: {...classical.http, responseValidation: "invalid"}}).status, "inconclusive");
});
