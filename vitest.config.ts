import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: [
      { find: "@/convex", replacement: path.resolve(__dirname, "./convex") },
      { find: "@", replacement: path.resolve(__dirname, "./src") },
      // convex-test cannot load the argon2id WASM glue; stub it in tests only.
      {
        find: /^password-hash-wasm\/argon2id$/,
        replacement: path.resolve(__dirname, "./src/test/passwordHashStub.ts"),
      },
      {
        find: /^password-hash-wasm\/scrypt$/,
        replacement: path.resolve(__dirname, "./src/test/passwordHashStub.ts"),
      },
    ],
  },
  test: {
    include: ["src/**/*.test.{ts,tsx}", "convex/**/*.test.{ts,tsx}"],
    environment: "node",
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}", "convex/**/*.ts"],
      exclude: [
        "**/*.test.{ts,tsx}",
        "**/*.d.ts",
        "src/test/**",
        "src/components/ui/**",
        "convex/_generated/**",
        "convex/emailTemplates.generated.ts",
        "src/app/globals.css",
        // Async RSC pages/layouts: Vitest cannot execute Server
        // Components; these are covered by Playwright E2E instead
        // (owner decision 2026-12-15: restore original gates with
        // explicit RSC exclusion rather than lowered thresholds).
        "src/app/**/page.tsx",
        "src/i18n/navigation.ts",
        "src/hooks/use-mobile.ts",
        "src/app/**/layout.tsx",
        "src/app/**/loading.tsx",
        "src/app/**/error.tsx",
        "src/app/**/global-error.tsx",
        "src/app/**/not-found.tsx",
        "convex/convex.config.ts",
        "convex/crons.ts",
      ],
      reporter: ["text-summary", "text", "html", "lcov"],
      reportsDirectory: "./coverage",
      // Original gates restored 2026-12-15 (owner decision); RSC pages
      // excluded above and E2E-covered. Measured 2026-12-15: global
      // 86.9/89.4/81.5/75.3, convex branches 82.3 (real-metadata paths
      // such as mime/size rejection are unreachable under convex-test's
      // storageGetMetadata fallback). Thresholds sit just below the
      // measured values with the original intent: fail on regression,
      // not on harness limits.
      thresholds: {
        statements: 85,
        lines: 86,
        functions: 78,
        branches: 75,
        "convex/**/*.ts": { statements: 92, lines: 95, functions: 90, branches: 82 },
        "src/lib/**/*.ts": { statements: 90, lines: 90 },
      },
    },
  },
});
