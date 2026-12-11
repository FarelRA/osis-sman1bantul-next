import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

/**
 * Accessibility smoke scans (plan section 12). Color contrast is disabled
 * because the hero renders white text over photographic/gradient content
 * whose contrast axe cannot evaluate reliably; every other WCAG 2.1 A/AA
 * rule runs. Violations of severity critical or serious fail the suite.
 */
async function expectNoSeriousViolations(page: import("@playwright/test").Page, label: string) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .disableRules(["color-contrast"])
    .analyze();
  const blocking = results.violations.filter(
    (v) => v.impact === "critical" || v.impact === "serious",
  );
  expect(
    blocking.map((v) => `${v.id}: ${v.help} (${v.nodes.length} nodes)`),
    `${label} must have no critical/serious axe violations`,
  ).toEqual([]);
}

test.describe("accessibility (axe)", () => {
  test("english home has no serious violations", async ({ page }) => {
    await page.goto("/en");
    await expect(page.getByRole("heading", { name: "OSIS SMAN 1 Bantul" })).toBeVisible();
    await expectNoSeriousViolations(page, "/en");
  });

  test("indonesian home has no serious violations", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "OSIS SMAN 1 Bantul" })).toBeVisible();
    await expectNoSeriousViolations(page, "/");
  });

  test("login page has no serious violations", async ({ page }) => {
    await page.goto("/en/login");
    await expect(page.locator("#login-email")).toBeVisible();
    await expectNoSeriousViolations(page, "/en/login");
  });

  test("events list has no serious violations", async ({ page }) => {
    await page.goto("/en/events");
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await expectNoSeriousViolations(page, "/en/events");
  });

  test("wizard first step has no serious violations", async ({ page }) => {
    await page.goto("/en/register/pendaftaran-sintesa-2026");
    await expect(page.getByLabel(/Full name/)).toBeVisible();
    await expectNoSeriousViolations(page, "wizard step 1");
  });

  test("blog detail has no serious violations", async ({ page }) => {
    await page.goto("/en/blog");
    await page.getByRole("link", { name: /Read more/ }).first().click();
    await expect(page.locator("h1").first()).toBeVisible();
    await expectNoSeriousViolations(page, "blog detail");
  });
});
