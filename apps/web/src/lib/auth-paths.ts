/**
 * Route classification and redirect safety, shared by the proxy and server code.
 * Pure functions, unit-tested.
 */

/** Areas that require a signed-in user. */
export const PROTECTED_PREFIXES = ["/app", "/setup"] as const;

/** Pages for signed-out users; signed-in users are sent to the app instead. */
export const AUTH_PAGES = ["/sign-in", "/sign-up", "/forgot-password"] as const;

export const SIGN_IN_PATH = "/sign-in";
export const DEFAULT_APP_PATH = "/app/inbox";
export const SETUP_PATH = "/setup";

const matches = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);

export function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some((prefix) => matches(pathname, prefix));
}

export function isAuthPage(pathname: string): boolean {
  return AUTH_PAGES.some((prefix) => matches(pathname, prefix));
}

/** Paths whose requests need the session cookie refreshed (everything except the static marketing pages). */
export function needsSession(pathname: string): boolean {
  return isProtectedPath(pathname) || isAuthPage(pathname) || matches(pathname, "/reset-password");
}

/**
 * Accepts a post-login destination only if it is a path inside the app on this
 * origin. Anything else — absolute URLs, protocol-relative `//host`, backslash
 * tricks, encoded control characters — falls back to the default. Prevents open
 * redirects through `?next=`.
 */
export function safeNextPath(value: unknown, fallback: string = DEFAULT_APP_PATH): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 512) return fallback;
  let decoded: string;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    return fallback;
  }
  if (!decoded.startsWith("/") || decoded.startsWith("//") || decoded.includes("\\")) return fallback;
  // eslint-disable-next-line no-control-regex -- rejecting control characters is the point
  if (/[\u0000-\u001f\u007f]/.test(decoded)) return fallback;
  const url = new URL(decoded, "https://placeholder.invalid");
  if (url.origin !== "https://placeholder.invalid") return fallback;
  const path = `${url.pathname}${url.search}`;
  return isProtectedPath(url.pathname) || url.pathname === "/reset-password" ? path : fallback;
}
