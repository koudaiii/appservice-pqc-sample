import { predict, scenarioIds } from "./scenarios.mjs";

const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
const assert = (condition, message = "Invalid evidence") => { if (!condition) throw new Error(message); };
const string = value => typeof value === "string";
const short = value => string(value) && [...value].length <= 256;
const oneOf = (value, choices) => choices.includes(value);
const has = (value, key) => Object.hasOwn(value, key);
const headers = ["host", "accept", "content-type", "x-demo-marker", "x-forwarded-proto", "x-forwarded-port", "x-original-host"];
const defaultHybridGroup = "X25519MLKEM768";
const hybridGroups = [defaultHybridGroup, "SecP256r1MLKEM768", "SecP384r1MLKEM1024"];
function shape(value, required, optional = []) {
  assert(isObject(value));
  assert(required.every(key => has(value, key)));
  assert(Object.keys(value).every(key => required.includes(key) || optional.includes(key)));
}
function timestamp(value) {
  return string(value) && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 19) === value.slice(0, 19);
}
function target(value) {
  assert(string(value));
  const url = new URL(value);
  assert(url.protocol === "https:" && !url.username && !url.password && !url.hash);
  return url.href;
}
function status(value) {
  return Number.isInteger(value) && value >= 100 && value <= 599;
}

export function validateInspection(value) {
  shape(value, ["schemaVersion", "requestId", "receivedAt", "method", "path", "query", "headers", "instance", "tlsObservation"]);
  assert(value.schemaVersion === 1 && string(value.requestId)
    && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value.requestId));
  assert(timestamp(value.receivedAt) && oneOf(value.method, ["GET", "HEAD"]));
  assert(string(value.path) && value.path.startsWith("/") && value.path.length <= 2048);
  assert(short(value.instance) && value.instance.length > 0 && value.tlsObservation === "unavailable-at-worker");
  shape(value.query, [], ["scenario", "marker"]);
  assert(Object.values(value.query).every(items => Array.isArray(items) && items.length <= 16 && items.every(short)));
  shape(value.headers, [], headers);
  assert(Object.values(value.headers).every(short));
  return value;
}

export function parseEvidence(text) {
  assert(string(text) && new TextEncoder().encode(text).length <= 1048576, "Evidence exceeds 1 MiB");
  const value = JSON.parse(text);
  shape(value, ["schemaVersion", "url", "mode", "ok", "time", "scenarioId", "tool", "declaredConfig", "tls", "http"],
    ["requestedGroup", "tlsVersion", "group", "httpStatus", "error", "failure"]);
  assert(value.schemaVersion === 1 && typeof value.ok === "boolean" && timestamp(value.time));
  target(value.url);
  assert(oneOf(value.mode, ["only", "preferred", "classical", "tls12"]) && oneOf(value.scenarioId, ["", ...scenarioIds]));
  if (has(value, "requestedGroup")) assert(value.mode === "only" && oneOf(value.requestedGroup, hybridGroups));
  shape(value.tool, ["name", "version", "goVersion"]);
  assert(value.tool.name === "appservice-pqc-client" && string(value.tool.version) && value.tool.version.length > 0
    && string(value.tool.goVersion) && value.tool.goVersion.length > 0);
  shape(value.declaredConfig, ["source", "minTlsVersion"]);
  assert(value.declaredConfig.source === "user" && oneOf(value.declaredConfig.minTlsVersion, ["1.2", "1.3", "unknown"]));
  shape(value.tls, ["handshake", "certificateValidation"], ["version", "group"]);
  assert(oneOf(value.tls.handshake, ["succeeded", "failed", "not-started"]));
  assert(oneOf(value.tls.certificateValidation, ["passed", "failed", "not-observed"]));
  for (const [legacy, nested] of [["tlsVersion", "version"], ["group", "group"]]) {
    if (has(value, legacy) || has(value.tls, nested)) {
      assert(string(value[legacy]) && value[legacy] === value.tls[nested], "Conflicting TLS fields");
    }
  }
  if (value.tls.handshake === "succeeded") {
    assert(value.tls.certificateValidation === "passed" && string(value.tls.group)
      && oneOf(value.tls.version, ["TLS 1.2", "TLS 1.3"]));
    assert(value.tls.version === (value.mode === "tls12" ? "TLS 1.2" : "TLS 1.3"), "TLS version contradicts mode");
    if (value.mode === "only") assert(value.tls.group === (value.requestedGroup ?? defaultHybridGroup));
    if (value.mode === "classical") assert(oneOf(value.tls.group, ["X25519", "CurveP256"]));
    if (value.mode === "tls12") assert(!oneOf(value.tls.group, hybridGroups));
  }
  shape(value.http, ["requestState", "responseValidation"], ["status", "inspection", "error"]);
  assert(oneOf(value.http.requestState, ["sent", "not-sent", "unknown"]));
  assert(oneOf(value.http.responseValidation, ["valid", "invalid", "not-received"]));
  if (has(value, "httpStatus") || has(value.http, "status")) {
    assert(status(value.httpStatus) && value.httpStatus === value.http.status, "Conflicting HTTP status");
  }
  if (has(value.http, "inspection")) {
    const inspection = validateInspection(value.http.inspection);
    const request = new URL(value.url);
    assert(inspection.method === "GET" && inspection.path === request.pathname, "Application request does not match URL");
    const expected = Object.fromEntries(["scenario", "marker"].filter(key => request.searchParams.has(key))
      .map(key => [key, request.searchParams.getAll(key).slice(0, 16).map(item => item.slice(0, 256).toWellFormed())]));
    assert(Object.keys(inspection.query).length === Object.keys(expected).length
      && Object.entries(expected).every(([key, items]) => Array.isArray(inspection.query[key])
        && inspection.query[key].length === items.length && items.every((item, index) => inspection.query[key][index] === item)),
    "Application query does not match URL");
  }
  if (value.http.responseValidation === "valid") assert(isObject(value.http.inspection) && status(value.http.status));
  if (value.http.requestState === "not-sent") {
    assert(!has(value.http, "status") && !has(value.http, "inspection") && value.http.responseValidation === "not-received");
  }
  if (has(value.http, "status") || has(value.http, "inspection")) assert(value.tls.handshake === "succeeded");
  if (value.http.requestState === "sent") assert(value.tls.handshake === "succeeded");
  if (value.ok) {
    assert(status(value.http.status) && value.http.status < 500 && value.tls.handshake === "succeeded");
  }
  if (has(value, "error")) assert(string(value.error));
  if (has(value.http, "error")) assert(string(value.http.error));
  if (has(value, "failure")) {
    shape(value.failure, ["stage", "message"]);
    assert(oneOf(value.failure.stage, ["input", "dns", "connect", "certificate", "tls", "http", "response"])
      && string(value.failure.message));
  }
  return value;
}

export function compareEvidence(conditions, evidence) {
  const result = (status, rationaleKey) => ({ status, rationaleKey });
  try {
    if (target(conditions.targetUrl) !== target(evidence.url) || conditions.scenarioId !== evidence.scenarioId
      || conditions.clientMode !== evidence.mode || conditions.minimumTLS !== evidence.declaredConfig?.minTlsVersion
      || (evidence.requestedGroup ?? defaultHybridGroup) !== defaultHybridGroup) {
      return result("not-comparable", "contextMismatch");
    }
  } catch {
    return result("not-comparable", "contextMismatch");
  }
  const prediction = predict(conditions);
  if (prediction.connection === "unobservable") return result("inconclusive", "workerUnobservable");
  if (evidence.tls.handshake !== "succeeded" || evidence.tls.certificateValidation !== "passed"
    || evidence.http.requestState !== "sent" || evidence.http.responseValidation !== "valid"
    || evidence.http.status !== 200 || !evidence.ok || evidence.failure) {
    return result("inconclusive", "observationIncomplete");
  }
  if (prediction.connection === "conditional") return result("inconclusive", "predictionConditional");
  const observedGroup = evidence.tls.group === defaultHybridGroup ? "hybrid"
    : evidence.tls.version === "TLS 1.2" || ["X25519", "CurveP256", "CurveP384", "CurveP521"].includes(evidence.tls.group)
      ? "classical" : "unknown";
  if (observedGroup === "unknown") return result("inconclusive", "observationIncomplete");
  const matches = prediction.connection === "accepted" && prediction.group === observedGroup;
  return result(matches ? "match" : "mismatch", matches ? "predictionMatched" : "predictionMismatched");
}
