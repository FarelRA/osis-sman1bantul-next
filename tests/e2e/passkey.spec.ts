import { expect, test } from "@playwright/test";

/**
 * Passkey sign-up against the dev deployment with a CDP virtual
 * authenticator (no hardware key in CI). Proves the username+passkey
 * method wiring (SSR allowlist, RP/origin env, hook) end-to-end:
 * register -> authenticated session -> /dashboard pending-role view.
 */
// Browser is configured in playwright.config.ts (Helium locally, bundled
// Chromium in CI). Virtual WebAuthn authenticator via CDP below.

// Conditional-mediation autofill deadlocks against the virtual
// authenticator in headless Chromium (verified 2026-12-11); it completes
// headed (Helium under Xvfb locally). In CI (headless) always skip; locally
// run explicitly:
//   PW_PASSKEY_HEADED=1 xvfb-run -a pnpm exec playwright test tests/e2e/passkey.spec.ts --headed
const headedEnabled = process.env.PW_PASSKEY_HEADED === "1";

test.describe("passkey sign-in (virtual authenticator)", () => {
  test("registers a passkey account and lands on admin (pending)", async ({
    page,
  }) => {
    test.skip(
      !headedEnabled,
      "Set PW_PASSKEY_HEADED=1 and run headed (see file header); headless virtual-authenticator conditional mediation deadlocks.",
    );
    const session = await page.context().newCDPSession(page);
    await session.send("WebAuthn.enable");
    await session.send("WebAuthn.addVirtualAuthenticator", {
      options: {
        protocol: "ctap2",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });

    await page.goto("/en/login");
    const username = `e2e${Date.now().toString().slice(-8)}`;
    await page.locator("#passkey-username").fill(username);
    await page.getByRole("button", { name: /passkey/i }).click();

    // Authenticated via the new passkey account -> /dashboard, pending role card.
    await expect(page.getByText(/Waiting for an admin|Menunggu persetujuan/)).toBeVisible({
      timeout: 30_000,
    });
    await expect(page).toHaveURL(/\/en\/dashboard$/);
  });
});
