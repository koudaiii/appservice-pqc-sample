import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

const classical = JSON.parse(await readFile(new URL("../fixtures/evidence/synthetic-classical.json", import.meta.url), "utf8"));
const upload = (page, value) => page.locator("#evidence-file").setInputFiles({
  name: "evidence.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(value)),
});
async function open(page, lang = "ja") {
  await page.goto(`/simulator.html?lang=${lang}`);
  await expect(page.locator("[data-scenario]")).toHaveCount(3);
  await page.locator("#target").fill("https://demo.example");
}

for (const lang of ["ja", "en"]) {
  test(`empty origins show an editable command example without becoming evidence context (${lang})`, async ({ page }) => {
    await page.goto(`/simulator.html?lang=${lang}`);
    await expect(page.locator("[data-scenario]")).toHaveCount(3);
    await expect(page.locator("#target")).toBeEmpty();
    await expect(page.locator("#target-error")).toBeEmpty();
    await expect(page.locator("#command")).toContainText("https://your-app.azurewebsites.net/api/inspect?scenario=tls13-does-not-require-pqc");
    await expect(page.locator("#command")).toContainText("-mode 'classical'");
    await page.locator("#mode").selectOption("only");
    await expect(page.locator("#command")).toContainText("-mode 'only'");
    await page.locator("#target").fill("https://demo.example");
    await expect(page.locator("#command")).toContainText("https://demo.example/api/inspect");
    await page.locator("#mode").selectOption("classical");
    await upload(page, classical);
    await expect(page.locator("#comparison")).toHaveAttribute("data-status", "match");
    await page.locator("#target").fill("");
    await expect(page.locator("#command")).toContainText("https://your-app.azurewebsites.net/api/inspect");
    await expect(page.locator("#target-error")).toBeEmpty();
    await expect(page.locator("#comparison")).toHaveAttribute("data-status", "not-comparable");
  });

  test(`split workspace keeps settings next to explanations while scrolling (${lang})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await open(page, lang);
    const settings = page.locator(".verification-settings");
    const results = page.locator(".verification-results");
    await expect(settings).toBeVisible();
    const left = await settings.boundingBox();
    const right = await results.boundingBox();
    expect(left.x + left.width).toBeLessThan(right.x);
    expect(left.y).toBeCloseTo(right.y, 0);
    const command = await page.locator("#command").boundingBox();
    expect(command.y + command.height).toBeLessThanOrEqual(1000);

    const overview = page.locator("#verification-overview");
    await expect(overview.locator("img")).toBeHidden();
    await overview.locator("summary").focus();
    await page.keyboard.press("Enter");
    await expect(overview.locator("img")).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(overview.locator("img")).toBeHidden();

    await page.locator("#cli-title").scrollIntoViewIfNeeded();
    await expect(settings).toBeInViewport();
    expect((await settings.boundingBox()).y).toBeGreaterThanOrEqual(0);
    await page.locator("#mode").selectOption("only");
    await expect(page.locator("#command")).toContainText("-mode 'only'");
    await expect(page.locator("#cli-title")).toBeInViewport();
  });
}

test("short desktop viewports keep every setting reachable beside the CLI", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 560 });
  await open(page, "en");
  await expect(page.locator(".verification-settings")).toBeVisible();
  await page.locator("#cli-title").scrollIntoViewIfNeeded();
  await page.locator("#frontend").scrollIntoViewIfNeeded();
  await expect(page.locator("#frontend")).toBeInViewport();
  await page.locator("#minimum").focus();
  await page.keyboard.press("Tab");
  await expect(page.locator("#frontend")).toBeFocused();
  await page.locator("#frontend").selectOption("available");
  await expect(page.locator("#cli-title")).toBeInViewport();
  const bounds = await page.locator(".verification-settings").boundingBox();
  expect(bounds.y).toBeGreaterThanOrEqual(0);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(560);
});

for (const width of [390, 1024]) {
  test(`narrow workspace stacks settings before explanations at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await open(page, "ja");
    const settings = page.locator(".verification-settings");
    await expect(settings).toBeVisible();
    const left = await settings.boundingBox();
    const right = await page.locator(".verification-results").boundingBox();
    expect(left.y + left.height).toBeLessThanOrEqual(right.y);
    await page.locator("#frontend").scrollIntoViewIfNeeded();
    await expect(page.locator("#frontend")).toBeInViewport();
    await page.locator("#target").fill(`https://${"long".repeat(12)}.example`);
    await expect(page.locator("#command")).toContainText("longlong");
    await page.locator("#command").scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

for (const lang of ["ja", "en"]) {
  test(`verification method focuses on inbound TLS and keeps the worker as the app destination (${lang})`, async ({ page }) => {
    await open(page, lang);
    await expect(page.locator("h1")).toHaveText(lang === "ja" ? "PQC の検証方法" : "How to verify PQC");
    await expect(page.locator("#method-note")).toContainText(lang === "ja" ? "CLI" : "CLI");
    await expect(page.locator("#conditions-title")).toHaveText(lang === "ja"
      ? "1. 検証条件を揃える" : "1. Match the verification conditions");
    await expect(page.locator("#cli-title")).toHaveText(lang === "ja"
      ? "2. CLI で 1 接続ずつ記録する" : "2. Record one connection at a time with the CLI");
    await expect(page.locator("#import-title")).toHaveText(lang === "ja"
      ? "3. CLI で検証する" : "3. Verify with the CLI");
    await expect(page.locator("#send")).toHaveCount(0);
    await expect(page.locator("#browser-response")).toHaveCount(0);
    await expect(page.locator("#command")).toContainText("-mode 'classical'");
    await expect(page.locator("#command")).toContainText("https://demo.example/api/inspect?scenario=tls13-does-not-require-pqc");
    await expect(page.locator("#command")).toContainText("-declared-min-tls '1.3'");
    await page.locator("#mode").selectOption("only");
    await page.locator("#frontend").selectOption("available");
    await expect(page.locator("#topology")).toContainText("X25519MLKEM768");
    await expect(page.locator("#command")).toContainText("-mode 'only'");
    await expect(page.locator('[data-scenario="worker-boundary"]')).toHaveCount(0);
    await expect(page.locator("#e2e")).toHaveCount(0);
    await expect(page.locator("#topology")).toContainText(lang === "ja" ? "観測用アプリ" : "inspector app");
    await expect(page.locator("#topology")).not.toContainText("E2E");
    await expect(page.locator('[data-i18n="measurementScope"]')).toHaveText(lang === "ja"
      ? "CLI で、App Service フロントエンドまでの TLS バージョンと鍵交換グループを確認します。"
      : "Use the CLI to check the TLS version and negotiated group up to the App Service front end.");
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
