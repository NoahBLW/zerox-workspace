"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { DEFAULT_APP_PATH, SETUP_PATH } from "@/lib/auth-paths";
import type { FormState } from "@/lib/form-state";
import { LOCALE_COOKIE } from "@/i18n/routing";
import { requireUser, withinRateLimit } from "@/lib/server/auth";
import { createSupabaseServerClient } from "@/lib/server/supabase";
import { parseForm, preferencesSchema, profileSchema } from "@/lib/validation";

type ProfileUpdate = {
  display_name?: string | null;
  workspace_name?: string | null;
  theme?: string;
  accent?: string;
  locale?: string | null;
  onboarding_completed_at?: string;
};

async function updateOwnProfile(update: ProfileUpdate): Promise<boolean> {
  const user = await requireUser();
  if (!(await withinRateLimit("profile:update", 60, 60))) return false;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("profiles").update(update).eq("id", user.id);
  return !error;
}

/** Step 1: names. Both optional; empty fields are stored as "not set". */
export async function saveSetupProfileAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseForm(profileSchema, formData, ["displayName", "workspaceName"]);
  if (!parsed.ok) return { status: "error", fieldErrors: parsed.fieldErrors };
  const saved = await updateOwnProfile({
    display_name: parsed.data.displayName,
    workspace_name: parsed.data.workspaceName,
  });
  if (!saved) return { status: "error", formError: "saveFailed" };
  redirect(`${SETUP_PATH}?step=2`);
}

/** Step 2: appearance and language. The language takes effect immediately on the next step. */
export async function saveSetupPreferencesAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseForm(preferencesSchema, formData, ["theme", "accent", "locale"]);
  if (!parsed.ok) return { status: "error", formError: "saveFailed" };
  if (!(await updateOwnProfile(parsed.data))) return { status: "error", formError: "saveFailed" };

  const cookieStore = await cookies();
  if (parsed.data.locale) {
    cookieStore.set(LOCALE_COOKIE, parsed.data.locale, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  } else if (parsed.data.locale === null) {
    cookieStore.delete(LOCALE_COOKIE);
  }
  redirect(`${SETUP_PATH}?step=3`);
}

/** Finishing and skipping both end onboarding; it is not shown again (HIG › Onboarding). */
export async function completeSetupAction(): Promise<void> {
  await updateOwnProfile({ onboarding_completed_at: new Date().toISOString() });
  redirect(DEFAULT_APP_PATH);
}
