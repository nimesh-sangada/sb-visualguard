import { createWriteStream, existsSync } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";

/**
 * Serverless Chromium (~75 MB compressed) is larger than the 50 MB zipped limit for a Netlify Function.
 * So the function ships without the browser (@sparticuz/chromium-min) and, on a cold start, copies the
 * compressed browser files from a *deploy-specific Netlify Blobs store* into /tmp.
 *
 * The build writes those files to `.netlify/blobs/deploy/<store>/…` (Netlify "file-based uploads"),
 * so they are private (no public URL), versioned with the deploy, and never leave Netlify.
 */
export const CHROMIUM_STORE = "sbvg-chromium";
export const CHROMIUM_FILES = ["chromium.br", "fonts.tar.br", "swiftshader.tar.br", "al2023.tar.br"] as const;

export interface DeployStoreLike {
  get(key: string, opts: { type: "stream" }): Promise<ReadableStream | null>;
}

/** Copy the browser files from the deploy store to a /tmp directory and return it (reused while the instance is warm). */
export async function provisionChromiumBinaries(store?: DeployStoreLike, dir = join(tmpdir(), "sbvg-chromium-bin")): Promise<string> {
  await mkdir(dir, { recursive: true });
  const missing = CHROMIUM_FILES.filter((f) => !existsSync(join(dir, f)));
  if (!missing.length) return dir;
  const s: DeployStoreLike = store ?? ((await import("@netlify/blobs")).getDeployStore(CHROMIUM_STORE) as unknown as DeployStoreLike);
  await Promise.all(
    missing.map(async (name) => {
      const body = await s.get(name, { type: "stream" });
      if (!body) throw new Error(`Chromium file "${name}" is missing from the deploy blob store "${CHROMIUM_STORE}". Was the site built with the Netlify build command in netlify.toml?`);
      const part = join(dir, `${name}.part`);
      await pipeline(Readable.fromWeb(body as unknown as WebReadableStream), createWriteStream(part));
      await rename(part, join(dir, name));
    }),
  ).catch(async (e) => {
    await rm(dir, { recursive: true, force: true });
    throw e;
  });
  return dir;
}
