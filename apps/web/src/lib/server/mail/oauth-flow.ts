import "server-only";
import type { ApiMailbox } from "@repo/integrations/mail/api-mailbox";
import { GmailMailbox } from "@repo/integrations/mail/gmail";
import { GraphMailbox } from "@repo/integrations/mail/graph";
import { MailConnectionError } from "@repo/integrations/mail/imap";
import { OAuthError, type OAuthProvider, type TokenSet } from "@repo/integrations/mail/oauth";
import { decryptSecret, encryptSecret } from "@repo/integrations/mail/secrets";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { MailErrorCode } from "@/lib/mail/types";
import { markAccount, type Supabase } from "./accounts";
import { apiBaseUrl } from "./config";
import { storeTokens } from "./tokens";

/**
 * The OAuth sign-in for Gmail and Outlook accounts, split in two requests:
 *
 * 1. start: creates a random state and a PKCE verifier, keeps both in a short-
 *    lived, encrypted, HttpOnly cookie bound to the signed-in person, and sends
 *    the browser to Google or Microsoft;
 * 2. callback: accepts the answer only with the matching state, for the same
 *    person, within ten minutes; exchanges the code (with the client secret
 *    and the verifier, server-side), reads the mailbox address and stores the
 *    tokens encrypted. The browser never sees a token.
 */

export const FLOW_COOKIE_PATH = "/api/mail/oauth";
const FLOW_TTL_MS = 10 * 60_000;

export const flowCookieName = (provider: OAuthProvider) => `zx_mail_oauth_${provider}`;

export function parseSignInProvider(value: string): OAuthProvider | null {
  return value === "google" || value === "microsoft" ? value : null;
}

/** Where the person returns afterwards: only the app's own pages that offer the sign-in. */
const RETURN_PATHS = new Set(["/setup", "/app/inbox", "/app/settings"]);

export function safeReturnPath(value: string | null): string {
  return value && RETURN_PATHS.has(value) ? value : "/app/inbox";
}

export function callbackUri(origin: string, provider: OAuthProvider) {
  return `${origin}${FLOW_COOKIE_PATH}/${provider}/callback`;
}

const flowSchema = z.object({
  provider: z.enum(["google", "microsoft"]),
  state: z.string().min(16).max(128),
  verifier: z.string().min(43).max(128),
  returnTo: z.string(),
  accountId: z.uuid().nullable(),
  createdAt: z.number(),
});

export type Flow = z.infer<typeof flowSchema>;

const flowContext = (userId: string) => `mail-oauth-flow:${userId}`;

export function sealFlow(flow: Flow, key: Buffer, userId: string): string {
  return encryptSecret(JSON.stringify(flow), key, flowContext(userId));
}

/** The pending sign-in of this person, or null when it is missing, forged, from someone else or expired. */
export function openFlow(sealed: string | undefined, key: Buffer, userId: string): Flow | null {
  if (!sealed || sealed.length > 4096) return null;
  try {
    const flow = flowSchema.parse(JSON.parse(decryptSecret(sealed, key, flowContext(userId))));
    return Date.now() - flow.createdAt <= FLOW_TTL_MS ? { ...flow, returnTo: safeReturnPath(flow.returnTo) } : null;
  } catch {
    return null;
  }
}

export function sameState(expected: string, received: string | null): boolean {
  if (!received) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(received);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function mailboxFor(provider: OAuthProvider, accessToken: () => Promise<string>): ApiMailbox {
  return provider === "google"
    ? new GmailMailbox({ accessToken, baseUrl: apiBaseUrl("gmail") })
    : new GraphMailbox({ accessToken, baseUrl: apiBaseUrl("graph") });
}

export function signInErrorCode(error: unknown): MailErrorCode {
  if (error instanceof OAuthError) {
    if (error.code === "scope_missing") return "oauth_scope_missing";
    if (error.code === "invalid_client") return "oauth_not_configured";
    if (error.code === "invalid_grant") return "oauth_expired";
    return "failed";
  }
  if (error instanceof MailConnectionError) return error.code;
  return "failed";
}

/**
 * Creates the account (or renews the tokens of an existing one, for "Sign In
 * Again") for the mailbox the person signed in to.
 */
export async function saveSignedInAccount(
  supabase: Supabase,
  key: Buffer,
  input: {
    provider: OAuthProvider;
    profile: { emailAddress: string; displayName: string | null };
    tokens: TokenSet;
    reconnectId: string | null;
  },
): Promise<{ accountId: string } | { error: MailErrorCode }> {
  const accountProvider = input.provider === "google" ? "gmail" : "outlook";
  const renew = async (id: string) => {
    await storeTokens(supabase, id, input.tokens, key);
    await markAccount(supabase, id, null);
    return { accountId: id };
  };

  if (input.reconnectId) {
    const { data: row } = await supabase.from("mail_accounts").select("*").eq("id", input.reconnectId).maybeSingle();
    if (!row || row.auth_method !== "oauth" || row.provider !== accountProvider) return { error: "not_found" };
    // Signing in to a different mailbox must not silently replace this account's data source.
    if (row.email_address !== input.profile.emailAddress) return { error: "oauth_wrong_account" };
    return renew(row.id);
  }

  const { data: row, error } = await supabase
    .from("mail_accounts")
    .insert({
      provider: accountProvider,
      auth_method: "oauth",
      email_address: input.profile.emailAddress,
      sender_name: input.profile.displayName,
      saves_sent: true,
    })
    .select("id")
    .single();
  if (error?.code === "23505") {
    const { data: existing } = await supabase
      .from("mail_accounts")
      .select("*")
      .eq("email_address", input.profile.emailAddress)
      .maybeSingle();
    // The same mailbox signed in again: renew it. Connected with a password: keep that connection.
    if (existing?.auth_method === "oauth" && existing.provider === accountProvider) return renew(existing.id);
    return { error: "already_connected" };
  }
  if (error || !row) {
    console.error("mail account insert failed", error?.code);
    return { error: "failed" };
  }
  try {
    await storeTokens(supabase, row.id, input.tokens, key);
  } catch {
    await supabase.from("mail_accounts").delete().eq("id", row.id);
    return { error: "failed" };
  }
  return { accountId: row.id };
}
