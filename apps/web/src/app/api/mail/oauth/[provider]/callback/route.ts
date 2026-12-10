import { exchangeCode } from "@repo/integrations/mail/oauth";
import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { reconcileFolders } from "@/lib/server/mail/accounts";
import { credentialsKey, oauthClient, oauthEndpoints } from "@/lib/server/mail/config";
import {
  FLOW_COOKIE_PATH,
  callbackUri,
  flowCookieName,
  mailboxFor,
  openFlow,
  parseSignInProvider,
  sameState,
  saveSignedInAccount,
  signInErrorCode,
} from "@/lib/server/mail/oauth-flow";
import { appOrigin } from "@/lib/server/origin";
import { createSupabaseServerClient } from "@/lib/server/supabase";

export const maxDuration = 60;

type Params = { params: Promise<{ provider: string }> };

/**
 * Where Google or Microsoft send the browser back after consent. This request
 * comes from the provider's site, so it is accepted only together with the
 * pending sign-in cookie of the same person (state and PKCE verifier).
 */
export async function GET(request: NextRequest, { params }: Params) {
  const provider = parseSignInProvider((await params).provider);
  if (!provider) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const search = request.nextUrl.searchParams;
  const origin = await appOrigin();
  const cookieName = flowCookieName(provider);

  const finish = (returnTo: string, result: { connected: string } | { error: string }) => {
    const url = new URL(returnTo, origin);
    if ("connected" in result) url.searchParams.set("mailConnected", result.connected);
    else url.searchParams.set("mailError", result.error);
    const response = NextResponse.redirect(url, 303);
    response.cookies.set(cookieName, "", { path: FLOW_COOKIE_PATH, maxAge: 0 });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  };

  const key = credentialsKey();
  if (!key) return finish("/app/inbox", { error: "mail_not_configured" });
  const supabase = await createSupabaseServerClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) return finish("/app/inbox", { error: "not_signed_in" });

  const flow = openFlow(request.cookies.get(cookieName)?.value, key, userId);
  if (!flow || flow.provider !== provider || !sameState(flow.state, search.get("state")))
    return finish(flow?.returnTo ?? "/app/inbox", { error: "oauth_expired" });
  if (search.get("error")) {
    return finish(flow.returnTo, { error: search.get("error") === "access_denied" ? "oauth_denied" : "failed" });
  }
  const code = search.get("code");
  if (!code || code.length > 4096) return finish(flow.returnTo, { error: "oauth_expired" });

  const { data: allowed } = await supabase.rpc("consume_rate_limit", {
    p_action: "mail:connect",
    p_limit: 10,
    p_window_seconds: 900,
  });
  if (!allowed) return finish(flow.returnTo, { error: "rate_limited" });
  const client = oauthClient(provider);
  if (!client) return finish(flow.returnTo, { error: "oauth_not_configured" });

  try {
    const tokens = await exchangeCode(provider, client, oauthEndpoints(provider), {
      code,
      redirectUri: callbackUri(origin, provider),
      codeVerifier: flow.verifier,
    });
    const mailbox = mailboxFor(provider, () => Promise.resolve(tokens.accessToken));
    const profile = await mailbox.profile();
    const saved = await saveSignedInAccount(supabase, key, {
      provider,
      profile,
      tokens,
      reconnectId: flow.accountId,
    });
    if ("error" in saved) return finish(flow.returnTo, saved);
    // Folders now, so the sidebar is complete right away; the first sync would add them otherwise.
    await mailbox
      .listFolders()
      .then((folders) => reconcileFolders(supabase, saved.accountId, folders))
      .catch(() => undefined);
    revalidatePath("/", "layout");
    return finish(flow.returnTo, { connected: saved.accountId });
  } catch (error) {
    const code = signInErrorCode(error);
    if (code === "failed") console.error("mail sign-in failed", error instanceof Error ? error.name : "unknown");
    return finish(flow.returnTo, { error: code });
  }
}
