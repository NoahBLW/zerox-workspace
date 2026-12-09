import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      { test: { name: "core", root: "./packages/core", include: ["src/**/*.test.ts"], environment: "node" } },
      { test: { name: "ui", root: "./packages/ui", include: ["src/**/*.test.ts"], environment: "node" } },
      { test: { name: "web", root: "./apps/web", include: ["src/**/*.test.ts"], environment: "node" } },
    ],
  },
});
