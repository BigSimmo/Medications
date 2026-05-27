import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    globals: false,
    fileParallelism: false,
    hookTimeout: 30_000,
    testTimeout: 30_000,
    exclude: ["tests/**", "**/node_modules/**"],
  },
});
