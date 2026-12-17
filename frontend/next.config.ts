import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: process.env.TRIPI_STATIC_EXPORT === "1" ? "export" : "standalone",
  trailingSlash: process.env.TRIPI_STATIC_EXPORT === "1",
  images: {
    unoptimized: true,
    remotePatterns: [
      { protocol: "https", hostname: "images.unsplash.com" },
    ],
  },
};

export default nextConfig;
