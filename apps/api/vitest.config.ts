import { defineConfig } from "vitest/config";

/**
 * Unit tests only: no DI, no database. Integration tests boot the real Nest
 * application and live in `test/` behind their own config
 * (`vitest.integration.config.ts`), because they need SWC decorator metadata.
 */
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
});
