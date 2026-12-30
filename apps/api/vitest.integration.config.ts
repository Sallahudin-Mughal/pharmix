import swc from "unplugin-swc";
import { defineConfig } from "vitest/config";

// Exercise the Next.js request handler and real PostgreSQL through Supertest.
export default defineConfig({
  plugins: [swc.vite({ tsconfigFile: "./tsconfig.json" })],
  test: {
    include: ["test/**/*.integration.test.ts"],
    environment: "node",
    setupFiles: ["./test/setup.ts"],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    pool: "forks",
    poolOptions: { forks: { singleFork: true } },
  },
});
