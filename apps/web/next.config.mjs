import { existsSync } from "node:fs";
import { resolve } from "node:path";
import constants from "next/constants.js";

const localEnv = resolve(process.cwd(), "../../.env");
if (process.env.NODE_ENV === "development" && existsSync(localEnv)) {
  process.loadEnvFile(localEnv);
}

/** @type {(phase: string) => import('next').NextConfig} */
const nextConfig = (phase) => ({
  // Keep production builds from replacing chunks used by the running dev server.
  distDir: phase === constants.PHASE_DEVELOPMENT_SERVER ? ".next-dev" : ".next",
  outputFileTracingRoot: resolve(process.cwd(), "../.."),
  serverExternalPackages: ["@prisma/client", "sharp"],
  reactStrictMode: true,
  poweredByHeader: false,
  // Linting is owned by the root flat config (`pnpm lint`); `next build` should
  // not try to rediscover it. Type checking still runs during the build.
  eslint: { ignoreDuringBuilds: true },
  // The design tokens live in a workspace package and are imported as CSS.
  transpilePackages: ["@pharmix/ui"],
});

export default nextConfig;
