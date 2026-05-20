import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  transpilePackages: ['@farehunter/core', '@farehunter/config', '@farehunter/db'],
  eslint: {
    // ESLint is run separately via `pnpm lint` — skip during Next.js build to
    // avoid duplicate checks and keep CI build times fast.
    ignoreDuringBuilds: true,
  },
}

export default nextConfig
