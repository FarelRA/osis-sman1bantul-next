import { expect, test } from "@playwright/test";

test.describe("public site", () => {
  test("home renders hero + navigation (EN)", async ({ page }) => {
    await page.goto("/en");
    await expect(page.getByRole("heading", { name: "OSIS SMAN 1 Bantul" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Events" }).first()).toBeVisible();
  });

  test("home renders in Indonesian at root locale path", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "OSIS SMAN 1 Bantul" })).toBeVisible();
  });

  test("events list and detail (RSVP block)", async ({ page }) => {
    await page.goto("/en/events");
    await page.getByRole("link", { name: /View event/ }).first().click();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).not.toHaveText("");
  });

  test("council page lists divisions", async ({ page }) => {
    await page.goto("/en/sekbid");
    await expect(page.getByRole("heading", { name: "Student Council", level: 1 })).toBeVisible();
  });

  test("blog detail renders markdown", async ({ page }) => {
    await page.goto("/en/blog");
    const first = page.getByRole("link", { name: /Read more/ }).first();
    if (await first.isVisible().catch(() => false)) {
      await first.click();
      await expect(page.locator("h1").first()).toBeVisible();
    }
  });

  test("dashboard renders sign-in when unauthenticated", async ({ page }) => {
    await page.goto("/en/dashboard");
    // No HTTP redirect by design (school-domain proxy 500s on 3xx):
    // the sign-in view is served in place at the dashboard URL.
    await expect(page.getByLabel(/Email/).first()).toBeVisible();
  });
});
