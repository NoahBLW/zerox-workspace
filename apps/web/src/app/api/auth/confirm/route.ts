import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { DEFAULT_APP_PATH, SIGN_IN_PATH, safeNextPath } from "@/lib/auth-paths";
import { createSupabaseServerClient } from "@/lib/server/supabase";

const OTP_TYPES: readonly string[] = ["signup", "invite", "magiclink", "recovery", "email_change", "email"];
const isOtpType = (value: string | null): value is EmailOtpType => value !== null && OTP_TYPES.includes(value);

/**
 * Landing point for links in authentication e-mails (confirm address, reset
 * password). Supports both link formats Supabase can send:
 *   ?code=…                    PKCE flow (default e-mail templates)
 *   ?token_hash=…&type=…       token-hash flow (custom templates)
 * On success the session cookie is set and the person continues to `next`.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const next = safeNextPath(params.get("next"), DEFAULT_APP_PATH);
  const isRecovery = next.startsWith("/reset-password");
  const to = (path: string) => NextResponse.redirect(new URL(path, request.url));
  const supabase = await createSupabaseServerClient();

  const code = params.get("code");
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return to(next);
    // The link was opened in another browser than the one that asked for it. For sign-up the
    // address is confirmed anyway; a password reset must be requested again from this browser.
    return to(`${SIGN_IN_PATH}?notice=${isRecovery ? "resetOtherBrowser" : "confirmed"}`);
  }

  const tokenHash = params.get("token_hash");
  const type = params.get("type");
  if (tokenHash && isOtpType(type)) {
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
    if (!error) return to(next);
  }

  const expired = params.get("error_code") === "otp_expired";
  return to(`${SIGN_IN_PATH}?notice=${expired ? "linkExpired" : "linkInvalid"}`);
}
