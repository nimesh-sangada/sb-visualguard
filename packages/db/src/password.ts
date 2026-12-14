import { hash, verify } from "@node-rs/argon2";

// Argon2id (algorithm default) with OWASP-recommended baseline parameters.
const OPTS = { memoryCost: 19456, timeCost: 2, parallelism: 1, outputLen: 32 } as const;

export function hashPassword(pw: string): Promise<string> {
  return hash(pw, OPTS);
}

export async function verifyPassword(hashStr: string | null | undefined, pw: string): Promise<boolean> {
  if (!hashStr) {
    // Burn comparable time to reduce user-enumeration timing signal.
    await hash(pw, OPTS);
    return false;
  }
  try {
    return await verify(hashStr, pw);
  } catch {
    return false;
  }
}
