import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  compress: true,
  poweredByHeader: false,
  reactStrictMode: true,
  images: {
    formats: ["image/avif", "image/webp"],
    minimumCacheTTL: 31536000, // 1 year caching for optimized images
    deviceSizes: [640, 750, 828, 1080, 1200, 1920],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
    remotePatterns: [
      { protocol: "https", hostname: "**" },
      { protocol: "http", hostname: "**" },
    ],
  },
  async headers() {
    const baseHeaders = [
      {
        source: "/:all*(svg|jpg|jpeg|png|webp|avif|ico|woff|woff2)",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
    ];

    if (process.env.NODE_ENV === "production") {
      baseHeaders.push(
        {
          // The storefront home page renders no per-user data (cart/auth live
          // entirely in the browser), so it is safe to share a short-lived
          // edge cache. This keeps repeat visits off the serverless function
          // and matches the 30s freshness the page already declares.
          source: "/",
          headers: [
            {
              key: "Cache-Control",
              value: "public, s-maxage=30, stale-while-revalidate=300",
            },
          ],
        },
        {
          source: "/_next/static/:path*",
          headers: [
            {
              key: "Cache-Control",
              value: "public, max-age=31536000, immutable",
            },
          ],
        },
        {
          source: "/_next/image/:path*",
          headers: [
            {
              key: "Cache-Control",
              value: "public, max-age=86400, stale-while-revalidate=604800",
            },
          ],
        }
      );
    }

    return baseHeaders;
  },
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: "https://ecommerce-project-afnan-backend.vercel.app/api/:path*",
      },
    ];
  },
};

export default nextConfig;
