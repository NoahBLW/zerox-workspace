import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { SETUP_PATH, SIGN_IN_PATH } from "@/lib/auth-paths";
import { createSupabaseServerClient } from "./supabase";

/** Clears a session whose account no longer exists (see app/api/auth/sign-out). */
const END_SESSION_PATH = "/api/auth/sign-out";

export interface SessionUser {
  id: string;
  email: string | null;
}

/**
 * The signed-in user for this request, from the verified session token
 * (`getClaims` checks the JWT signature). Deduplicated per request.
 * The proxy already redirects signed-out visitors; this is the second,
 * server-side check that every protected page and action performs itself.
 */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims.sub) return null;
  return { id: data.claims.sub, email: typeof data.claims.email === "string" ? data.claims.email : null };
});

export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect(SIGN_IN_PATH);
  return user;
}

export const getProfile = cache(async () => {
  const user = await requireUser();
  const supabase = await createSupabaseServerClient();
  // RLS limits the query to the caller's own row; the filter makes the intent explicit.
  const { data, error } = await supabase.from("profiles").select("*").eq("id", user.id).maybeSingle();
  if (error) throw new Error(`Profile could not be loaded: ${error.message}`);
  // A valid token without a profile means the account was deleted meanwhile.
  if (!data) redirect(END_SESSION_PATH);
  return data;
});

export type Profile = Awaited<ReturnType<typeof getProfile>>;

/** For app pages: signed in and set up, otherwise sends the person where they need to go. */
export async function requireOnboardedProfile(): Promise<Profile> {
  const profile = await getProfile();
  if (!profile.onboarding_completed_at) redirect(SETUP_PATH);
  return profile;
}

/**
 * Consumes one unit of the caller's rate limit for an action.
 * Returns false when the limit is exhausted.
 */
export async function withinRateLimit(action: string, limit: number, windowSeconds: number): Promise<boolean> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("consume_rate_limit", {
    p_action: action,
    p_limit: limit,
    p_window_seconds: windowSeconds,
  });
  // 23503: the account behind this still-valid token was deleted meanwhile.
  if (error?.code === "23503") redirect(END_SESSION_PATH);
  if (error) throw new Error(`Rate limit check failed: ${error.message}`);
  return data;
}
