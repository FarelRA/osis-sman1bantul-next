import { expect, test } from "@playwright/test";

/**
 * Passkey sign-in is enrolment-only: accounts are created by
 * email+password registration (email verification), then enrol a passkey
 * while signed in. There is no passkey registration path, so an unknown
 * email gets a plain error and stays on the login page. (Successful
 * passkey sign-in after enrolment is covered by the convex-test suite's
 * start-ceremony checks and manual headed verification; CI has no
 * mailbox or hardware authenticator.)
 */
test.describe("passkey sign-in (enrolled accounts only)", () => {
  test("unknown email does not create an account", async ({ page }) => {
    await page.goto("/en/login");
    const email = `e2e${Date.now().toString().slice(-8)}@example.com`;
    await page.locator("#passkey-email").fill(email);
    await page.getByRole("button", { name: /passkey/i }).click();

    await expect(page.getByText(/Something went wrong/)).toBeVisible({
      timeout: 15_000,
    });
    await expect(page).toHaveURL(/\/en\/login$/);
  });
});
