"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormState } from "@/lib/form-state";
import type { SyncedPreferences } from "@/lib/client-preferences";
import { requireUser, withinRateLimit } from "@/lib/server/auth";
import {
  createSupabaseAdminClient,
  createSupabaseServerClient,
  createSupabaseStatelessClient,
} from "@/lib/server/supabase";
import { deleteAccountSchema, parseForm, preferencesSchema, profileSchema } from "@/lib/validation";

export async function updateProfileAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = parseForm(profileSchema, formData, ["displayName", "workspaceName"]);
  if (!parsed.ok) return { status: "error", fieldErrors: parsed.fieldErrors };
  if (!(await withinRateLimit("profile:update", 60, 60))) return { status: "error", formError: "rateLimitedAction" };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("profiles")
    .update({ display_name: parsed.data.displayName, workspace_name: parsed.data.workspaceName })
    .eq("id", user.id);
  if (error) return { status: "error", formError: "saveFailed" };
  revalidatePath("/app", "layout");
  return { status: "success" };
}

/**
 * Called by the client whenever appearance or language changes while signed in.
 * Returns the profile's new `updated_at` (server time) so the device can tell
 * fresh account values from stale ones later, or false if nothing was saved.
 */
export async function savePreferencesAction(change: SyncedPreferences): Promise<string | false> {
  const user = await requireUser();
  const parsed = preferencesSchema.safeParse(change);
  if (!parsed.success || Object.keys(parsed.data).length === 0) return false;
  if (!(await withinRateLimit("profile:update", 60, 60))) return false;

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("profiles")
    .update(parsed.data)
    .eq("id", user.id)
    .select("updated_at")
    .single();
  return error ? false : data.updated_at;
}

/**
 * Deletes the account and everything that belongs to it (cascades from auth.users).
 * Requires the current password, so an unattended signed-in browser is not enough.
 */
export async function deleteAccountAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseForm(deleteAccountSchema, formData, ["password"]);
  if (!parsed.ok) return { status: "error", fieldErrors: parsed.fieldErrors };

  // Fresh check against the auth server, not only the session token.
  const supabase = await createSupabaseServerClient();
  const { data: current, error: userError } = await supabase.auth.getUser();
  if (userError || !current.user?.email) redirect("/sign-in");
  if (!(await withinRateLimit("account:delete", 5, 60 * 60)))
    return { status: "error", formError: "rateLimitedAction" };

  const verifier = createSupabaseStatelessClient();
  const { error: passwordError } = await verifier.auth.signInWithPassword({
    email: current.user.email,
    password: parsed.data.password,
  });
  if (passwordError) return { status: "error", fieldErrors: { password: "passwordIncorrect" } };
  await verifier.auth.signOut();

  const { error } = await createSupabaseAdminClient().auth.admin.deleteUser(current.user.id);
  if (error) return { status: "error", formError: "saveFailed" };

  // The account no longer exists; clear this browser's session cookies.
  await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
  redirect("/account-deleted");
}
