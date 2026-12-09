/**
 * Content-Security-Policy, built per response by the proxy.
 *
 * - Signed-in app pages are rendered per request, so they get a fresh nonce:
 *   only scripts carrying it (Next.js adds it to its own) or the known hash of
 *   the preferences script may run. 'strict-dynamic' lets those trusted scripts
 *   load the app's code chunks. Injected markup cannot execute.
 * - Static pages (landing, sign-in) are pre-rendered once for everyone and
 *   cannot carry a per-request nonce; they allow inline scripts but nothing
 *   from other origins.
 */

const COMMON = [
  "default-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
];

export function staticCsp(dev: boolean): string {
  return [
    ...COMMON,
    `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
    `connect-src 'self'${dev ? " ws: wss:" : ""}`,
  ].join("; ");
}

export function nonceCsp(nonce: string, scriptHashes: string[], dev: boolean): string {
  const hashes = scriptHashes.map((hash) => `'${hash}'`).join(" ");
  return [
    ...COMMON,
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' ${hashes}${dev ? " 'unsafe-eval'" : ""}`,
    `connect-src 'self'${dev ? " ws: wss:" : ""}`,
  ].join("; ");
}

export function createNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}

export async function sha256Source(content: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content));
  return `sha256-${btoa(String.fromCharCode(...new Uint8Array(digest)))}`;
}
