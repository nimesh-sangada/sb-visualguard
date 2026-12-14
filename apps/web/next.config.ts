import type { NextConfig } from "next";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");

const isDev = process.env.NODE_ENV !== "production";

const csp = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "style-src 'self' 'unsafe-inline'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "connect-src 'self'",
].join("; ");

const config: NextConfig = {
  // Netlify builds with its own Next.js adapter; standalone output is only used for running on your own machine.
  output: process.env.NETLIFY ? undefined : "standalone",
  outputFileTracingRoot: root,
  poweredByHeader: false,
  // Lets the server code know it was built for Netlify even if DEPLOY_TARGET is not set at runtime.
  env: { SBVG_BUILT_FOR: process.env.NETLIFY === "true" || process.env.DEPLOY_TARGET === "netlify" ? "netlify" : "local" },
  reactStrictMode: true,
  experimental: { authInterrupts: true },
  transpilePackages: ["@sbvg/contracts", "@sbvg/db", "@sbvg/storage", "@sbvg/config", "@sbvg/visual-engine", "@sbvg/worker"],
  serverExternalPackages: ["@node-rs/argon2", "pg", "sharp", "pngjs", "pixelmatch", "playwright-core", "@sparticuz/chromium"],
  // On Netlify, captures run in the separate `capture-step` function, so keep the browser out of the Next.js server bundle.
  outputFileTracingExcludes: process.env.NETLIFY ? { "*": ["**/@sparticuz/chromium/**", "**/playwright-core/**"] } : undefined,
  // Local "page" capture mode runs Playwright inside the Next server; include the whole package (data files too).
  outputFileTracingIncludes: process.env.NETLIFY ? undefined : { "/api/capture-step": ["../../node_modules/.pnpm/playwright-core@*/node_modules/playwright-core/**/*"] },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]),
        ],
      },
    ];
  },
};

export default config;
