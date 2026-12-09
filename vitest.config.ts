import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      { test: { name: "core", root: "./packages/core", include: ["src/**/*.test.ts"], environment: "node" } },
      { test: { name: "ui", root: "./packages/ui", include: ["src/**/*.test.ts"], environment: "node" } },
      { test: { name: "web", root: "./apps/web", include: ["src/**/*.test.ts"], environment: "node" } },
      // Needs the local Supabase stack; run with `npm run test:db`, excluded from `npm test`.
      {
        test: {
          name: "db",
          root: ".",
          include: ["tests/db/**/*.test.ts"],
          environment: "node",
          testTimeout: 20_000,
          hookTimeout: 30_000,
        },
      },
    ],
  },
});
