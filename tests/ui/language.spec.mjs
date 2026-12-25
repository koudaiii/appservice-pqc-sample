import { test, expect } from "@playwright/test";

for (const { locale, lang, heading } of [
  { locale: "ja-JP", lang: "ja", heading: "「PQC 対応」と「PQC を保証できる」は、違う。" },
  { locale: "en-GB", lang: "en", heading: "PQC support is not a PQC guarantee." },
  { locale: "fr-FR", lang: "en", heading: "PQC support is not a PQC guarantee." },
]) {
  test.describe(`browser language ${locale}`, () => {
    test.use({ locale });

    test("default page uses the browser language and preserves it when navigating", async ({ page }) => {
      await page.goto("/");
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      await expect(page.locator("h1")).toHaveText(heading, { useInnerText: true });
      await page.locator('nav a[data-i18n="guide"]').click();
      await expect(page).toHaveURL(new RegExp(`/guide.html\\?lang=${lang}$`));
      await expect(page.locator(`article[data-lang="${lang}"]`)).toBeVisible();
      await expect(page.locator(`article[data-lang="${lang === "ja" ? "en" : "ja"}"]`)).toBeHidden();
    });
  });
}

for (const { languages, lang } of [
  { languages: ["de-DE", "ja-JP", "en-US"], lang: "ja" },
  { languages: ["de-DE", "en-US", "ja-JP"], lang: "en" },
]) {
  test(`the first supported browser preference wins (${lang})`, async ({ page }) => {
    await page.addInitScript(preferences => {
      Object.defineProperty(navigator, "languages", { get: () => preferences });
      Object.defineProperty(navigator, "language", { get: () => preferences[0] });
    }, languages);
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    await expect(page.locator("h1")).toHaveText(lang === "ja"
      ? "「PQC 対応」と「PQC を保証できる」は、違う。"
      : "PQC support is not a PQC guarantee.", { useInnerText: true });
  });
}

test.describe("manual language selection", () => {
  test.use({ locale: "en-US" });

  test("explicit URL language and the language toggle override the browser", async ({ page }) => {
    await page.goto("/?lang=ja");
    await expect(page.locator("html")).toHaveAttribute("lang", "ja");
    await page.locator("#language-toggle").click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await page.locator("#language-toggle").click();
    await expect(page.locator("html")).toHaveAttribute("lang", "ja");
    await expect(page.locator("h1")).toContainText("PQC 対応", { useInnerText: true });
  });

  test("an unsupported URL language falls back to browser preferences", async ({ page }) => {
    await page.goto("/?lang=fr");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator("h1")).toHaveText("PQC support is not a PQC guarantee.", { useInnerText: true });
  });
});
