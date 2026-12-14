// Netlify build step: stage the serverless Chromium files as deploy-specific Netlify Blobs
// ("file-based uploads": .netlify/blobs/deploy/<store>/<key>). The capture-step function loads them
// from Blobs on a cold start because the browser is too large to ship inside the function bundle.
import { copyFileSync, existsSync, linkSync, mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const STORE = "sbvg-chromium";
const FILES = ["chromium.br", "fonts.tar.br", "swiftshader.tar.br", "al2023.tar.br"];

const webDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(webDir, "../..");
const require = createRequire(join(webDir, "package.json"));
function packageRoot(req, name) {
  let d = dirname(req.resolve(name));
  while (!existsSync(join(d, "package.json")) || !readFileSync(join(d, "package.json"), "utf8").includes(`"name": "${name}"`)) {
    const up = dirname(d);
    if (up === d) throw new Error(`Cannot locate the ${name} package directory`);
    d = up;
  }
  return d;
}
const pkgDir = packageRoot(require, "@sparticuz/chromium");
const binDir = join(pkgDir, "bin");

// Netlify reads .netlify/blobs/deploy from the base directory; write it next to both possible base directories.
const targets = [...new Set([webDir, repoRoot, process.cwd()])].map((d) => join(d, ".netlify", "blobs", "deploy", STORE));
for (const t of targets) {
  rmSync(t, { recursive: true, force: true });
  mkdirSync(t, { recursive: true });
  for (const f of FILES) {
    const src = join(binDir, f);
    if (!existsSync(src)) throw new Error(`Missing ${src} — is @sparticuz/chromium installed?`);
    try {
      linkSync(src, join(t, f));
    } catch {
      copyFileSync(src, join(t, f));
    }
  }
}
const mb = FILES.reduce((n, f) => n + statSync(join(binDir, f)).size, 0) / 1e6;
console.log(`Staged serverless Chromium (${mb.toFixed(1)} MB) for Netlify Blobs store "${STORE}" in:\n  ${targets.join("\n  ")}`);
