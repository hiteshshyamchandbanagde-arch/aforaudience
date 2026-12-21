import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  trailingSlash: true,
  images: {
    unoptimized: true,
  },
  // A stray package-lock.json one directory up (C:\Users\hites\AforA\)
  // was making Turbopack auto-detect that parent folder as the workspace
  // root instead of this project - broke every app route (404s across
  // the board) with no build error. Pin it explicitly.
  turbopack: {
    root: __dirname,
  },
  // BUG-2612-028 - the ticket PDF (download, email attachment, admin
  // redelivery) reads its Noto fonts from disk at runtime
  // (src/lib/pdf-fonts.ts). They are not imported, so tracing must be
  // told to ship them with the API functions.
  outputFileTracingIncludes: {
    "/api/**/*": ["./src/server-fonts/**/*.ttf", "./public/brand/v2/mark-512.png"],
  },
};

export default nextConfig;
