// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getMe: vi.fn(),
  remember: vi.fn(),
  theme: { current: "system" as string | undefined },
}));

vi.mock("convex/react", () => ({
  useQuery: () => mocks.getMe(),
  useMutation: () => mocks.remember,
}));
vi.mock("next-themes", () => ({
  useTheme: () => ({ theme: mocks.theme.current }),
}));

import { EmailPrefsSync } from "./EmailPrefsSync";
import idMessages from "../../../messages/id.json";
import enMessages from "../../../messages/en.json";

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  mocks.getMe.mockReset();
  mocks.remember.mockReset();
  mocks.remember.mockResolvedValue(null);
  mocks.theme.current = "system";
});

function renderSync(locale: "id" | "en" = "id") {
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? enMessages : idMessages}>
      <EmailPrefsSync />
    </NextIntlClientProvider>,
  );
}

const meUser = { _id: "u1", email: "user@example.com", role: "pending", preferredLocale: "id" };

describe("EmailPrefsSync", () => {
  it("does nothing while loading, signed out, or email-less", () => {
    mocks.getMe.mockReturnValue(undefined);
    renderSync();
    expect(mocks.remember).not.toHaveBeenCalled();
    cleanup();

    mocks.getMe.mockReturnValue(null);
    renderSync();
    expect(mocks.remember).not.toHaveBeenCalled();
    cleanup();

    mocks.getMe.mockReturnValue({ ...meUser, email: null });
    renderSync();
    expect(mocks.remember).not.toHaveBeenCalled();
  });

  it("captures normalized prefs once for a signed-in user", () => {
    mocks.getMe.mockReturnValue(meUser);
    const view = renderSync();
    expect(mocks.remember).toHaveBeenCalledTimes(1);
    expect(mocks.remember).toHaveBeenCalledWith({
      email: "user@example.com",
      locale: "id",
      theme: "system",
      origin: window.location.origin,
    });
    view.rerender(
      <NextIntlClientProvider locale="id" messages={idMessages}>
        <EmailPrefsSync />
      </NextIntlClientProvider>,
    );
    expect(mocks.remember).toHaveBeenCalledTimes(1);
  });

  it("uses en locale and dark theme when selected", () => {
    mocks.getMe.mockReturnValue(meUser);
    mocks.theme.current = "dark";
    renderSync("en");
    expect(mocks.remember).toHaveBeenCalledWith(
      expect.objectContaining({ locale: "en", theme: "dark" }),
    );
  });

  it("resends when the theme changes", () => {
    mocks.getMe.mockReturnValue(meUser);
    const view = renderSync();
    expect(mocks.remember).toHaveBeenCalledTimes(1);
    mocks.theme.current = "light";
    view.rerender(
      <NextIntlClientProvider locale="id" messages={idMessages}>
        <EmailPrefsSync />
      </NextIntlClientProvider>,
    );
    expect(mocks.remember).toHaveBeenCalledTimes(2);
    expect(mocks.remember).toHaveBeenLastCalledWith(expect.objectContaining({ theme: "light" }));
  });

  it("retries after a failed capture when a dependency changes", async () => {
    mocks.getMe.mockReturnValue(meUser);
    mocks.remember.mockRejectedValueOnce(new Error("down"));
    mocks.remember.mockResolvedValue(null);
    const view = renderSync();
    await new Promise((r) => setTimeout(r, 10));
    expect(mocks.remember).toHaveBeenCalledTimes(1);
    mocks.theme.current = "dark";
    view.rerender(
      <NextIntlClientProvider locale="id" messages={idMessages}>
        <EmailPrefsSync />
      </NextIntlClientProvider>,
    );
    expect(mocks.remember).toHaveBeenCalledTimes(2);
    expect(mocks.remember).toHaveBeenLastCalledWith(expect.objectContaining({ theme: "dark" }));
  });
});
