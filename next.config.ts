import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  // Automatic trailing-slash redirects disabled; src/proxy.ts handles
  // trailing slashes itself (the school-domain proxy 500s on 3xx).
  skipTrailingSlashRedirect: true,
  cacheComponents: true,
  experimental: {
    // Dev-only: don't run automatic Instant UI validation on every route
    // (it errors on this app's client providers in dev; production is
    // unaffected). Routes opt in explicitly with `export const instant`.
    instantInsights: { validationLevel: "manual-warning" },
  },
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "*.convex.cloud" },
      { protocol: "https", hostname: "*.convex.site" },
    ],
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "geolocation=(), microphone=(), camera=(self)",
          },
        ],
      },
    ];
  },
};

export default withNextIntl(nextConfig);
