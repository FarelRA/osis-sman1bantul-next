// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  record: vi.fn(),
  pathname: { current: "/acara" as string | null },
}));

vi.mock("next/navigation", () => ({
  usePathname: () => mocks.pathname.current,
}));
vi.mock("convex/react", () => ({
  useMutation: () => mocks.record,
  useQuery: vi.fn(),
}));

import { PageViewTracker } from "./PageViewTracker";

afterEach(() => {
  cleanup();
  mocks.record.mockReset();
  mocks.pathname.current = "/acara";
});

beforeEach(() => {
  mocks.record.mockResolvedValue(null);
  window.history.pushState({}, "", "/acara?utm_source=ig&utm_medium=social&utm_campaign=launch");
  Object.defineProperty(document, "referrer", { value: "https://www.google.com/", configurable: true });
});

describe("PageViewTracker", () => {
  it("records path, referrer, and UTM params once per pathname", () => {
    render(<PageViewTracker />);
    expect(mocks.record).toHaveBeenCalledTimes(1);
    expect(mocks.record).toHaveBeenCalledWith({
      path: "/acara",
      referrer: "https://www.google.com/",
      utm: { source: "ig", medium: "social", campaign: "launch" },
    });
  });

  it("does not resend for the same pathname on rerender", () => {
    const view = render(<PageViewTracker />);
    view.rerender(<PageViewTracker />);
    expect(mocks.record).toHaveBeenCalledTimes(1);
  });

  it("sends again after navigation to a new pathname", () => {
    const view = render(<PageViewTracker />);
    mocks.pathname.current = "/blog";
    view.rerender(<PageViewTracker />);
    expect(mocks.record).toHaveBeenCalledTimes(2);
    expect(mocks.record).toHaveBeenLastCalledWith(
      expect.objectContaining({ path: "/blog" }),
    );
  });

  it("ignores null pathname", () => {
    mocks.pathname.current = null;
    render(<PageViewTracker />);
    expect(mocks.record).not.toHaveBeenCalled();
  });

  it("passes undefined utm fields when params are absent", () => {
    window.history.pushState({}, "", "/tentang");
    mocks.pathname.current = "/tentang";
    render(<PageViewTracker />);
    expect(mocks.record).toHaveBeenCalledWith(
      expect.objectContaining({
        path: "/tentang",
        utm: { source: undefined, medium: undefined, campaign: undefined },
      }),
    );
  });

  it("swallows record failures without throwing", async () => {
    mocks.record.mockRejectedValue(new Error("offline"));
    render(<PageViewTracker />);
    // Let the microtask queue drain; an unhandled rejection would fail the run.
    await new Promise((r) => setTimeout(r, 20));
    expect(mocks.record).toHaveBeenCalledTimes(1);
  });
});
