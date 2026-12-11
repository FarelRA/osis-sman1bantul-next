import { describe, expect, it } from "vitest";
import robots from "./robots";

describe("robots", () => {
  it("allows everything except dashboard and api, lists both host sitemaps", () => {
    expect(robots()).toEqual({
      rules: {
        userAgent: "*",
        allow: "/",
        disallow: ["/dashboard", "/en/dashboard", "/api/"],
      },
      sitemap: [
        "https://osis.farel.is-a.dev/sitemap.xml",
        "https://osis.sman1bantul.sch.id/sitemap.xml",
      ],
    });
  });

  it("never disallows the public site and never references a www host", () => {
    const out = JSON.stringify(robots());
    expect(out).not.toContain("www.");
  });
});
