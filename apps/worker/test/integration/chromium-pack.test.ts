/**
 * The Netlify cold-start path: browser files come from a (deploy) Blobs store, are written to /tmp,
 * and the slim @sparticuz/chromium-min launches them. The Blobs service itself is replaced by a stand-in
 * that streams the real files, so this verifies everything except Netlify's network.
 */
import { createReadStream, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import { launchBrowser } from "../../src/browser";
import { fullChromiumBinDir } from "../../src/local-chromium";
import { CHROMIUM_FILES, provisionChromiumBinaries, type DeployStoreLike } from "../../src/chromium-pack";

const bin = fullChromiumBinDir();

describe("serverless Chromium loaded from deploy Blobs (Netlify cold start)", () => {
  it("provisions the files once, launches chromium-min, and renders a page", async () => {
    rmSync(join(tmpdir(), "chromium"), { force: true }); // force a real cold start
    const dir = join(tmpdir(), `sbvg-chromium-test-${process.pid}`);
    rmSync(dir, { recursive: true, force: true });
    const requested: string[] = [];
    const store: DeployStoreLike = {
      async get(key) {
        requested.push(key);
        return existsSync(join(bin, key)) ? (Readable.toWeb(createReadStream(join(bin, key))) as unknown as ReadableStream) : null;
      },
    };
    const t0 = Date.now();
    const got = await provisionChromiumBinaries(store, dir);
    expect(got).toBe(dir);
    expect(requested.sort()).toEqual([...CHROMIUM_FILES].sort());
    // Warm instance: nothing is fetched again.
    await provisionChromiumBinaries(store, dir);
    expect(requested).toHaveLength(CHROMIUM_FILES.length);

    const browser = await launchBrowser({ mode: "serverless", serverlessBinDir: dir });
    try {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      await page.setContent("<h1 style='font:700 32px sans-serif'>VisualGuard</h1>");
      const png = await page.screenshot();
      expect(png.subarray(1, 4).toString()).toBe("PNG");
      expect(browser.version()).toMatch(/^158\./);
    } finally {
      await browser.close();
    }
    console.log(`cold start (copy + inflate + launch): ${Date.now() - t0} ms`);
    rmSync(dir, { recursive: true, force: true });
  }, 120_000);

  it("fails clearly when the deploy store is missing a file", async () => {
    const dir = join(tmpdir(), `sbvg-chromium-missing-${process.pid}`);
    rmSync(dir, { recursive: true, force: true });
    await expect(provisionChromiumBinaries({ get: async () => null }, dir)).rejects.toThrow(/missing from the deploy blob store/);
    expect(existsSync(dir)).toBe(false);
  });
});
