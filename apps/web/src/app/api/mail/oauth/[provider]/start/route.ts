import { authorizationUrl, createPkce, createState } from "@repo/integrations/mail/oauth";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { apiContext } from "@/lib/server/api";
import { credentialsKey, oauthClient, oauthEndpoints } from "@/lib/server/mail/config";
import {
  FLOW_COOKIE_PATH,
  callbackUri,
  flowCookieName,
  parseSignInProvider,
  safeReturnPath,
  sealFlow,
} from "@/lib/server/mail/oauth-flow";
import { appOrigin } from "@/lib/server/origin";

type Params = { params: Promise<{ provider: string }> };

/**
 * Starts "Continue with Google / Microsoft": a link in the app's own pages,
 * answered with a redirect to the provider's consent screen. Errors lead back
 * to the page the person came from, with a code the page explains.
 */
export async function GET(request: NextRequest, { params }: Params) {
  const provider = parseSignInProvider((await params).provider);
  if (!provider) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const search = request.nextUrl.searchParams;
  const returnTo = safeReturnPath(search.get("return"));
  const origin = await appOrigin();
  const back = (code: string) => {
    const url = new URL(returnTo, origin);
    url.searchParams.set("mailError", code);
    return NextResponse.redirect(url, 303);
  };

  const context = await apiContext(request, { rateLimit: { action: "mail:oauth", limit: 20, windowSeconds: 900 } });
  if (context instanceof Response) {
    // Requests from other sites get no redirect at all.
    if (context.status === 403) return context;
    return back(
      context.status === 401 ? "not_signed_in" : context.status === 429 ? "rate_limited" : "mail_not_configured",
    );
  }
  const key = credentialsKey();
  const client = oauthClient(provider);
  if (!key || !client) return back("oauth_not_configured");

  // "Sign In Again" for an existing account: it must be the person's own account of this provider.
  const reconnect = z.uuid().safeParse(search.get("account"));
  let loginHint = z.email().max(254).safeParse(search.get("hint")).data ?? null;
  if (reconnect.success) {
    const { data: row } = await context.supabase
      .from("mail_accounts")
      .select("provider, auth_method, email_address")
      .eq("id", reconnect.data)
      .maybeSingle();
    if (!row || row.auth_method !== "oauth" || row.provider !== (provider === "google" ? "gmail" : "outlook"))
      return back("not_found");
    loginHint = row.email_address;
  }

  const state = createState();
  const pkce = createPkce();
  const sealed = sealFlow(
    {
      provider,
      state,
      verifier: pkce.verifier,
      returnTo,
      accountId: reconnect.success ? reconnect.data : null,
      createdAt: Date.now(),
    },
    key,
    context.userId,
  );
  const response = NextResponse.redirect(
    authorizationUrl(provider, client, oauthEndpoints(provider), {
      redirectUri: callbackUri(origin, provider),
      state,
      codeChallenge: pkce.challenge,
      loginHint,
    }),
    303,
  );
  response.cookies.set(flowCookieName(provider), sealed, {
    httpOnly: true,
    secure: origin.startsWith("https://"),
    // Lax: the cookie comes back with the provider's top-level redirect to the callback.
    sameSite: "lax",
    path: FLOW_COOKIE_PATH,
    maxAge: 600,
  });
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
