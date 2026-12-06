import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* Nonce-based strict CSP requires dynamic per-request rendering rather than static PPR/cacheComponents */
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
