import { NextResponse, type NextRequest } from "next/server";
import { SIGN_IN_PATH } from "@/lib/auth-paths";
import { createSupabaseServerClient } from "@/lib/server/supabase";

/**
 * Ends a session that can no longer be used — for example when the account was
 * deleted in another tab while this browser still held a valid token. Pages
 * and actions redirect here; they cannot clear cookies themselves.
 * Requests from other sites only get redirected, never signed out (no logout CSRF).
 */
export async function GET(request: NextRequest) {
  const site = request.headers.get("sec-fetch-site");
  const target = new URL(`${SIGN_IN_PATH}?notice=sessionEnded`, request.url);
  if (site && site !== "same-origin" && site !== "none")
    return NextResponse.redirect(new URL(SIGN_IN_PATH, request.url));

  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
  return NextResponse.redirect(target);
}
