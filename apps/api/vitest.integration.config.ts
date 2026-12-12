import swc from "unplugin-swc";
import { defineConfig } from "vitest/config";

/**
 * Integration tests boot the real Nest application against a real Postgres
 * cluster (port 5433 locally, the CI service in Actions). They need SWC because
 * Nest dependency injection relies on decorator metadata that esbuild drops.
 */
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
