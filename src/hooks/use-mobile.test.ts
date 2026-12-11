// @vitest-environment happy-dom
import "@testing-library/jest-dom/vitest";
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useIsMobile } from "./use-mobile";

type Listener = () => void;

function mockViewport(width: number) {
  const listeners = new Set<Listener>();
  Object.defineProperty(window, "innerWidth", { value: width, configurable: true });
  const mql = {
    matches: width < 768,
    media: "(max-width: 767px)",
    onchange: null,
    addEventListener: (_: string, fn: Listener) => listeners.add(fn),
    removeEventListener: (_: string, fn: Listener) => listeners.delete(fn),
    addListener: (fn: Listener) => listeners.add(fn),
    removeListener: (fn: Listener) => listeners.delete(fn),
    dispatchEvent: () => false,
  };
  vi.stubGlobal("matchMedia", vi.fn(() => mql));
  return {
    setWidth(next: number) {
      Object.defineProperty(window, "innerWidth", { value: next, configurable: true });
      mql.matches = next < 768;
      for (const fn of listeners) fn();
    },
    listenerCount: () => listeners.size,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useIsMobile", () => {
  it("is false at desktop width and true below the 768 breakpoint", () => {
    mockViewport(1280);
    const desktop = renderHook(() => useIsMobile());
    expect(desktop.result.current).toBe(false);
    desktop.unmount();

    mockViewport(767);
    const mobile = renderHook(() => useIsMobile());
    expect(mobile.result.current).toBe(true);
    mobile.unmount();

    mockViewport(768);
    const edge = renderHook(() => useIsMobile());
    expect(edge.result.current).toBe(false);
  });

  it("reacts to resize notifications and cleans up listeners on unmount", () => {
    const vp = mockViewport(1280);
    const hook = renderHook(() => useIsMobile());
    expect(hook.result.current).toBe(false);
    expect(vp.listenerCount()).toBeGreaterThan(0);
    act(() => vp.setWidth(500));
    expect(hook.result.current).toBe(true);
    act(() => vp.setWidth(1024));
    expect(hook.result.current).toBe(false);
    hook.unmount();
    expect(vp.listenerCount()).toBe(0);
  });
});
