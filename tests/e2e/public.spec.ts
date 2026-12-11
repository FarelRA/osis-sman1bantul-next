import { expect, test } from "@playwright/test";

test.describe("public site", () => {
  test("home renders hero + navigation (EN)", async ({ page }) => {
    await page.goto("/en");
    await expect(page.getByRole("heading", { name: "OSIS SMAN 1 Bantul" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Events" }).first()).toBeVisible();
  });

  test("home renders in Indonesian at root locale path", async ({ browser }) => {
    // Root honors Accept-Language detection; pin an Indonesian context.
    const context = await browser.newContext({ locale: "id-ID" });
    const page = await context.newPage();
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "OSIS SMAN 1 Bantul" })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "id");
    await context.close();
  });

  test("english home declares lang, canonical, hreflang, and og metadata", async ({ page }) => {
    await page.goto("/en");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    const canonical = page.locator('link[rel="canonical"]');
    await expect(canonical).toHaveAttribute("href", /\/en$/);
    const alternateEn = page.locator('link[rel="alternate"][hreflang="en"]');
    await expect(alternateEn).toHaveAttribute("href", /\/en$/);
    const alternateId = page.locator('link[rel="alternate"][hreflang="id"]');
    await expect(alternateId).toHaveAttribute("href", /[^n]$/);
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", /OSIS/);
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", /webp/);
    // Favicon links include WebP (the school-domain proxy cannot serve .ico);
    // the file-convention .ico may also be present as a fallback.
    const iconHrefs = await page
      .locator('link[rel="icon"]')
      .evaluateAll((els) => els.map((el) => el.getAttribute("href") ?? ""));
    expect(iconHrefs.some((h) => h.includes("webp"))).toBe(true);
  });

  test("events list and detail render countdown and content", async ({ page }) => {
    await page.goto("/en/events");
    await page.getByRole("link", { name: /View event/ }).first().click();
    const heading = page.getByRole("heading", { level: 1 });
    await expect(heading).toBeVisible();
    await expect(heading).not.toHaveText("");
    // The countdown is always rendered on event details (EN labels).
    await expect(page.getByText("days")).toBeVisible();
    await expect(page.getByText("hrs")).toBeVisible();
  });

  test("council page lists divisions", async ({ page }) => {
    await page.goto("/en/sekbid");
    await expect(page.getByRole("heading", { name: "Student Council", level: 1 })).toBeVisible();
  });

  test("blog list links to a readable detail page", async ({ page }) => {
    await page.goto("/en/blog");
    const first = page.getByRole("link", { name: /Read more/ }).first();
    await expect(first, "dev deployment must carry at least one published post").toBeVisible();
    await first.click();
    const heading = page.locator("h1").first();
    await expect(heading).toBeVisible();
    await expect(heading).not.toHaveText("");
  });

  test("indonesian localized paths render their pages", async ({ page }) => {
    for (const path of ["/tentang", "/acara", "/ekskul", "/komunitas", "/kontak", "/blog", "/twibbon"]) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(200);
      await expect(page.getByRole("heading", { level: 1 }).first(), path).toBeVisible();
    }
  });

  test("unknown paths render the localized 404 page", async ({ page }) => {
    // The [locale] catch-all renders the localized not-found UI; under
    // streaming the shell commits first, so the status is 200 (same as the
    // existing detail-page notFound behavior). Content is what matters here.
    await page.goto("/en/halaman-tidak-ada-xyz");
    await expect(page.getByText(/Page not found/i)).toBeVisible();
    await expect(page.getByText(/doesn't exist or has moved/i)).toBeVisible();
  });

  test("dashboard is guarded in both locales and on nested paths", async ({ page }) => {
    await page.goto("/en/dashboard");
    await expect(page).toHaveURL(/\/en\/login$/);
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login$/);
    await page.goto("/dashboard/forms/some-id/registrations");
    await expect(page).toHaveURL(/\/login$/);
  });

  test("language switcher toggles between locales on the current path", async ({ page }) => {
    await page.goto("/en/events");
    await page.getByRole("button", { name: /Ganti ke Bahasa/ }).click();
    await expect(page).toHaveURL(/\/acara$/);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await page.getByRole("button", { name: /Switch to English/ }).click();
    await expect(page).toHaveURL(/\/en\/events$/);
  });
});

test.describe("public site (mobile viewport)", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("home renders and the mobile menu opens with nav links", async ({ page }) => {
    await page.goto("/en");
    await expect(page.getByRole("heading", { name: "OSIS SMAN 1 Bantul" })).toBeVisible();
    await page.getByRole("button", { name: "Menu" }).click();
    const mobileNav = page.getByRole("navigation", { name: "Mobile" });
    await expect(mobileNav.getByRole("link", { name: "Events" })).toBeVisible();
    await mobileNav.getByRole("link", { name: "Blog" }).click();
    await expect(page).toHaveURL(/\/en\/blog$/);
    await expect(page.getByRole("navigation", { name: "Mobile" })).toBeHidden();
  });
});
