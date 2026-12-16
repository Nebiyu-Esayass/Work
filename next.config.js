/** @type {import('next').NextConfig} */
const nextConfig = {
  // Security headers are applied in middleware.ts for full route control
  // Vercel enforces HTTPS automatically on custom domains and *.vercel.app
  reactStrictMode: true,
  // Disable powered-by header to reduce fingerprinting
  poweredByHeader: false,
};

export default nextConfig;
