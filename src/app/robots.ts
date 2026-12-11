import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/dashboard", "/operator", "/en/dashboard", "/en/operator", "/api/"],
    },
    sitemap: [
      "https://osis.farel.is-a.dev/sitemap.xml",
      "https://osis.sman1bantul.sch.id/sitemap.xml",
    ],
  };
}
