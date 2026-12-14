import constants from "next/constants.js";

/** @type {(phase: string) => import('next').NextConfig} */
const nextConfig = (phase) => ({
  // Keep production builds from replacing chunks used by the running dev server.
  distDir: phase === constants.PHASE_DEVELOPMENT_SERVER ? ".next-dev" : ".next",
  reactStrictMode: true,
  poweredByHeader: false,
  // Linting is owned by the root flat config (`pnpm lint`); `next build` should
  // not try to rediscover it. Type checking still runs during the build.
  eslint: { ignoreDuringBuilds: true },
  // The design tokens live in a workspace package and are imported as CSS.
  transpilePackages: ["@pharmix/ui"],
  async rewrites() {
    const upstream = process.env.API_PROXY_ORIGIN?.trim();
    if (!upstream) return [];

    const url = new URL(upstream);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    ) {
      throw new Error("API_PROXY_ORIGIN must be an HTTP(S) origin without a path or credentials.");
    }

    return [{ source: "/api/v1/:path*", destination: `${url.origin}/api/v1/:path*` }];
  },
});

export default nextConfig;
