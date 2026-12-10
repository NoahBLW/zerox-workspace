import "server-only";
import { parseKey } from "@repo/integrations/mail/secrets";
import type { GuardOptions } from "@repo/integrations/mail/network-guard";

/**
 * Mail configuration. CREDENTIALS_KEY encrypts stored mail passwords; it is a
 * server-only secret (never NEXT_PUBLIC_) and must stay stable: changing it
 * makes stored credentials unreadable, and accounts must be reconnected.
 */

let key: Buffer | null | undefined;

export function credentialsKey(): Buffer | null {
  if (key !== undefined) return key;
  try {
    key = parseKey(process.env.CREDENTIALS_KEY);
  } catch {
    key = null;
  }
  return key;
}

/** Without a valid key, mail is shown as not configured instead of failing later. */
export function isMailConfigured(): boolean {
  return credentialsKey() !== null;
}

export function guardOptions(): GuardOptions {
  // Local development and CI only; the guard ignores it in production deployments.
  return { allowLocalTestServer: process.env.MAIL_ALLOW_LOCAL_TEST_SERVER === "true" };
}
