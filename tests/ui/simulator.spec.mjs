import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";

const classical = JSON.parse(await readFile(new URL("../fixtures/evidence/synthetic-classical.json", import.meta.url), "utf8"));
const upload = (page, value) => page.locator("#evidence-file").setInputFiles({
  name: "evidence.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(value)),
});
async function open(page, lang = "ja") {
  await page.goto(`/simulator.html?lang=${lang}`);
  await expect(page.locator("[data-scenario]")).toHaveCount(4);
  await page.locator("#target").fill("https://demo.example");
}

for (const lang of ["ja", "en"]) {
  test(`question labels and topology follow selections (${lang})`, async ({ page }) => {
    await open(page, lang);
    await expect(page.locator('[data-scenario="tls13-does-not-require-pqc"]'))
      .toHaveText(lang === "ja" ? "TLS 1.3 で PQC を必須化できるか" : "Does TLS 1.3 require PQC?");
    await expect(page.locator("#topology")).toContainText("X25519");
    await page.locator("#mode").selectOption("only");
    await page.locator("#frontend").selectOption("available");
    await expect(page.locator("#topology")).toContainText("X25519MLKEM768");
    await page.locator('[data-scenario="worker-boundary"]').click();
    await expect(page.locator("#prediction")).toContainText(lang === "ja" ? "観測不能" : "Unobservable");
    await expect(page.locator("#topology")).toContainText(lang === "ja" ? "別の接続" : "Separate connection");
    await expect(page.locator("#topology")).toContainText(lang === "ja" ? "観測不能" : "Unobservable");
    await expect(page.locator("#command")).not.toContainText("go run");
  });
}

test("one request shows application response without claiming browser TLS evidence", async ({ page }) => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let requests = 0;
  await page.route("https://demo.example/**", async route => {
    requests++;
    expect(route.request().headers()["x-demo-marker"]).toBe("pqc-demo");
    await gate;
    await route.fulfill({ contentType: "application/json", headers: {"access-control-allow-origin": "*"},
      body: JSON.stringify(classical.http.inspection) });
  });
  await open(page);
  await page.locator("#send").click();
  await expect(page.locator("#send")).toBeDisabled();
  release();
  await expect(page.locator("#browser-response")).toContainText(classical.http.inspection.requestId);
  await expect(page.locator("#browser-context")).toContainText("https://demo.example");
  await expect(page.locator("#browser-note")).toContainText("鍵交換");
  expect(requests).toBe(1);
});

test("evidence import is local, safely rendered and remains separate from browser response", async ({ page }) => {
  await open(page);
  let networkRequests = 0;
  page.on("request", () => networkRequests++);
  const evidence = structuredClone(classical);
  evidence.http.inspection.instance = '<img src=x onerror="globalThis.pwned=1">';
  await upload(page, evidence);
  await expect(page.locator("#comparison")).toContainText("一致");
  await expect(page.locator("#evidence-context")).toContainText("架空");
  await expect(page.locator("#evidence-response")).toContainText("<img");
  await expect(page.locator("#browser-response")).not.toContainText(evidence.http.inspection.requestId);
  expect(await page.evaluate(() => globalThis.pwned)).toBeUndefined();
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
  expect(networkRequests).toBe(0);
  await page.locator("#target").fill("https://other.example");
  await expect(page.locator("#comparison")).toContainText("照合不可");
});

test("invalid or oversized evidence cannot retain a previous successful verdict", async ({ page }) => {
  await open(page);
  await upload(page, classical);
  await expect(page.locator("#comparison")).toContainText("一致");
  await page.locator("#evidence-file").setInputFiles({name: "large.json", mimeType: "application/json", buffer: Buffer.alloc(1048577, " ")});
  await expect(page.locator("#comparison")).toContainText("形式");
  await expect(page.locator("#evidence-response")).toBeEmpty();
  await upload(page, {schemaVersion: 999});
  await expect(page.locator("#comparison")).toContainText("形式");
});

test("unsupported origins do not generate executable requests", async ({ page }) => {
  await open(page);
  for (const target of ["http://demo.example", "https://user:secret@demo.example", "https://demo.example/?token=x"]) {
    await page.locator("#target").fill(target);
    await expect(page.locator("#send")).toBeDisabled();
    await expect(page.locator("#command")).not.toContainText("go run");
  }
});

test("fetch failure stays an undetermined connectivity error", async ({ page }) => {
  await page.route("https://demo.example/**", route => route.abort());
  await open(page, "en");
  await page.locator("#send").click();
  await expect(page.locator("#browser-response")).toContainText("cannot determine");
  await expect(page.locator("#send")).toBeEnabled();
});

test("browser requests never follow a redirect to another inspector", async ({ page }) => {
  let redirectedRequests = 0;
  let originalRequests = 0;
  const cors = {"access-control-allow-origin": "*", "access-control-allow-methods": "GET",
    "access-control-allow-headers": "x-demo-marker"};
  const server = createServer((request, response) => {
    response.writeHead(request.method === "OPTIONS" ? 204 : 200, {...cors, "content-type": "application/json"});
    if (request.method !== "OPTIONS") redirectedRequests++;
    response.end(request.method === "OPTIONS" ? undefined : JSON.stringify(classical.http.inspection));
  });

  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    await page.route("https://demo.example/**", route => {
      if (route.request().method() === "OPTIONS") return route.fulfill({status: 204, headers: cors});
      originalRequests++;
      return route.fulfill({status: 302, headers: {...cors, location: `http://127.0.0.1:${server.address().port}/api/inspect`}});
    });
    await open(page, "en");
    await page.locator("#send").click();
    await expect(page.locator("#send")).toBeEnabled();
    expect(originalRequests).toBe(1);
    expect(redirectedRequests).toBe(0);
    await expect(page.locator("#browser-response")).toContainText("cannot determine");
    await expect(page.locator("#browser-response")).not.toContainText(classical.http.inspection.requestId);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test("offline topology preserves an unknown E2E setting", async ({ page }) => {
  await page.goto("/simulator.html?lang=en");
  await page.locator("#e2e").selectOption("unknown");
  await expect(page.locator("#topology")).toContainText("E2E TLS: unknown");
});
