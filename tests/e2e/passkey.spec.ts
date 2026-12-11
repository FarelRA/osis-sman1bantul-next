import { expect, test } from "@playwright/test";

/**
 * Passkey sign-up against the dev deployment with a CDP virtual
 * authenticator (no hardware key in CI). Proves the username+passkey
 * method wiring (SSR allowlist, RP/origin env, hook) end-to-end:
 * register -> authenticated session -> /admin pending-role view.
 */
// Full Chromium (not headless shell): virtual WebAuthn authenticator
// ceremonies require the full build's WebAuthn implementation.
test.use({ launchOptions: { channel: "chromium" } });

// Headless CI: conditional-mediation autofill deadlocks against the virtual
// authenticator (verified locally 2026-12-11). Run headed locally instead:
//   pnpm exec playwright test tests/e2e/passkey.spec.ts --headed
const isCI = Boolean(process.env.CI);

test.describe("passkey sign-in (virtual authenticator)", () => {
  test("registers a passkey account and lands on admin (pending)", async ({
    page,
  }) => {
    test.skip(
      isCI,
      "Headless CI: conditional-mediation autofill deadlocks against the virtual authenticator. Run headed locally (see file header).",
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
    await page.getByLabel("Username").fill(username);
    await page.getByRole("button", { name: /passkey/i }).click();

    // Authenticated via the new passkey account -> /admin, pending role card.
    await expect(page.getByText(/Waiting for an admin|Menunggu persetujuan/)).toBeVisible({
      timeout: 30_000,
    });
    await expect(page).toHaveURL(/\/en\/admin$/);
  });
});
