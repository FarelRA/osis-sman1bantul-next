import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", () => ({
  getRequestConfig: (fn: (args: { requestLocale: Promise<string | undefined> }) => Promise<unknown>) => fn,
}));

import getRequestConfig from "./request";
import { formats } from "./request";
import idMessages from "../../messages/id.json";
import enMessages from "../../messages/en.json";

type Cfg = { locale: string; messages: unknown; formats: unknown; timeZone: string; now?: unknown };

async function load(requested: string | undefined): Promise<Cfg> {
  const fn = getRequestConfig as unknown as (args: {
    requestLocale: Promise<string | undefined>;
  }) => Promise<Cfg>;
  return fn({ requestLocale: Promise.resolve(requested) });
}

describe("request config", () => {
  it("en loads English messages", async () => {
    const cfg = await load("en");
    expect(cfg.locale).toBe("en");
    expect(cfg.messages).toBe(enMessages);
  });

  it("id loads Indonesian messages", async () => {
    const cfg = await load("id");
    expect(cfg.locale).toBe("id");
    expect(cfg.messages).toBe(idMessages);
  });

  it("unknown, empty, and missing locales fall back to id", async () => {
    expect((await load("fr")).locale).toBe("id");
    expect((await load("")).locale).toBe("id");
    expect((await load(undefined)).locale).toBe("id");
    expect((await load("EN")).messages).toBe(idMessages);
  });

  it("always uses Asia/Jakarta and exposes the shared formats object", async () => {
    const cfg = await load("en");
    expect(cfg.timeZone).toBe("Asia/Jakarta");
    expect(cfg.formats).toBe(formats);
    expect(cfg.now).toBeUndefined();
  });
});

describe("formats", () => {
  it("dateTime short and long shapes", () => {
    expect(formats.dateTime.short).toEqual({ day: "numeric", month: "short", year: "numeric" });
    expect(formats.dateTime.long).toEqual({
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  });

  it("number compact and currency idr shapes", () => {
    expect(formats.number.compact).toEqual({ notation: "compact", maximumFractionDigits: 1 });
    expect(formats.currency.idr).toEqual({
      style: "currency",
      currency: "IDR",
      maximumFractionDigits: 0,
    });
  });
});
