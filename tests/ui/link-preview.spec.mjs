import { test, expect } from "@playwright/test";

test.use({ javaScriptEnabled: false });

const publicBase = "https://koudaiii.com/appservice-pqc-sample/";

for (const path of ["", "simulator.html", "guide.html", "scope.html", "faq.html"]) {
  test(`link crawlers can read the title and description at /${path}`, async ({ page }) => {
    const response = await page.goto(`/${path}`);
    expect(response?.status()).toBe(200);
    await expect(page).toHaveTitle(/\S/);

    const meta = property => page.locator(`head meta[property="${property}"]`);
    const description = page.locator('head meta[name="description"]');
    await expect(description).toHaveAttribute("content", /\S/);
    await expect(meta("og:title")).toHaveAttribute("content", await page.title());
    await expect(meta("og:description")).toHaveAttribute("content", await description.getAttribute("content"));

    const canonical = new URL(path, publicBase).href;
    await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute("href", canonical);
    await expect(meta("og:url")).toHaveAttribute("content", canonical);
  });
}
