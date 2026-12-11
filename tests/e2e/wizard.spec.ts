import { expect, test } from "@playwright/test";

test.describe("registration wizard (simple form)", () => {
  test("completes registration end-to-end and the status page resolves the code", async ({ page }) => {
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
    const codeText = await page.getByText(/REG-[0-9A-F]+/).first().textContent();
    const code = codeText?.match(/REG-[0-9A-F]+/)?.[0];
    expect(code, "completion must show a registration code").toBeTruthy();

    await page.goto(`/en/register/pendaftaran-sintesa-2026/status/${code}`);
    await expect(page.getByText("Registration verified")).toBeVisible({ timeout: 15_000 });
  });

  test("status page reports unknown codes as not found", async ({ page }) => {
    await page.goto("/en/register/pendaftaran-sintesa-2026/status/REG-0000000000");
    await expect(page.getByText(/not found/i)).toBeVisible();
  });

  test("reopening the wizard URL mid-flow preserves entered values", async ({ page }) => {
    // The wizard page has no language switcher (standalone page); reopening
    // the URL in the same browser carries the localStorage claim plus the
    // debounced autosave. The resolved locale follows detection/cookie, so
    // assert on whichever name label renders.
    const suffix = String(Date.now()).slice(-6);
    await page.goto("/en/register/pendaftaran-sintesa-2026");
    await page.getByLabel(/Full name/).fill("Locale Tester");
    await page.getByLabel(/WhatsApp number/).fill(`0812999${suffix}`);
    // Wait for the debounced autosave to persist values server-side.
    await page.waitForTimeout(2000);
    await page.goto("/register/pendaftaran-sintesa-2026");
    const nameInput = page.getByLabel(/Full name|Nama Lengkap/i);
    await expect(nameInput).toHaveValue("Locale Tester", { timeout: 15_000 });
  });

  test("restore link recovers the registration in a fresh browser context", async ({ page, browser }) => {
    const suffix = String(Date.now()).slice(-6);
    await page.goto("/en/register/pendaftaran-sintesa-2026");
    await page.getByLabel(/Full name/).fill("Restore Tester");
    await page.getByLabel(/WhatsApp number/).fill(`0812888${suffix}`);
    await page.getByLabel(/School/).fill("SMPN 1 Bantul");
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByLabel(/Shirt size/).click();
    await page.getByRole("option", { name: "L", exact: true }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("Registration verified")).toBeVisible({ timeout: 15_000 });

    await page.getByRole("button", { name: /restore link/i }).click();
    const restoreButton = page.getByRole("button", { name: /\/en\/restore\// });
    await expect(restoreButton).toBeVisible({ timeout: 15_000 });
    const restoreUrl = (await restoreButton.textContent())?.trim();
    expect(restoreUrl).toMatch(/\/en\/restore\/[0-9a-f]+/);

    const freshContext = await browser.newContext();
    const freshPage = await freshContext.newPage();
    await freshPage.goto(restoreUrl!);
    await expect(freshPage.getByText("Registration verified")).toBeVisible({ timeout: 15_000 });
    await freshContext.close();
  });
});
