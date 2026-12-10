import "server-only";
import { parseKey } from "@repo/integrations/mail/secrets";
import type { GuardOptions } from "@repo/integrations/mail/network-guard";
import {
  OAUTH_ENDPOINTS,
  type OAuthClient,
  type OAuthEndpoints,
  type OAuthProvider,
} from "@repo/integrations/mail/oauth";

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

// ---------------------------------------------------------------- OAuth (Gmail API, Microsoft Graph)

export type SignInProvider = OAuthProvider;

const CLIENT_ENV: Record<OAuthProvider, [string, string]> = {
  google: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"],
  microsoft: ["MICROSOFT_CLIENT_ID", "MICROSOFT_CLIENT_SECRET"],
};

/**
 * Local tests only: OAuth and the provider APIs served by the fake server
 * (packages/integrations/src/mail/testing). Only a loopback URL is accepted,
 * and it is ignored on production deployments.
 */
function testServer(): string | null {
  if (process.env.VERCEL_ENV === "production") return null;
  const url = process.env.MAIL_OAUTH_TEST_SERVER;
  return url && /^http:\/\/127\.0\.0\.1:\d{2,5}$/.test(url) ? url : null;
}

/** The app's OAuth client for a provider, from server-only environment variables; null when not set up. */
export function oauthClient(provider: OAuthProvider): OAuthClient | null {
  const [idName, secretName] = CLIENT_ENV[provider];
  const clientId = process.env[idName]?.trim();
  const clientSecret = process.env[secretName]?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export function signInOptions(): Record<OAuthProvider, boolean> {
  return { google: oauthClient("google") !== null, microsoft: oauthClient("microsoft") !== null };
}

export function oauthEndpoints(provider: OAuthProvider): OAuthEndpoints {
  const test = testServer();
  if (!test) return OAUTH_ENDPOINTS[provider];
  return {
    authorize: `${test}/${provider}/authorize`,
    token: `${test}/${provider}/token`,
    revoke: provider === "google" ? `${test}/google/revoke` : null,
  };
}

/** Base URL override for the provider APIs in tests; undefined means the real API. */
export function apiBaseUrl(kind: "gmail" | "graph"): string | undefined {
  const test = testServer();
  if (!test) return undefined;
  return kind === "gmail" ? test : `${test}/graph/v1.0`;
}

/** Which sign-in serves which account provider. */
export const SIGN_IN_FOR = { gmail: "google", outlook: "microsoft" } as const satisfies Record<string, OAuthProvider>;
