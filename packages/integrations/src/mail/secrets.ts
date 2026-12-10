import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Encryption for stored mail credentials (app-specific passwords, later OAuth
 * refresh tokens).
 *
 * AES-256-GCM with a 32-byte application key that lives only in the server
 * environment (CREDENTIALS_KEY), never in the database. Each value is bound to
 * its account id as additional authenticated data, so a ciphertext copied to
 * another account row fails to decrypt instead of granting access.
 *
 * Format: `v1:<iv>:<tag>:<ciphertext>` (base64url parts). The version prefix
 * allows key rotation later without ambiguity.
 */

const VERSION = "v1";

export class SecretError extends Error {
  constructor(public readonly code: "invalid_key" | "invalid_payload" | "decryption_failed") {
    super(`Credential secret error: ${code}`);
    this.name = "SecretError";
  }
}

export function parseKey(base64Key: string | undefined): Buffer {
  if (!base64Key) throw new SecretError("invalid_key");
  const key = Buffer.from(base64Key, "base64");
  if (key.length !== 32) throw new SecretError("invalid_key");
  return key;
}

export function encryptSecret(plaintext: string, key: Buffer, accountId: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(accountId, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv, tag, ciphertext]
    .map((part) => (typeof part === "string" ? part : part.toString("base64url")))
    .join(":");
}

export function decryptSecret(payload: string, key: Buffer, accountId: string): string {
  const [version, iv, tag, ciphertext] = payload.split(":");
  if (version !== VERSION || !iv || !tag || ciphertext === undefined) throw new SecretError("invalid_payload");
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
    decipher.setAAD(Buffer.from(accountId, "utf8"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    throw new SecretError("decryption_failed");
  }
}

/** A fresh random key, base64-encoded, for `CREDENTIALS_KEY`. */
export function generateKey(): string {
  return randomBytes(32).toString("base64");
}
