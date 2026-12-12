import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import test from "node:test";
import { createApp } from "../backend/app.mjs";

async function app(t, options = {}) {
  const server = createServer(createApp(options)).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

test("JSON reflects permitted request information but not secrets", async t => {
  const base = await app(t, { instance: "demo-a" });
  const response = await fetch(`${base}/api/inspect?scenario=compatible-client&marker=a&marker=b&token=secret`, {
    headers: {
      "x-demo-marker": "hello", authorization: "Bearer secret", cookie: "session=secret",
      "x-forwarded-for": "192.0.2.1", "x-private-token": "secret", "x-forwarded-proto": "https",
    },
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(body.query.marker, ["a", "b"]);
  assert.deepEqual(body.query.scenario, ["compatible-client"]);
  assert.equal(body.query.token, undefined);
  assert.equal(body.headers["x-demo-marker"], "hello");
  assert.equal(body.headers["x-forwarded-proto"], "https");
  assert.equal(body.method, "GET");
  assert.equal(body.path, "/api/inspect");
  assert.equal(body.instance, "demo-a");
  assert.equal(body.tlsObservation, "unavailable-at-worker");
  assert.match(body.requestId, /^[0-9a-f-]{36}$/);
  assert.ok(Number.isFinite(Date.parse(body.receivedAt)));
  assert.equal(JSON.stringify(body).includes("secret"), false);
  assert.equal(JSON.stringify(body).includes("192.0.2.1"), false);
  const other = await (await fetch(`${base}/api/inspect`)).json();
  assert.notEqual(body.requestId, other.requestId);
});

test("HTML escapes reflected values and explains TLS observation limits", async t => {
  const base = await app(t);
  const response = await fetch(`${base}/?marker=${encodeURIComponent("<img src=x onerror=alert(1)>")}`);
  const text = await response.text();
  assert.match(response.headers.get("content-type"), /text\/html/);
  assert.ok(text.includes("&lt;img"));
  assert.equal(text.includes("<img src=x"), false);
  assert.match(text, /unavailable-at-worker/);
  assert.match(response.headers.get("content-security-policy"), /default-src 'none'/);
});

test("reflection limits retain bounded dummy values", async t => {
  const base = await app(t);
  const body = await (await fetch(`${base}/api/inspect?marker=${"a".repeat(400)}`, {
    headers: { "x-demo-marker": "b".repeat(400) },
  })).json();
  assert.equal(body.query.marker[0].length, 256);
  assert.equal(body.headers["x-demo-marker"].length, 256);
});

test("CORS grants only the configured origin without credentials", async t => {
  const base = await app(t, { allowedOrigin: "https://pages.example" });
  const allowed = await fetch(`${base}/api/inspect`, {
    method: "OPTIONS", headers: { origin: "https://pages.example", "access-control-request-headers": "x-demo-marker" },
  });
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get("access-control-allow-origin"), "https://pages.example");
  assert.equal(allowed.headers.get("access-control-allow-credentials"), null);
  assert.match(allowed.headers.get("access-control-allow-headers"), /x-demo-marker/i);
  const denied = await fetch(`${base}/api/inspect`, { headers: { origin: "https://pages.example.evil" } });
  assert.equal(denied.headers.get("access-control-allow-origin"), null);
  const noCors = await app(t);
  const disabled = await fetch(`${noCors}/api/inspect`, { headers: { origin: "https://pages.example" } });
  assert.equal(disabled.headers.get("access-control-allow-origin"), null);
});

test("health, HEAD and unsupported methods have meaningful responses", async t => {
  const base = await app(t);
  assert.equal(await (await fetch(`${base}/healthz`)).text(), "ok\n");
  const head = await fetch(`${base}/api/inspect`, { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  const post = await fetch(`${base}/api/inspect`, { method: "POST" });
  assert.equal(post.status, 405);
  assert.equal(post.headers.get("allow"), "GET, HEAD, OPTIONS");
  assert.match((await post.json()).error, /GET/);
});
