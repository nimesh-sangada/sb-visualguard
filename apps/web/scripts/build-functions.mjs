// Bundles netlify/functions-src/*.mts into netlify/functions/*.mjs before Netlify packages functions.
// Why: the workspace packages (@sbvg/*) are TypeScript sources; Netlify's packager would ship them
// unbundled. We bundle them into one file and leave only native/runtime packages external.
import { build } from "esbuild";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const webDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const srcDir = join(webDir, "netlify", "functions-src");
const outDir = join(webDir, "netlify", "functions");
const EXTERNAL = ["@sparticuz/chromium-min", "playwright-core", "sharp", "pg", "pg-native", "@node-rs/argon2", "@netlify/blobs", "@sparticuz/chromium"];

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
for (const f of readdirSync(srcDir).filter((x) => x.endsWith(".mts"))) {
  await build({
    entryPoints: [join(srcDir, f)],
    outfile: join(outDir, f.replace(/\.mts$/, ".mjs")),
    bundle: true,
    platform: "node",
    target: "node22",
    format: "esm",
    external: EXTERNAL,
    // Some bundled CommonJS code calls require(); give ESM output a real require.
    banner: { js: "import { createRequire as __sbvgCreateRequire } from 'node:module'; const require = __sbvgCreateRequire(import.meta.url);" },
    logLevel: "warning",
    legalComments: "none",
  });
  console.log(`Bundled netlify/functions/${f.replace(/\.mts$/, ".mjs")}`);
}
