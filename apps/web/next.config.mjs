/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Linting is owned by the root flat config (`pnpm lint`); `next build` should
  // not try to rediscover it. Type checking still runs during the build.
  eslint: { ignoreDuringBuilds: true },
  // The design tokens live in a workspace package and are imported as CSS.
  transpilePackages: ["@pharmix/ui"],
};

export default nextConfig;
