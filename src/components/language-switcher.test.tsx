// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  pathname: { current: "/" },
  push: vi.fn(),
  setPreferredLocale: vi.fn(),
  resolveSlug: { current: undefined as unknown },
  isAuthenticated: false,
}));

vi.mock("next/navigation", () => ({
  usePathname: () => mocks.pathname.current,
  useRouter: () => ({ push: mocks.push }),
}));
vi.mock("convex/react", () => ({
  useMutation: () => mocks.setPreferredLocale,
  useConvexAuth: () => ({ isAuthenticated: mocks.isAuthenticated }),
  useQuery: () => mocks.resolveSlug.current,
}));

import { LanguageSwitcher } from "./language-switcher";
import idMessages from "../../messages/id.json";
import enMessages from "../../messages/en.json";

afterEach(() => {
  cleanup();
  mocks.push.mockReset();
  mocks.setPreferredLocale.mockReset();
  mocks.setPreferredLocale.mockResolvedValue(null);
  mocks.isAuthenticated = false;
  mocks.resolveSlug.current = undefined;
  mocks.pathname.current = "/";
  window.history.pushState({}, "", "/");
});

function renderSwitcher(locale: "id" | "en") {
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? enMessages : idMessages}>
      <LanguageSwitcher />
    </NextIntlClientProvider>,
  );
}

async function switchFrom(locale: "id" | "en", path: string, suffix = "") {
  mocks.pathname.current = path;
  window.history.pushState({}, "", path + suffix);
  renderSwitcher(locale);
  await userEvent.click(screen.getByRole("button"));
  return mocks.push.mock.calls.at(-1)?.[0] as string;
}

describe("LanguageSwitcher", () => {
  it("id home shows EN button and navigates to /en", async () => {
    const target = await switchFrom("id", "/");
    expect(screen.getByRole("button")).toHaveAccessibleName("EN: Switch to English");
    expect(target).toBe("/en");
  });

  it("en home shows ID and navigates to /", async () => {
    const target = await switchFrom("en", "/en");
    expect(target).toBe("/");
  });

  it.each([
    // [fromLocale, fromPath, expected]
    ["id", "/tentang", "/en/about"],
    ["en", "/en/about", "/tentang"],
    ["id", "/kontak", "/en/contact"],
    ["en", "/en/contact", "/kontak"],
    ["id", "/acara/puncak-2026", "/en/events/puncak-2026"],
    ["en", "/en/events/puncak-2026", "/acara/puncak-2026"],
    ["id", "/ekskul/paskibra", "/en/clubs/paskibra"],
    ["en", "/en/clubs/paskibra", "/ekskul/paskibra"],
    ["id", "/komunitas/robotik", "/en/communities/robotik"],
    ["id", "/sekbid", "/en/sekbid"],
    ["en", "/en/sekbid", "/sekbid"],
    ["id", "/blog/judul-berita", "/en/blog/judul-berita"],
    ["id", "/dashboard/forms", "/en/dashboard/forms"],
    ["en", "/en/dashboard", "/dashboard"],
    ["id", "/register/form-sintesa", "/en/register/form-sintesa"],
  ] as const)("maps %s %s to %s", async (locale, path, expected) => {
    expect(await switchFrom(locale, path)).toBe(expected);
  });

  it("writes the NEXT_LOCALE cookie for the next locale", async () => {
    await switchFrom("id", "/tentang");
    expect(document.cookie).toContain("NEXT_LOCALE=en");
    cleanup();
    await switchFrom("en", "/en/about");
    expect(document.cookie).toContain("NEXT_LOCALE=id");
  });

  it("persists the preference only when authenticated", async () => {
    await switchFrom("id", "/");
    expect(mocks.setPreferredLocale).not.toHaveBeenCalled();
    cleanup();
    mocks.isAuthenticated = true;
    await switchFrom("id", "/");
    expect(mocks.setPreferredLocale).toHaveBeenCalledWith({ locale: "en" });
  });

  it("preserves query string and hash across the switch", async () => {
    const target = await switchFrom("id", "/acara", "?tab=semua#daftar");
    expect(target).toBe("/en/events?tab=semua#daftar");
  });

  it("translates the detail slug to the target locale slug when resolved", async () => {
    mocks.resolveSlug.current = { id: "acara-puncak", en: "summit-day" };
    expect(await switchFrom("id", "/acara/acara-puncak")).toBe("/en/events/summit-day");
    cleanup();
    mocks.resolveSlug.current = { id: "acara-puncak", en: "summit-day" };
    expect(await switchFrom("en", "/en/events/summit-day")).toBe("/acara/acara-puncak");
  });
});
