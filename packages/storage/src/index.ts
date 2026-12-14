import { createHmac, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import type { AppEnv } from "@sbvg/config";

/**
 * Private object storage. Objects are immutable: put() refuses to overwrite an existing key,
 * so completed evidence can never be silently replaced.
 */
export interface ObjectStorage {
  readonly driver: "local" | "netlify-blobs";
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  exists(key: string): Promise<boolean>;
  delete(key: string): Promise<void>;
}

export class ObjectExistsError extends Error {
  constructor(key: string) {
    super(`Object already exists (immutable): ${key}`);
  }
}

export class ObjectNotFoundError extends Error {
  constructor(key: string) {
    super(`Object not found: ${key}`);
  }
}

const KEY_RE = /^[a-zA-Z0-9][a-zA-Z0-9/_.-]{0,500}$/;
export function assertKey(key: string): void {
  if (!KEY_RE.test(key) || key.includes("..") || key.includes("//")) throw new Error(`Invalid storage key: ${key}`);
}

/** tenant/project/run/capture/id.ext */
export function artifactKey(p: { orgId: string; projectId: string; runId: string; captureJobId: string; artifactId: string; kind: string }): string {
  return `${p.orgId}/${p.projectId}/${p.runId}/${p.captureJobId}/${p.kind.toLowerCase()}-${p.artifactId}.png`;
}

/** Local folder storage — development and single-machine use. */
export class LocalStorage implements ObjectStorage {
  readonly driver = "local" as const;
  private root: string;
  constructor(root: string) {
    this.root = resolve(root);
  }
  private path(key: string): string {
    assertKey(key);
    const p = resolve(this.root, key);
    if (!p.startsWith(this.root + sep)) throw new Error("Path escapes storage root");
    return p;
  }
  async put(key: string, body: Buffer, _contentType?: string): Promise<void> {
    const p = this.path(key);
    await mkdir(dirname(p), { recursive: true });
    try {
      await writeFile(p, body, { flag: "wx", mode: 0o600 });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "EEXIST") throw new ObjectExistsError(key);
      throw e;
    }
  }
  async get(key: string): Promise<Buffer> {
    try {
      return await readFile(this.path(key));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") throw new ObjectNotFoundError(key);
      throw e;
    }
  }
  async exists(key: string): Promise<boolean> {
    try {
      await stat(this.path(key));
      return true;
    } catch {
      return false;
    }
  }
  async delete(key: string): Promise<void> {
    await rm(this.path(key), { force: true });
  }
}

/** The subset of a Netlify Blobs store we use (lets tests inject an in-memory fake). */
export interface BlobStoreLike {
  set(key: string, data: ArrayBuffer | Blob | string, options?: { onlyIfNew?: boolean; metadata?: Record<string, unknown> }): Promise<{ modified: boolean }>;
  get(key: string, options: { type: "arrayBuffer"; consistency?: "strong" | "eventual" }): Promise<ArrayBuffer | null>;
  getMetadata(key: string, options?: { consistency?: "strong" | "eventual" }): Promise<unknown | null>;
  delete(key: string): Promise<void>;
}

/**
 * Netlify Blobs storage (site-wide store, private: reads only go through our functions).
 * Immutability uses the Blobs conditional write `onlyIfNew`.
 */
export class NetlifyBlobsStorage implements ObjectStorage {
  readonly driver = "netlify-blobs" as const;
  private storePromise: Promise<BlobStoreLike> | null = null;
  constructor(
    private storeName: string,
    private factory?: () => Promise<BlobStoreLike> | BlobStoreLike,
  ) {}
  private store(): Promise<BlobStoreLike> {
    if (!this.storePromise) {
      this.storePromise = (async () => {
        if (this.factory) return this.factory();
        const { getStore } = await import("@netlify/blobs");
        return getStore({ name: this.storeName, consistency: "strong" }) as unknown as BlobStoreLike;
      })();
    }
    return this.storePromise;
  }
  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    assertKey(key);
    const s = await this.store();
    const ab = body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) as ArrayBuffer;
    const res = await s.set(key, ab, { onlyIfNew: true, metadata: { contentType } });
    if (!res.modified) throw new ObjectExistsError(key);
  }
  async get(key: string): Promise<Buffer> {
    assertKey(key);
    const s = await this.store();
    const ab = await s.get(key, { type: "arrayBuffer", consistency: "strong" });
    if (!ab) throw new ObjectNotFoundError(key);
    return Buffer.from(ab);
  }
  async exists(key: string): Promise<boolean> {
    assertKey(key);
    const s = await this.store();
    return (await s.getMetadata(key, { consistency: "strong" })) !== null;
  }
  async delete(key: string): Promise<void> {
    assertKey(key);
    const s = await this.store();
    await s.delete(key);
  }
}

export function createStorage(env: AppEnv): ObjectStorage {
  if (env.STORAGE_DRIVER === "netlify-blobs") return new NetlifyBlobsStorage(env.BLOBS_STORE);
  return new LocalStorage(env.STORAGE_LOCAL_DIR);
}

/* ---------- short-lived signed access tokens (HMAC) ---------- */

export function signAccess(secret: string, resourceId: string, expiresAtSec: number, scope = "artifact"): string {
  return createHmac("sha256", secret).update(`${scope}:${resourceId}:${expiresAtSec}`).digest("base64url");
}

export function verifyAccess(secret: string, resourceId: string, expiresAtSec: number, sig: string, scope = "artifact", nowSec = Math.floor(Date.now() / 1000)): boolean {
  if (!Number.isFinite(expiresAtSec) || expiresAtSec < nowSec) return false;
  const expected = Buffer.from(signAccess(secret, resourceId, expiresAtSec, scope));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
