import { createHash, randomBytes } from "node:crypto";
import { ApiStatusError, httpRequest } from "./http";

/**
 * OAuth 2.0 authorization code flow with PKCE for Google (Gmail API) and
 * Microsoft (Graph). The client secret stays on the server; tokens are
 * returned to the caller, which stores them encrypted. Nothing here logs or
 * keeps token values.
 */

export type OAuthProvider = "google" | "microsoft";

export interface OAuthClient {
  clientId: string;
  clientSecret: string;
}

export interface OAuthEndpoints {
  authorize: string;
  token: string;
  /** Token revocation (RFC 7009). Microsoft has none for personal accounts. */
  revoke: string | null;
}

export const OAUTH_ENDPOINTS: Record<OAuthProvider, OAuthEndpoints> = {
  google: {
    authorize: "https://accounts.google.com/o/oauth2/v2/auth",
    token: "https://oauth2.googleapis.com/token",
    revoke: "https://oauth2.googleapis.com/revoke",
  },
  microsoft: {
    // "common" accepts personal Microsoft accounts (Outlook.com, Hotmail) and work or school accounts.
    authorize: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
    token: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    revoke: null,
  },
};

/**
 * The narrowest scopes that cover reading, organizing and sending mail.
 * gmail.modify cannot delete mail permanently; Graph's Mail.ReadWrite can, but
 * the app only ever permanently deletes its own replaced drafts.
 */
export const OAUTH_SCOPES: Record<OAuthProvider, string[]> = {
  google: ["https://www.googleapis.com/auth/gmail.modify"],
  microsoft: [
    "offline_access",
    "https://graph.microsoft.com/User.Read",
    "https://graph.microsoft.com/Mail.ReadWrite",
    "https://graph.microsoft.com/Mail.Send",
  ],
};

/** Scopes that must have been granted; people can untick them on Google's consent screen. */
const REQUIRED: Record<OAuthProvider, RegExp[]> = {
  google: [/(^|\s)https:\/\/www\.googleapis\.com\/auth\/gmail\.modify(\s|$)/i],
  microsoft: [/(^|[\s/])Mail\.ReadWrite(\s|$)/i, /(^|[\s/])Mail\.Send(\s|$)/i],
};

export type OAuthErrorCode = "invalid_grant" | "invalid_client" | "scope_missing" | "no_refresh_token" | "failed";

export class OAuthError extends Error {
  constructor(public readonly code: OAuthErrorCode) {
    super(`OAuth failed: ${code}`);
    this.name = "OAuthError";
  }
}

export interface TokenSet {
  accessToken: string;
  refreshToken: string;
  /** Epoch milliseconds. */
  expiresAt: number;
}

export function createPkce() {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

export function createState() {
  return randomBytes(24).toString("base64url");
}

export function authorizationUrl(
  provider: OAuthProvider,
  client: Pick<OAuthClient, "clientId">,
  endpoints: OAuthEndpoints,
  options: { redirectUri: string; state: string; codeChallenge: string; loginHint?: string | null },
): string {
  const url = new URL(endpoints.authorize);
  const params = url.searchParams;
  params.set("client_id", client.clientId);
  params.set("redirect_uri", options.redirectUri);
  params.set("response_type", "code");
  params.set("scope", OAUTH_SCOPES[provider].join(" "));
  params.set("state", options.state);
  params.set("code_challenge", options.codeChallenge);
  params.set("code_challenge_method", "S256");
  if (options.loginHint) params.set("login_hint", options.loginHint);
  if (provider === "google") {
    // A refresh token is only issued with offline access, and again on every consent.
    params.set("access_type", "offline");
    params.set("prompt", "consent");
  } else {
    params.set("response_mode", "query");
    params.set("prompt", "select_account");
  }
  return url.toString();
}

interface TokenResponse {
  access_token?: unknown;
  refresh_token?: unknown;
  expires_in?: unknown;
  scope?: unknown;
}

async function tokenRequest(endpoints: OAuthEndpoints, body: URLSearchParams): Promise<TokenResponse> {
  try {
    const response = await httpRequest(endpoints.token, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body,
      timeoutMs: 20_000,
    });
    return (await response.json()) as TokenResponse;
  } catch (error) {
    if (error instanceof ApiStatusError) {
      if (error.reason === "invalid_grant") throw new OAuthError("invalid_grant");
      if (error.reason === "invalid_client" || error.reason === "unauthorized_client")
        throw new OAuthError("invalid_client");
      throw new OAuthError("failed");
    }
    throw error;
  }
}

function toTokenSet(
  provider: OAuthProvider,
  data: TokenResponse,
  previousRefreshToken: string | null,
  checkScopes: boolean,
): TokenSet {
  if (typeof data.access_token !== "string" || !data.access_token) throw new OAuthError("failed");
  const refreshToken = typeof data.refresh_token === "string" && data.refresh_token ? data.refresh_token : null;
  if (!refreshToken && !previousRefreshToken) throw new OAuthError("no_refresh_token");
  if (checkScopes) {
    const scope = typeof data.scope === "string" ? data.scope : "";
    if (!REQUIRED[provider].every((pattern) => pattern.test(scope))) throw new OAuthError("scope_missing");
  }
  const expiresIn = typeof data.expires_in === "number" ? data.expires_in : Number(data.expires_in);
  return {
    accessToken: data.access_token,
    refreshToken: refreshToken ?? previousRefreshToken!,
    expiresAt: Date.now() + (Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 3600) * 1000,
  };
}

export async function exchangeCode(
  provider: OAuthProvider,
  client: OAuthClient,
  endpoints: OAuthEndpoints,
  options: { code: string; redirectUri: string; codeVerifier: string },
): Promise<TokenSet> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: options.code,
    redirect_uri: options.redirectUri,
    client_id: client.clientId,
    client_secret: client.clientSecret,
    code_verifier: options.codeVerifier,
  });
  if (provider === "microsoft") body.set("scope", OAUTH_SCOPES.microsoft.join(" "));
  return toTokenSet(provider, await tokenRequest(endpoints, body), null, true);
}

export async function refreshTokens(
  provider: OAuthProvider,
  client: OAuthClient,
  endpoints: OAuthEndpoints,
  refreshToken: string,
): Promise<TokenSet> {
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: client.clientId,
    client_secret: client.clientSecret,
  });
  if (provider === "microsoft") body.set("scope", OAUTH_SCOPES.microsoft.join(" "));
  // Microsoft rotates refresh tokens; Google usually returns none and the old one stays valid.
  return toTokenSet(provider, await tokenRequest(endpoints, body), refreshToken, false);
}

/** Revokes the grant at the provider (Google). Best effort: the stored tokens are deleted either way. */
export async function revokeToken(endpoints: OAuthEndpoints, token: string): Promise<boolean> {
  if (!endpoints.revoke) return false;
  try {
    await httpRequest(endpoints.revoke, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token }),
      timeoutMs: 10_000,
    });
    return true;
  } catch {
    return false;
  }
}
