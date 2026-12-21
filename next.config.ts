import type { NextConfig } from "next";
import { NO_STORE_VALUE, noStoreHeaderSources } from "./src/lib/auth-no-store";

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
  // BUG-2612-045 - signed-in pages and the session endpoint are never
  // cached by the browser (HTTP cache or bfcache): after a sign-out in the
  // installed app, another window must not show the old account.
  async headers() {
    return noStoreHeaderSources().map((source) => ({
      source,
      headers: [{ key: "Cache-Control", value: NO_STORE_VALUE }],
    }));
  },
};

export default nextConfig;
