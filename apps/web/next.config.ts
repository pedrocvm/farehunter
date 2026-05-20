import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // @farehunter/core and @farehunter/config are used in client components → transpile.
  // @farehunter/db wraps Prisma (native binaries) → must be external, never bundled.
  transpilePackages: ['@farehunter/core', '@farehunter/config'],
  serverExternalPackages: ['@farehunter/db', '@prisma/client'],
  eslint: {
    // ESLint is run separately via `pnpm lint` — skip during Next.js build to
    // avoid duplicate checks and keep CI build times fast.
    ignoreDuringBuilds: true,
  },
}

export default nextConfig
