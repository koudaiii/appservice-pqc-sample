import { test, expect } from "@playwright/test";

async function open(page, lang = "ja") {
  await page.goto(`/simulator.html?lang=${lang}`);
  await expect(page.locator("#command")).toContainText("openssl s_client");
  await page.locator("#target").fill("https://demo.example");
}

for (const lang of ["ja", "en"]) {
  test(`empty origins show an editable command example (${lang})`, async ({ page }) => {
    await page.goto(`/simulator.html?lang=${lang}`);
    await expect(page.locator("#target")).toBeEmpty();
    await expect(page.locator("#target-error")).toBeEmpty();
    await expect(page.locator("#command")).toContainText("-connect 'your-app.azurewebsites.net:443'");
    await expect(page.locator("#http-command")).toContainText("https://your-app.azurewebsites.net/api/inspect?scenario=compatible-client");
    await expect(page.locator("#go-command")).toContainText("-mode 'only'");
    await expect(page.locator("#command")).toContainText("-groups 'X25519MLKEM768'");
    await page.locator("#target").fill("https://demo.example");
    await expect(page.locator("#command")).toContainText("-connect 'demo.example:443'");
    await page.locator("#target").fill("");
    await expect(page.locator("#command")).toContainText("-connect 'your-app.azurewebsites.net:443'");
    await expect(page.locator("#target-error")).toBeEmpty();
  });

  test(`the connection method chooses the Azure TLS probe (${lang})`, async ({ page }) => {
    await open(page, lang);
    const method = page.getByLabel(lang === "ja" ? "接続方法" : "Connection method", { exact: true });
    await expect(method.locator("option")).toHaveText(lang === "ja"
      ? ["TLS 1.3・ハイブリッド対応", "TLS 1.3・古典のみ", "TLS 1.2"]
      : ["TLS 1.3, hybrid", "TLS 1.3, classical only", "TLS 1.2"]);
    for (const [mode, scenario, protocol, groups] of [
      ["only", "compatible-client", "-tls1_3", "X25519MLKEM768"],
      ["classical", "tls13-does-not-require-pqc", "-tls1_3", "X25519:prime256v1:secp384r1"],
      ["tls12", "minimum-tls-version", "-tls1_2", null],
    ]) {
      await method.selectOption(mode);
      await expect(page.locator("#command")).toContainText(protocol);
      if (groups) await expect(page.locator("#command")).toContainText(`-groups '${groups}'`);
      else await expect(page.locator("#command")).not.toContainText("-groups");
      await expect(page.locator("#go-command")).toContainText(`-mode '${mode}'`);
      await expect(page.locator("#http-command")).toContainText(`https://demo.example/api/inspect?scenario=${scenario}`);
    }
    await expect(page.locator("#mode, #frontend, #topics, #topics-title")).toHaveCount(0);
  });

  test(`predictions explain what still needs checking (${lang})`, async ({ page }) => {
    await open(page, lang);
    const prediction = page.locator("#prediction");
    await expect(prediction).toHaveAttribute("data-status", "conditional");
    await expect(prediction).toHaveText(lang === "ja"
      ? "ハイブリッド接続の成否は CLI で確認"
      : "Verify the hybrid connection with the CLI");

    await page.locator("#connection-method").selectOption("tls12");
    await page.locator("#minimum").selectOption("unknown");
    await expect(prediction).toHaveText(lang === "ja"
      ? "最小 TLS の設定が不明"
      : "Minimum TLS setting is unknown");
  });

  test(`the simulator links to the measured Azure results in the current language (${lang})`, async ({ page }) => {
    await open(page, lang);
    const title = lang === "ja" ? "Azure での実測結果" : "Measured results on Azure";
    await page.getByRole("link", { name: title }).click();
    await expect(page).toHaveURL(new RegExp(`/faq\\.html\\?lang=${lang}#azure-results$`));
    const results = page.locator("#azure-results");
    await expect(results.getByRole("heading", { name: title })).toBeVisible();
    await expect(results.getByRole("listitem").filter({ hasText: "Go CLI" }))
      .toContainText(/X25519MLKEM768.*HTTP 200/);
  });

  test(`same-connection Go command is visible on page load (${lang})`, async ({ page }) => {
    await page.goto(`/simulator.html?lang=${lang}`);
    const command = page.locator("#go-command");
    await expect(command).toBeVisible();
    await expect(command).toContainText("go -C clients/go run .");
    await expect(page.getByRole("heading", { name: lang === "ja"
      ? "同一接続の記録（補足：Go CLI）"
      : "Record the same connection (optional: Go CLI)" })).toBeVisible();
  });

  test(`Go group comparison cites official support alongside runnable probes (${lang})`, async ({ page }) => {
    await open(page, lang);
    await page.locator("#connection-method").selectOption("tls12");
    await page.locator("#minimum").selectOption("1.2");
    const comparison = page.locator("#go-hybrid-comparison");
    await expect(comparison.getByRole("heading", { name: lang === "ja"
      ? "Azure App Service のハイブリッド鍵交換グループ" : "Hybrid key exchange groups on Azure App Service" })).toBeVisible();
    const copy = comparison.locator("[data-lang]:visible");
    const source = copy.getByRole("link", { name: /Microsoft Learn/ });
    await expect(source).toBeVisible();
    await expect(source).toHaveAttribute("href",
      `https://learn.microsoft.com/${lang === "ja" ? "ja-jp" : "en-us"}/azure/app-service/overview-tls#post-quantum-hybrid-key-exchange`);
    await expect(copy).toContainText(lang === "ja" ? /X25519MLKEM768 のみ/ : /lists only X25519MLKEM768/);
    await expect(copy).toContainText(/protocol_version.*70/);
    const command = comparison.locator("pre");
    await expect(command).toContainText("https://demo.example/api/inspect?scenario=compatible-client");
    await expect(command).toContainText("for group in SecP256r1MLKEM768 SecP384r1MLKEM1024");
    await expect(command).toContainText(`-mode 'only' -group "$group"`);
    await expect(command).toContainText("-declared-min-tls '1.2'");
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

    await page.locator("#cli-title").scrollIntoViewIfNeeded();
    await expect(settings).toBeInViewport();
    expect((await settings.boundingBox()).y).toBeGreaterThanOrEqual(0);
    await page.locator("#connection-method").selectOption("classical");
    await expect(page.locator("#command")).toContainText("-groups 'X25519:prime256v1:secp384r1'");
    await expect(page.locator("#cli-title")).toBeInViewport();
  });
}

test("the Azure minimum TLS changes the expectation, not the TLS 1.2 probe", async ({ page }) => {
  await open(page);
  await page.locator("#connection-method").selectOption("tls12");
  const command = page.locator("#command");
  await expect(command).toContainText("-tls1_2");
  const tls = await command.textContent();
  for (const [minimum, expectation] of [["1.3", "rejected"], ["1.2", "accepted"], ["unknown", "conditional"]]) {
    await page.locator("#minimum").selectOption(minimum);
    await expect(page.locator("#prediction")).toHaveAttribute("data-status", expectation);
    await expect(command).toHaveText(tls);
    await expect(page.locator("#go-command")).toContainText(`-declared-min-tls '${minimum}'`);
  }
});

test("the diagram marks a predicted TLS rejection before HTTP forwarding", async ({ page }) => {
  await open(page);
  const diagram = page.locator("#topology");
  const stop = diagram.locator("#tls-stop");
  await expect(stop).toHaveCount(0);
  await page.locator("#connection-method").selectOption("tls12");
  await expect(stop).toBeVisible();
  await expect(diagram.locator("#request-forwarding")).toHaveCount(0);
  await expect(diagram.locator("desc")).toContainText("HTTP 未送信");

  for (const minimum of ["unknown", "1.2"]) {
    await page.locator("#minimum").selectOption(minimum);
    await expect(stop).toHaveCount(0);
    await expect(diagram.locator("#request-forwarding")).toBeVisible();
  }
});

test("the updated simulator works when earlier module URLs are cached", async ({ page }) => {
  await page.route(/\/assets\/(?:simulator|commands|i18n|scenarios|diagram)\.mjs(?:\?v=(?:azure-verification|azure-results|temp-evidence|primary-language))?$/, route => route.fulfill({
    contentType: "text/javascript",
    body: "export {};",
  }));
  await open(page, "en");
  await expect(page.locator("#minimum-help")).toContainText("configured in Azure");
  await expect(page.locator("#http-command")).toContainText('--output "$run_dir/observed.json"');
  await expect(page.locator("#go-command")).toContainText('-output "$run_dir/evidence.json"');
  await expect(page.locator("#go-hybrid-command")).toContainText('-output "$run_dir/$group.json"');
  await page.locator("#connection-method").selectOption("tls12");
  await expect(page.locator("#command")).toContainText("-tls1_2");
});

test("short desktop viewports keep every setting reachable beside the CLI", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 560 });
  await open(page, "en");
  await expect(page.locator(".verification-settings")).toBeVisible();
  await page.locator("#cli-title").scrollIntoViewIfNeeded();
  await page.locator("#connection-method").scrollIntoViewIfNeeded();
  await expect(page.locator("#connection-method")).toBeInViewport();
  await page.locator("#minimum").focus();
  await page.keyboard.press("Tab");
  await expect(page.locator("#connection-method")).toBeFocused();
  await page.locator("#connection-method").selectOption("tls12");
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
    await page.locator("#connection-method").scrollIntoViewIfNeeded();
    await expect(page.locator("#connection-method")).toBeInViewport();
    await page.locator("#target").fill(`https://${"long".repeat(12)}.example`);
    await expect(page.locator("#command")).toContainText("longlong");
    await page.locator("#command").scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

for (const lang of ["ja", "en"]) {
  test(`verification method focuses on inbound TLS and keeps the worker as the app destination (${lang})`, async ({ page }) => {
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await open(page, lang);
    await expect(page.locator('input[type="file"]')).toHaveCount(0);
    await expect(page.locator("#comparison")).toHaveCount(0);
    await expect(page.locator("h1")).toHaveText(lang === "ja" ? "PQC の検証方法" : "How to verify PQC");
    await expect(page.locator("#method-note")).toContainText(lang === "ja" ? "CLI" : "CLI");
    await expect(page.locator("#conditions-title")).toHaveText(lang === "ja"
      ? "検証条件" : "Verification conditions");
    await expect(page.locator("#cli-title")).toHaveText(lang === "ja"
      ? "1 接続ずつ検証する方法" : "How to verify one connection at a time");
    await expect(page.locator("#send")).toHaveCount(0);
    await expect(page.locator("#browser-response")).toHaveCount(0);
    await expect(page.locator("#command")).toContainText("-groups 'X25519MLKEM768'");
    await expect(page.locator("#http-command")).toContainText("https://demo.example/api/inspect?scenario=compatible-client");
    await expect(page.locator("#go-command")).toContainText("-declared-min-tls '1.3'");
    await expect(page.locator("#prediction")).toHaveAttribute("data-status", "conditional");
    await expect(page.locator("#rationale")).toContainText("X25519MLKEM768");
    await expect(page.locator("#e2e")).toHaveCount(0);
    await expect(page.locator("#topology")).toContainText(lang === "ja" ? "観測用アプリ" : "inspector app");
    await expect(page.locator("#topology")).not.toContainText("E2E");
    await expect(page.locator("#topology desc")).toContainText(lang === "ja"
      ? "CLI で、App Service フロントエンドまでの TLS バージョンと鍵交換グループを確認します。"
      : "Use the CLI to check the TLS version and negotiated group up to the App Service front end.");
    expect(errors).toEqual([]);
  });
}

test("preparing CLI checks never sends target requests", async ({ page }) => {
  const requests = [];
  await page.route("https://demo.example/**", route => {
    requests.push(route.request().url());
    return route.abort();
  });
  await open(page);
  await page.locator("#connection-method").selectOption("tls12");
  await page.locator("#minimum").selectOption("1.2");
  await page.locator("#connection-method").selectOption("only");
  await page.locator("#connection-method").selectOption("classical");
  await page.locator("#minimum").selectOption("1.3");
  await expect(page.locator("#send")).toHaveCount(0);
  expect(requests).toEqual([]);
});

test("unsupported origins do not generate executable CLI commands", async ({ page }) => {
  await open(page);
  for (const target of ["http://demo.example", "https://user:secret@demo.example", "https://demo.example/?token=x"]) {
    await page.locator("#target").fill(target);
    await expect(page.locator("#command")).not.toContainText("openssl s_client");
    await expect(page.locator("#http-command")).not.toContainText("curl ");
    await expect(page.locator("#go-command")).not.toContainText("go -C");
    await expect(page.locator("#go-hybrid-command")).not.toContainText("go -C");
    await expect(page.locator("#target-error")).not.toBeEmpty();
  }
});
