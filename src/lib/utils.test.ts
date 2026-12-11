import { describe, expect, it } from "vitest";
import { cn } from "./utils";

describe("cn", () => {
  it("joins truthy class names and drops falsy ones", () => {
    expect(cn("a", false && "b", "c")).toBe("a c");
    expect(cn("a", undefined, null, "b")).toBe("a b");
  });

  it("resolves conflicting tailwind classes in favor of the last", () => {
    expect(cn("p-2", "p-4")).toBe("p-4");
    expect(cn("text-red-500", "text-blue-500")).toBe("text-blue-500");
  });

  it("handles arrays and objects", () => {
    expect(cn(["a", "b"], { c: true, d: false })).toBe("a b c");
  });

  it("empty input yields empty string", () => {
    expect(cn()).toBe("");
    expect(cn("")).toBe("");
  });
});
