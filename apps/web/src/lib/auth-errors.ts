/**
 * Maps Supabase Auth error codes to translation keys under `AuthErrors.*`.
 * Every message says what happened and what to do next (HIG › Writing:
 * "be clear about what someone can do to fix it").
 */

export type AuthErrorKey =
  | "invalidCredentials"
  | "emailNotConfirmed"
  | "rateLimited"
  | "emailRateLimited"
  | "weakPassword"
  | "samePassword"
  | "signupDisabled"
  | "sessionExpired"
  | "reauthenticationNeeded"
  | "network"
  | "unknown";

const BY_CODE: Record<string, AuthErrorKey> = {
  invalid_credentials: "invalidCredentials",
  email_not_confirmed: "emailNotConfirmed",
  over_request_rate_limit: "rateLimited",
  over_email_send_rate_limit: "emailRateLimited",
  weak_password: "weakPassword",
  same_password: "samePassword",
  signup_disabled: "signupDisabled",
  email_provider_disabled: "signupDisabled",
  session_not_found: "sessionExpired",
  session_expired: "sessionExpired",
  refresh_token_not_found: "sessionExpired",
  reauthentication_needed: "reauthenticationNeeded",
  reauthentication_not_valid: "reauthenticationNeeded",
};

export function authErrorKey(error: { code?: string | undefined; status?: number | undefined } | null): AuthErrorKey {
  if (!error) return "unknown";
  if (error.code && BY_CODE[error.code]) return BY_CODE[error.code]!;
  if (error.status === 429) return "rateLimited";
  if (error.status === undefined || error.status === 0) return "network";
  return "unknown";
}
