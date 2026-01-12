/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // API routes will be in pages/api directory
  webpack: (config, { isServer }) => {
    if (isServer) {
      // Fix for node-fetch in Next.js
      config.externals = [...(config.externals || []), "form-data"];
    }
    return config;
  },
  // Add empty turbopack config to silence warning
  turbopack: {},
};

module.exports = nextConfig;
