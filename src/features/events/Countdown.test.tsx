// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Countdown } from "./Countdown";
import idMessages from "../../../messages/id.json";
import enMessages from "../../../messages/en.json";
import { formats } from "../../i18n/request";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const TARGET = Date.UTC(2027, 0, 10, 3, 0, 0);

function renderCountdown(locale: "id" | "en", now: number, target = TARGET) {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? enMessages : idMessages} formats={formats} timeZone="Asia/Jakarta">
      <Countdown target={target} locale={locale} />
    </NextIntlClientProvider>,
  );
}

describe("Countdown", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it("renders Indonesian labels and parts for a future target", () => {
    // 1 day, 2 hours, 3 minutes, 4 seconds before target.
    const now = TARGET - ((1 * 24 + 2) * 3600 + 3 * 60 + 4) * 1000;
    renderCountdown("id", now);
    expect(screen.getByText("hari")).toBeInTheDocument();
    expect(screen.getByText("jam")).toBeInTheDocument();
    expect(screen.getByText("mnt")).toBeInTheDocument();
    expect(screen.getByText("dtk")).toBeInTheDocument();
    expect(screen.getByText("1")).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByText("4")).toBeInTheDocument();
  });

  it("renders English labels for en locale", () => {
    const now = TARGET - 3600_000;
    renderCountdown("en", now);
    expect(screen.getByText("days")).toBeInTheDocument();
    expect(screen.getByText("hrs")).toBeInTheDocument();
    expect(screen.getByText("min")).toBeInTheDocument();
    expect(screen.getByText("sec")).toBeInTheDocument();
  });

  it("clamps past targets to zero parts", () => {
    renderCountdown("id", TARGET + 60_000);
    // All four cells render 0.
    expect(screen.getAllByText("0")).toHaveLength(4);
  });

  it("ticks every second", () => {
    const now = TARGET - 10_000;
    renderCountdown("id", now);
    expect(screen.getByText("10")).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByText("7")).toBeInTheDocument();
  });

  it("always shows the formatted target date", () => {
    renderCountdown("id", TARGET - 1000);
    expect(screen.getByText(/10 Januari 2027/)).toBeInTheDocument();
  });
});
