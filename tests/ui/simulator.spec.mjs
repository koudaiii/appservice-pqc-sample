import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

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
  test(`verification method explains CLI steps and observation limits (${lang})`, async ({ page }) => {
    await open(page, lang);
    await expect(page.locator("h1")).toHaveText(lang === "ja" ? "PQC の検証方法" : "How to verify PQC");
    await expect(page.locator("#method-note")).toContainText(lang === "ja" ? "CLI" : "CLI");
    await expect(page.locator("#conditions-title")).toHaveText(lang === "ja"
      ? "1. 検証条件を揃える" : "1. Match the verification conditions");
    await expect(page.locator("#cli-title")).toHaveText(lang === "ja"
      ? "2. CLI で 1 接続ずつ記録する" : "2. Record one connection at a time with the CLI");
    await expect(page.locator("#import-title")).toHaveText(lang === "ja"
      ? "3. 証拠を読み込み、期待結果と照合する" : "3. Import evidence and compare with expectations");
    await expect(page.locator("#send")).toHaveCount(0);
    await expect(page.locator("#browser-response")).toHaveCount(0);
    await expect(page.locator("#command")).toContainText("-mode 'classical'");
    await expect(page.locator("#command")).toContainText("https://demo.example/api/inspect?scenario=tls13-does-not-require-pqc");
    await expect(page.locator("#command")).toContainText("-declared-min-tls '1.3'");
    await page.locator("#mode").selectOption("only");
    await page.locator("#frontend").selectOption("available");
    await expect(page.locator("#topology")).toContainText("X25519MLKEM768");
    await expect(page.locator("#command")).toContainText("-mode 'only'");
    await page.locator('[data-scenario="worker-boundary"]').click();
    await expect(page.locator("#prediction")).toContainText(lang === "ja" ? "観測不能" : "Unobservable");
    await expect(page.locator("#topology")).toContainText(lang === "ja" ? "別の接続" : "Separate connection");
    await expect(page.locator("#command")).not.toContainText("go -C");
    await expect(page.locator("#command")).toContainText(lang === "ja" ? "観測不能" : "Unobservable");
  });
}

test("preparing checks and importing evidence never sends target requests", async ({ page }) => {
  const requests = [];
  await page.route("https://demo.example/**", route => {
    requests.push(route.request().url());
    return route.abort();
  });
  await open(page);
  await page.locator("#mode").selectOption("preferred");
  await page.locator("#minimum").selectOption("1.2");
  await page.locator('[data-scenario="compatible-client"]').click();
  await page.locator('[data-scenario="tls13-does-not-require-pqc"]').click();
  await page.locator("#minimum").selectOption("1.3");
  await upload(page, classical);
  await expect(page.locator("#comparison")).toContainText("一致");
  await expect(page.locator("#send")).toHaveCount(0);
  expect(requests).toEqual([]);
});

test("evidence import stays local, safely rendered, and tied to selected conditions", async ({ page }) => {
  await open(page);
  let networkRequests = 0;
  page.on("request", () => networkRequests++);
  const evidence = structuredClone(classical);
  evidence.http.inspection.instance = '<img src=x onerror="globalThis.pwned=1">';
  await upload(page, evidence);
  await expect(page.locator("#comparison")).toContainText("一致");
  await expect(page.locator("#evidence-context")).toContainText("架空");
  await expect(page.locator("#evidence-response")).toContainText("<img");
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

test("unsupported origins do not generate executable CLI commands", async ({ page }) => {
  await open(page);
  for (const target of ["http://demo.example", "https://user:secret@demo.example", "https://demo.example/?token=x"]) {
    await page.locator("#target").fill(target);
    await expect(page.locator("#command")).not.toContainText("go -C");
    await expect(page.locator("#target-error")).not.toBeEmpty();
  }
});

test("offline topology preserves an unknown E2E setting", async ({ page }) => {
  await page.goto("/simulator.html?lang=en");
  await page.locator("#e2e").selectOption("unknown");
  await expect(page.locator("#topology")).toContainText("E2E TLS: unknown");
});
