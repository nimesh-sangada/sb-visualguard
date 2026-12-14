import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { artifactKey, LocalStorage, NetlifyBlobsStorage, ObjectExistsError, ObjectNotFoundError, signAccess, verifyAccess, type BlobStoreLike } from "../src/index.js";

const dir = await mkdtemp(join(tmpdir(), "sbvg-store-"));
afterAll(() => rm(dir, { recursive: true, force: true }));

describe("LocalStorage", () => {
  const s = new LocalStorage(dir);
  it("stores immutable objects and refuses overwrite", async () => {
    await s.put("org/p/r/c/a.png", Buffer.from("one"), "image/png");
    await expect(s.put("org/p/r/c/a.png", Buffer.from("two"), "image/png")).rejects.toBeInstanceOf(ObjectExistsError);
    expect((await s.get("org/p/r/c/a.png")).toString()).toBe("one");
  });
  it("rejects traversal keys and reports missing objects", async () => {
    await expect(s.put("../escape.png", Buffer.from("x"), "image/png")).rejects.toThrow(/Invalid storage key/);
    await expect(s.put("a/../../b.png", Buffer.from("x"), "image/png")).rejects.toThrow();
    await expect(s.get("org/missing.png")).rejects.toBeInstanceOf(ObjectNotFoundError);
  });
  it("builds tenant-scoped keys", () => {
    expect(artifactKey({ orgId: "o", projectId: "p", runId: "r", captureJobId: "c", artifactId: "a", kind: "SCREENSHOT" })).toBe("o/p/r/c/screenshot-a.png");
  });
});

/** In-memory stand-in honouring the Netlify Blobs `onlyIfNew` contract. */
function fakeBlobStore(): BlobStoreLike & { calls: string[] } {
  const m = new Map<string, ArrayBuffer>();
  const calls: string[] = [];
  return {
    calls,
    async set(key, data, opts) {
      calls.push(`set:${key}:${opts?.onlyIfNew ? "new" : "any"}`);
      if (opts?.onlyIfNew && m.has(key)) return { modified: false };
      m.set(key, data as ArrayBuffer);
      return { modified: true };
    },
    async get(key) {
      return m.get(key) ?? null;
    },
    async getMetadata(key) {
      return m.has(key) ? {} : null;
    },
    async delete(key) {
      m.delete(key);
    },
  };
}

describe("NetlifyBlobsStorage (against a fake store honouring onlyIfNew)", () => {
  it("writes with onlyIfNew, round-trips bytes, refuses overwrite, deletes", async () => {
    const fake = fakeBlobStore();
    const s = new NetlifyBlobsStorage("test", () => fake);
    const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    await s.put("o/p/r/c/screenshot-1.png", bytes, "image/png");
    expect(fake.calls[0]).toBe("set:o/p/r/c/screenshot-1.png:new");
    expect(Buffer.compare(await s.get("o/p/r/c/screenshot-1.png"), bytes)).toBe(0);
    await expect(s.put("o/p/r/c/screenshot-1.png", Buffer.from("x"), "image/png")).rejects.toBeInstanceOf(ObjectExistsError);
    expect(await s.exists("o/p/r/c/screenshot-1.png")).toBe(true);
    await s.delete("o/p/r/c/screenshot-1.png");
    expect(await s.exists("o/p/r/c/screenshot-1.png")).toBe(false);
    await expect(s.get("o/p/r/c/screenshot-1.png")).rejects.toBeInstanceOf(ObjectNotFoundError);
    await expect(s.put("../x.png", bytes, "image/png")).rejects.toThrow(/Invalid storage key/);
  });
  it("does not leak bytes from a shared Buffer pool when converting to ArrayBuffer", async () => {
    const fake = fakeBlobStore();
    const s = new NetlifyBlobsStorage("test", () => fake);
    const pooled = Buffer.from("abc"); // small Buffers share a larger pool
    await s.put("o/k.png", pooled, "image/png");
    expect((await s.get("o/k.png")).toString()).toBe("abc");
  });
});

describe("signed access", () => {
  it("verifies valid, rejects expired, tampered, cross-scope or cross-resource signatures", () => {
    const exp = Math.floor(Date.now() / 1000) + 60;
    const sig = signAccess("secret-secret-secret", "artifact-1", exp);
    expect(verifyAccess("secret-secret-secret", "artifact-1", exp, sig)).toBe(true);
    expect(verifyAccess("secret-secret-secret", "artifact-2", exp, sig)).toBe(false);
    expect(verifyAccess("secret-secret-secret", "artifact-1", exp, sig, "drive")).toBe(false);
    expect(verifyAccess("other-secret-secret!", "artifact-1", exp, sig)).toBe(false);
    expect(verifyAccess("secret-secret-secret", "artifact-1", exp - 120, signAccess("secret-secret-secret", "artifact-1", exp - 120))).toBe(false);
  });
});
