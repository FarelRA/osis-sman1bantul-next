import { expect, test } from "@playwright/test";

test.describe("registration wizard (simple form)", () => {
  test("completes registration end-to-end", async ({ page }) => {
    const suffix = String(Date.now()).slice(-6);
    const phone = `0812999${suffix}`;
    await page.goto("/en/register/pendaftaran-sintesa-2026");
    await page.getByLabel(/Full name/).fill("Playwright Tester");
    await page.getByLabel(/WhatsApp number/).fill(phone);
    await page.getByLabel(/School/).fill("SMPN 1 Bantul");
    await page.getByRole("button", { name: "Continue" }).click();

    await page.getByLabel(/Shirt size/).click();
    await page.getByRole("option", { name: "M", exact: true }).click();
    await page.getByRole("button", { name: "Continue" }).click();

    await expect(page.getByText("Registration verified")).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText(/REG-[0-9A-F]+/).first()).toBeVisible();
  });

  test("status page resolves a code", async ({ page }) => {
    await page.goto("/en/register/pendaftaran-sintesa-2026/status/REG-0000000000");
    await expect(page.getByText(/not found/i)).toBeVisible();
  });
});
