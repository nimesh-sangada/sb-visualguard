import type { Browser } from "playwright-core";

export interface BrowserOptions {
  /** "installed": Playwright-managed or system Chrome. "serverless": @sparticuz/chromium (Netlify Functions / AWS Lambda). */
  mode?: "installed" | "serverless";
  executablePath?: string;
  egressProxy?: string;
  /** Only for environments where the Chromium sandbox cannot run (e.g. root in a dev container). */
  noSandbox?: boolean;
  /**
   * Serverless mode only: directory (or async provider of one) holding the compressed browser files.
   * When set, the slim `@sparticuz/chromium-min` is used (Netlify); otherwise the full `@sparticuz/chromium`.
   */
  serverlessBinDir?: string | (() => Promise<string>);
}

const COMMON_ARGS = [
  "--disable-dev-shm-usage",
  "--font-render-hinting=none",
  "--force-color-profile=srgb",
  "--hide-scrollbars",
  "--disable-gpu",
  "--disable-extensions",
  "--disable-background-networking",
  "--disable-sync",
  "--no-first-run",
  "--mute-audio",
];

/** Pinned, deterministic browser launch flags. */
export async function launchBrowser(opts: BrowserOptions = {}): Promise<Browser> {
  const { chromium } = await import("playwright-core");
  if (opts.mode === "serverless") {
    // Chromium build for serverless platforms; it is decompressed to /tmp on first use.
    const binDir = typeof opts.serverlessBinDir === "function" ? await opts.serverlessBinDir() : opts.serverlessBinDir;
    // Always the slim package: the browser files come from `serverlessBinDir` (Netlify: deploy Blobs,
    // local tests: the full @sparticuz/chromium package's bin folder via ./local-chromium).
    if (!binDir) throw new Error("Serverless Chromium needs serverlessBinDir (or CHROMIUM_BIN_DIR) pointing at the compressed browser files.");
    const sparticuz = (await import("@sparticuz/chromium-min")).default;
    return chromium.launch({
      headless: true,
      executablePath: await sparticuz.executablePath(binDir),
      args: [...sparticuz.args, ...COMMON_ARGS.filter((a) => !sparticuz.args.includes(a))],
      proxy: opts.egressProxy ? { server: opts.egressProxy } : undefined,
    });
  }
  const args = [...COMMON_ARGS];
  if (opts.noSandbox) args.push("--no-sandbox");
  return chromium.launch({
    headless: true,
    executablePath: opts.executablePath || undefined,
    args,
    proxy: opts.egressProxy ? { server: opts.egressProxy } : undefined,
    chromiumSandbox: !opts.noSandbox,
  });
}

export function browserOptionsFromEnv(env: NodeJS.ProcessEnv = process.env): BrowserOptions {
  return {
    mode: env.CAPTURE_BROWSER === "serverless" || (!env.CAPTURE_BROWSER && env.DEPLOY_TARGET === "netlify") ? "serverless" : "installed",
    executablePath: env.CHROMIUM_EXECUTABLE_PATH,
    egressProxy: env.CAPTURE_EGRESS_PROXY,
    noSandbox: env.CHROMIUM_NO_SANDBOX === "true",
    serverlessBinDir: env.CHROMIUM_BIN_DIR || undefined,
  };
}
