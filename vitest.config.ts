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
      // Measured baseline (2026-12-12 reaudit round 5): 82.4% statements /
      // 84.4% lines / 76.1% functions / 73.2% branches overall; convex
      // scoped lines 94.7%. The reaudit rounds restored a large UI
      // surface (operator console, RSVP door scanner, staff/media
      // editors); async RSC pages in src/app stay E2E-covered instead of
      // unit-covered. Thresholds sit a few points below the measured
      // values to catch regressions without flaking.
      thresholds: {
        statements: 82,
        lines: 84,
        functions: 76,
        branches: 72,
        "convex/**/*.ts": { statements: 90, lines: 94, functions: 90, branches: 80 },
        "src/lib/**/*.ts": { statements: 90, lines: 90 },
      },
    },
  },
});
