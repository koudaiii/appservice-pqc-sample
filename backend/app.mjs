import { randomUUID } from "node:crypto";

const queryKeys = ["scenario", "marker"];
const headerKeys = ["host", "accept", "content-type", "x-demo-marker", "x-forwarded-proto", "x-forwarded-port", "x-original-host"];
const bounded = value => String(value).slice(0, 256);
const escapeHTML = value => String(value).replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[char]);

function render(inspection) {
  return `<!doctype html><html lang="ja"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>App Service request inspector</title>
<style>body{font:16px/1.7 system-ui,sans-serif;max-width:900px;margin:3rem auto;padding:0 1rem;color:#17364b}
pre{background:#edf3f7;padding:1.5rem;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere}
svg{width:100%;height:auto}h1{line-height:1.3}</style>
<h1>App Service · Request inspector</h1>
<p>受信したリクエスト / What this application received</p>
<svg viewBox="0 0 760 95" role="img" aria-label="Client to App Service front end, TLS termination, then a separate connection to the worker">
<g fill="#edf3f7" stroke="#68849a"><rect x="1" y="12" width="160" height="62" rx="8"/>
<rect x="278" y="12" width="205" height="62" rx="8"/><rect x="600" y="12" width="159" height="62" rx="8"/>
<path d="M162 44h112m-9-5 9 5-9 5M484 44h112m-9-5 9 5-9 5" fill="none"/></g>
<g text-anchor="middle" fill="#17364b" font-size="13" font-family="system-ui,sans-serif">
<text x="81" y="48">Client</text><text x="380" y="37">App Service front end</text><text x="380" y="58">TLS termination</text>
<text x="680" y="48">Worker / App</text><text x="219" y="30">Inbound TLS</text><text x="542" y="30">Separate hop</text></g></svg>
<p>鍵交換グループはこのアプリでは観測できません。TLS の証拠はクライアントで確認してください。<br>
The worker cannot observe the client's negotiated TLS group. Use client-side evidence.
Forwarded headers below are received values, not proof of PQC.</p>
<pre>${escapeHTML(JSON.stringify(inspection, null, 2))}</pre>
<p>JSON: <a href="/api/inspect">/api/inspect</a> · ダミー値のみ使用 / Use dummy data only.</p></html>`;
}

export function createApp({ allowedOrigin = "", instance = "sample-worker" } = {}) {
  return (req, res) => {
    res.setHeader("cache-control", "no-store");
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'");
    res.setHeader("vary", "Origin");
    if (allowedOrigin && req.headers.origin === allowedOrigin) {
      res.setHeader("access-control-allow-origin", allowedOrigin);
      res.setHeader("access-control-allow-methods", "GET, HEAD, OPTIONS");
      res.setHeader("access-control-allow-headers", "x-demo-marker");
    }
    if (req.method === "OPTIONS") {
      res.writeHead(204).end();
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { "content-type": "application/json; charset=utf-8", allow: "GET, HEAD, OPTIONS" });
      res.end(JSON.stringify({ error: "Use GET or HEAD to inspect a request. POST and other mutations are not supported." }));
      return;
    }
    let url;
    try {
      url = new URL(req.url, "http://sample.invalid");
    } catch {
      res.writeHead(400, { "content-type": "application/json" }).end('{"error":"Invalid request URL"}');
      return;
    }
    if (url.pathname === "/healthz") {
      res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
      res.end(req.method === "HEAD" ? undefined : "ok\n");
      return;
    }
    const inspection = {
      schemaVersion: 1,
      requestId: randomUUID(),
      receivedAt: new Date().toISOString(),
      method: req.method,
      path: url.pathname.slice(0, 2048),
      query: Object.fromEntries(queryKeys.filter(key => url.searchParams.has(key))
        .map(key => [key, url.searchParams.getAll(key).slice(0, 16).map(bounded)])),
      headers: Object.fromEntries(headerKeys.filter(key => req.headers[key] !== undefined)
        .map(key => [key, bounded(req.headers[key])])),
      instance: bounded(instance),
      tlsObservation: "unavailable-at-worker",
    };
    const json = url.pathname === "/api/inspect";
    res.writeHead(200, { "content-type": `${json ? "application/json" : "text/html"}; charset=utf-8` });
    res.end(req.method === "HEAD" ? undefined : json ? JSON.stringify(inspection) : render(inspection));
  };
}
