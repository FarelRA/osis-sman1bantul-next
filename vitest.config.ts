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
      ],
      reporter: ["text-summary", "text", "html", "lcov"],
      reportsDirectory: "./coverage",
      // Measured baseline (2026-12-12): 87.6% statements / 88.8% lines
      // overall; 95.4% lines excluding async RSC pages in src/app (covered
      // by Playwright E2E instead, per the Next.js testing guide) and the
      // deploy-time convex config files. Thresholds sit a few points below
      // the measured values to catch regressions without flaking.
      thresholds: {
        statements: 85,
        lines: 86,
        functions: 78,
        branches: 75,
        "convex/**/*.ts": { statements: 92, lines: 95, functions: 90, branches: 85 },
        "src/lib/**/*.ts": { statements: 90, lines: 90 },
      },
    },
  },
});
