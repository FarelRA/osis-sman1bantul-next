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
  },
});
