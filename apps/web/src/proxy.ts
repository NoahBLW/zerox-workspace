import type { Database } from "@repo/types/database";
import { createServerClient } from "@supabase/ssr";
import createIntlMiddleware from "next-intl/middleware";
import { NextResponse, type NextRequest } from "next/server";
import { DEFAULT_APP_PATH, SIGN_IN_PATH, isAuthPage, isProtectedPath, needsSession } from "./lib/auth-paths";
import { createNonce, nonceCsp, sha256Source, staticCsp } from "./lib/csp";
import { PREFERENCES_SCRIPT } from "./lib/preferences-script";
import { serverEnv } from "./lib/server/env";
import { routing } from "./i18n/routing";

/**
 * Next.js 16 proxy (formerly middleware). Runs before every page request:
 *
 * 1. Session: on app and auth routes, refreshes the Supabase session cookie and
 *    reads the verified user. Static marketing pages are left untouched.
 * 2. Access: signed-out visitors are sent from /app and /setup to sign-in (with
 *    a safe return path); signed-in people are sent from sign-in to the app.
 *    Pages check again on the server — this is the first of two gates.
 * 3. Security headers: a per-request nonce CSP for dynamic app pages, a static
 *    CSP for pre-rendered pages.
 * 4. Locale: next-intl picks the language and rewrites to /[locale]/….
 */
const intl = createIntlMiddleware(routing);
const dev = process.env.NODE_ENV !== "production";
let preferencesHash: Promise<string> | undefined;

type CookieToSet = { name: string; value: string; options: Parameters<NextResponse["cookies"]["set"]>[2] };

export default async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const cookiesToSet: CookieToSet[] = [];
  let signedIn = false;

  if (needsSession(pathname)) {
    const { supabaseUrl, supabasePublishableKey } = serverEnv();
    const supabase = createServerClient<Database>(supabaseUrl, supabasePublishableKey, {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (toSet) => {
          for (const cookie of toSet) {
            // Forward refreshed tokens to this request's server rendering, and to the browser.
            request.cookies.set(cookie.name, cookie.value);
            cookiesToSet.push(cookie);
          }
        },
      },
    });
    const { data } = await supabase.auth.getClaims();
    signedIn = Boolean(data?.claims.sub);
  }

  let response: NextResponse;
  if (isProtectedPath(pathname) && !signedIn) {
    const target = new URL(SIGN_IN_PATH, request.url);
    target.searchParams.set("next", `${pathname}${search}`);
    response = NextResponse.redirect(target);
  } else if (isAuthPage(pathname) && signedIn) {
    response = NextResponse.redirect(new URL(DEFAULT_APP_PATH, request.url));
  } else {
    let csp = staticCsp(dev);
    if (isProtectedPath(pathname)) {
      preferencesHash ??= sha256Source(PREFERENCES_SCRIPT);
      csp = nonceCsp(createNonce(), [await preferencesHash], dev);
      // Next.js reads the nonce from the request's CSP header and applies it to its scripts.
      request.headers.set("content-security-policy", csp);
    }
    response = intl(request);
    response.headers.set("Content-Security-Policy", csp);
  }

  for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
  if (needsSession(pathname)) response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  // Everything except API routes, Next.js internals and files with an extension.
  matcher: "/((?!api|_next|_vercel|.*\\..*).*)",
};
