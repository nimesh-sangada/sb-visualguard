import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

/**
 * Folder with the compressed serverless browser files from the full `@sparticuz/chromium` package.
 * Used for local runs/tests of the serverless path. Deliberately kept out of the Netlify function's
 * import graph so the ~75 MB browser is never traced into the function bundle.
 */
export function fullChromiumBinDir(): string {
  const req = createRequire(import.meta.url);
  const name = "@sparticuz/chromium";
  let d = dirname(req.resolve(name));
  while (!(existsSync(join(d, "package.json")) && readFileSync(join(d, "package.json"), "utf8").includes(`"name": "${name}"`))) {
    const up = dirname(d);
    if (up === d) throw new Error(`Cannot locate the ${name} package directory`);
    d = up;
  }
  return join(d, "bin");
}
