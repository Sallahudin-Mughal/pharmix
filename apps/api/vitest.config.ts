import { defineConfig } from "vitest/config";

// Database-free tests. PostgreSQL suites use vitest.integration.config.ts.
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts", "next/**/*.test.ts"],
    environment: "node",
  },
});
