import { NextConfig } from "next";

const config: NextConfig = {
  cacheComponents: true,
  experimental: {
    // Reference photos are sent as data URLs through server actions. They're
    // resized client-side to ~1024px (≤500 KB JPEG) but multi-image payloads
    // (e.g. multiple AI variants in one save) can stack up. Bump the default
    // 1 MB cap to 10 MB as a safety net — the client-side resizer keeps the
    // typical payload well under that.
    serverActions: {
      bodySizeLimit: '10mb',
    },
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '*.supabase.co',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: '*.supabase.com',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: '*.unsplash.com',
        port: '',
        pathname: '/**',
      },
    ],
  },
};


export default config;
