import "server-only";
import { MailConnectionError } from "@repo/integrations/mail/imap";
import { OAuthError, refreshTokens, type OAuthProvider, type TokenSet } from "@repo/integrations/mail/oauth";
import { encryptSecret } from "@repo/integrations/mail/secrets";
import { z } from "zod";
import type { AccountRow, Supabase } from "./accounts";
import { SIGN_IN_FOR, oauthClient, oauthEndpoints } from "./config";

/**
 * OAuth tokens of a connected account. They are stored like passwords:
 * serialized, encrypted with CREDENTIALS_KEY (bound to the account id) and
 * kept in private.mail_credentials. Access tokens are short-lived; a new one
 * is fetched with the refresh token shortly before it expires, or when the
 * provider rejects the current one.
 */

const stored = z.object({
  v: z.literal(1),
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  expiresAt: z.number(),
});

export function serializeTokens(tokens: TokenSet): string {
  return JSON.stringify({ v: 1, ...tokens });
}

export function parseTokens(plain: string): TokenSet {
  let value: unknown;
  try {
    value = JSON.parse(plain);
  } catch {
    value = null;
  }
  const parsed = stored.safeParse(value);
  // Unreadable tokens can only be replaced by signing in again.
  if (!parsed.success) throw new MailConnectionError("auth_failed");
  return parsed.data;
}

export function signInProviderOf(row: Pick<AccountRow, "provider">): OAuthProvider {
  if (row.provider === "gmail" || row.provider === "outlook") return SIGN_IN_FOR[row.provider];
  throw new MailConnectionError("auth_failed");
}

export async function storeTokens(supabase: Supabase, accountId: string, tokens: TokenSet, key: Buffer) {
  const { error } = await supabase.rpc("mail_credentials_set", {
    p_account_id: accountId,
    p_payload: encryptSecret(serializeTokens(tokens), key, accountId),
  });
  if (error) throw new Error(`Credentials could not be stored (${error.code})`);
}

/** Returns a function that hands out a valid access token for the account, refreshing (and storing) as needed. */
export function accessTokenFor(supabase: Supabase, row: AccountRow, initial: TokenSet, key: Buffer) {
  const provider = signInProviderOf(row);
  let current = initial;
  let pending: Promise<TokenSet> | null = null;

  const refresh = async (): Promise<TokenSet> => {
    const client = oauthClient(provider);
    // The server's sign-in for this provider was removed: the account cannot be used until it is set up again.
    if (!client) throw new MailConnectionError("auth_failed");
    let next: TokenSet;
    try {
      next = await refreshTokens(provider, client, oauthEndpoints(provider), current.refreshToken);
    } catch (error) {
      if (error instanceof OAuthError) {
        throw new MailConnectionError(error.code === "failed" ? "server_error" : "auth_failed");
      }
      throw error;
    }
    // A failed write only means the next request refreshes again.
    await storeTokens(supabase, row.id, next, key).catch((error: unknown) =>
      console.error("mail token store failed", error instanceof Error ? error.name : "unknown"),
    );
    return next;
  };

  return async (force: boolean): Promise<string> => {
    if (!force && current.expiresAt - 60_000 > Date.now()) return current.accessToken;
    pending ??= refresh().finally(() => {
      pending = null;
    });
    current = await pending;
    return current.accessToken;
  };
}
