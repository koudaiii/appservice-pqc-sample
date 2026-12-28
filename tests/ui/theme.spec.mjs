import { test, expect } from "@playwright/test";

for (const lang of ["ja", "en"]) {
  test(`article text and lists align with the diagram width (${lang})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const path of ["faq", "scope"]) {
      await page.goto(`/${path}.html?lang=${lang}`);
      const diagram = await page.locator("main > figure").boundingBox();
      const blocks = page.locator("article > .lead:visible, article .panel > p:visible, article .panel > ul:visible, article .panel > ol:visible");
      expect(await blocks.count()).toBeGreaterThan(0);
      for (const block of await blocks.all()) {
        const bounds = await block.boundingBox();
        expect(bounds.x, `${path}: left edge`).toBeCloseTo(diagram.x, 0);
        expect(bounds.width, `${path}: content width`).toBeCloseTo(diagram.width, 0);
      }
    }
  });
}

const headlinePhrases = ["「PQC 対応」と", "「PQC を保証できる」", "は、違う。"];

for (const width of [320, 390, 1440]) {
  test(`the Japanese homepage headline keeps phrases together at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/?lang=ja");
    const heading = page.getByRole("heading", { level: 1 });
    const lines = await heading.evaluate(async element => {
      await document.fonts.ready;
      const lineHeight = parseFloat(getComputedStyle(element).lineHeight);
      const range = document.createRange();
      const textNodes = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      const lines = [];
      let firstTop;
      while (textNodes.nextNode()) {
        const text = textNodes.currentNode;
        for (let i = 0; i < text.length; i++) {
          range.setStart(text, i);
          range.setEnd(text, i + 1);
          const box = range.getBoundingClientRect();
          if (!box.width) continue;
          firstTop ??= box.top;
          const line = Math.round((box.top - firstTop) / lineHeight);
          lines[line] = (lines[line] ?? "") + text.data[i];
        }
      }
      return lines;
    });
    const text = headlinePhrases.join("");
    if (width === 1440) {
      expect(lines).toEqual([text]);
    } else {
      expect(lines.join("")).toBe(text);
      for (const phrase of headlinePhrases) expect(lines.join("\n")).toContain(phrase);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
  });
}

for (const width of [390, 1440]) {
  test(`shared blog theme remains readable across pages at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: "dark" });
    for (const lang of ["ja", "en"]) {
      for (const path of ["index", "simulator", "guide", "scope", "faq"]) {
        await page.goto(`/${path}.html?lang=${lang}`);
        const heading = page.locator("h1:visible");
        await expect(heading).toBeVisible();
        await expect(page.locator("body")).toHaveCSS("background-color", "rgb(250, 248, 243)");
        await expect(heading).toHaveCSS("font-family", /Georgia/);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await expect(page.locator("#language-toggle")).toBeInViewport();
        const github = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "GitHub", exact: true });
        await expect(github).toHaveAttribute("href", "https://github.com/koudaiii/appservice-pqc-sample");
        await expect(github).toBeInViewport();
      }
    }
  });
}

test("the themed verification form stays keyboard-operable on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/simulator.html?lang=en");
  await page.locator("#target").focus();
  await expect(page.locator("#target")).toHaveCSS("outline-style", "solid");
  await page.keyboard.type("https://example.azurewebsites.net");
  await page.keyboard.press("Tab");
  await expect(page.locator("#minimum")).toBeFocused();
  await page.keyboard.press("Tab");
  const method = page.getByLabel("Connection method", { exact: true });
  await expect(method).toBeFocused();
  await expect(method).toHaveCSS("outline-style", "solid");
  await method.selectOption("classical");
  await expect(page.locator("#command")).toContainText("-groups 'X25519:prime256v1:secp384r1'");
  await expect(page.locator("#go-command")).toContainText("-mode 'classical'");
  expect(await page.locator("#target").evaluate(element => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
