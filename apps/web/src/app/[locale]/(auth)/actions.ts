"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { authErrorKey } from "@/lib/auth-errors";
import { SETUP_PATH, SIGN_IN_PATH, safeNextPath } from "@/lib/auth-paths";
import type { FormState } from "@/lib/form-state";
import { LOCALE_COOKIE } from "@/i18n/routing";
import { appOrigin } from "@/lib/server/origin";
import { createSupabaseServerClient } from "@/lib/server/supabase";
import { isSignupAllowed } from "@/lib/signup-policy";
import {
  formValue,
  parseForm,
  requestResetSchema,
  signInSchema,
  signUpSchema,
  updatePasswordSchema,
} from "@/lib/validation";

const LOCALE_COOKIE_OPTIONS = { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" } as const;

export async function signInAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const email = formValue(formData, "email");
  const parsed = parseForm(signInSchema, formData, ["email", "password"]);
  if (!parsed.ok) return { status: "error", fieldErrors: parsed.fieldErrors, values: { email } };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return { status: "error", formError: authErrorKey(error), values: { email: parsed.data.email } };

  // Bring the account's language to this device, then continue where the person was going.
  const { data: profile } = await supabase.from("profiles").select("locale, onboarding_completed_at").single();
  if (profile?.locale) (await cookies()).set(LOCALE_COOKIE, profile.locale, LOCALE_COOKIE_OPTIONS);
  redirect(profile?.onboarding_completed_at ? safeNextPath(formValue(formData, "next")) : SETUP_PATH);
}

export async function signUpAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const email = formValue(formData, "email");
  const parsed = parseForm(signUpSchema, formData, ["email", "password"]);
  if (!parsed.ok) return { status: "error", fieldErrors: parsed.fieldErrors, values: { email } };
  if (!isSignupAllowed(parsed.data.email)) {
    return { status: "error", formError: "signupInviteOnly", values: { email: parsed.data.email } };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signUp({
    ...parsed.data,
    options: { emailRedirectTo: `${await appOrigin()}/api/auth/confirm?next=${encodeURIComponent(SETUP_PATH)}` },
  });
  if (error) return { status: "error", formError: authErrorKey(error), values: { email: parsed.data.email } };

  // Instances without e-mail confirmation sign people in immediately.
  if (data.session) redirect(SETUP_PATH);
  // Same answer whether or not the address already has an account (no account enumeration).
  return { status: "success", values: { email: parsed.data.email } };
}

export async function requestPasswordResetAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const email = formValue(formData, "email");
  const parsed = parseForm(requestResetSchema, formData, ["email"]);
  if (!parsed.ok) return { status: "error", fieldErrors: parsed.fieldErrors, values: { email } };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${await appOrigin()}/api/auth/confirm?next=${encodeURIComponent("/reset-password")}`,
  });
  // Only rate limits are reported; anything else answers like success to avoid revealing accounts.
  const key = error ? authErrorKey(error) : null;
  if (key === "rateLimited" || key === "emailRateLimited") {
    return { status: "error", formError: key, values: { email: parsed.data.email } };
  }
  return { status: "success", values: { email: parsed.data.email } };
}

export async function updatePasswordAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseForm(updatePasswordSchema, formData, ["password", "confirm"]);
  if (!parsed.ok) return { status: "error", fieldErrors: parsed.fieldErrors };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) return { status: "error", formError: authErrorKey(error) };
  redirect("/app/settings?notice=passwordUpdated");
}

export async function signOutAction(): Promise<void> {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  redirect(`${SIGN_IN_PATH}?notice=signedOut`);
}
