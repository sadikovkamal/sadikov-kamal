import type { NextConfig } from "next";
import path from "node:path";

// next/image may load from the R2 public host. Resolved at build time, so
// R2_PUBLIC_URL must be set in the build environment too.
const r2PublicUrl = process.env.R2_PUBLIC_URL;
let r2Hostname: string | undefined;
if (r2PublicUrl) {
  try {
    r2Hostname = new URL(r2PublicUrl).hostname;
  } catch {
    console.warn(`R2_PUBLIC_URL is not a valid URL: "${r2PublicUrl}"`);
  }
}

// Content-Security-Policy. 'unsafe-inline' scripts are still required by
// Next's inline hydration scripts until we add nonces. connect-src allows
// the browser's presigned PUT of import ZIPs straight to R2 (URLs are
// signature-gated; CSP only limits which origins the page may talk to).
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${r2Hostname ? `https://${r2Hostname}` : "https:"}`,
  "font-src 'self'",
  "connect-src 'self' https://*.r2.cloudflarestorage.com",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  // Pin Turbopack's workspace root to this directory. Without it, Next sees
  // the parent repo's lockfile (when running from a git worktree under
  // `.claude/worktrees/`) and infers the wrong root, which silently serves
  // routes from the parent worktree — every new route here turns into 404.
  turbopack: {
    root: path.resolve(__dirname),
  },
  images: {
    remotePatterns: r2Hostname
      ? [{ protocol: "https", hostname: r2Hostname }]
      : [],
    // Served through the Workers IMAGES binding (wrangler.jsonc).
    formats: ["image/avif", "image/webp"],
  },

  // postgres.js must stay external so OpenNext resolves its `workerd`
  // export (cloudflare:sockets) instead of bundling the Node net build.
  serverExternalPackages: ["postgres"],

  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
          // Vercel added HSTS implicitly; Cloudflare does not.
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000",
          },
          { key: "Content-Security-Policy", value: csp },
        ],
      },
    ];
  },

  experimental: {
    // Single image uploads go through a server action; image-upload.ts
    // caps files at 4 MB client-side, this keeps the server honest.
    serverActions: {
      bodySizeLimit: "4mb",
    },
  },
};

export default nextConfig;
