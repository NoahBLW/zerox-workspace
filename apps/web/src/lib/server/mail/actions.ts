"use server";

import { verifySmtp } from "@repo/integrations/mail/smtp";
import { detectProvider, suggestedUsername, type ProviderInfo } from "@repo/integrations/mail/providers";
import { revokeToken } from "@repo/integrations/mail/oauth";
import { decryptSecret, encryptSecret } from "@repo/integrations/mail/secrets";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { mailErrorCode } from "@/lib/server/api";
import { getSessionUser, withinRateLimit } from "@/lib/server/auth";
import { createSupabaseServerClient } from "@/lib/server/supabase";
import type { MailErrorCode } from "@/lib/mail/types";
import { markAccount, openAccount, reconcileFolders, resolveEndpoints, verifyImap } from "./accounts";
import { verifyAccount } from "./backend";
import { SIGN_IN_FOR, credentialsKey, oauthEndpoints, signInOptions, type SignInProvider } from "./config";
import { parseTokens, signInProviderOf } from "./tokens";

/**
 * Account connection (setup assistant and Settings). The password is an
 * app-specific password wherever the provider offers one; it is checked
 * against the real servers before anything is stored, then encrypted.
 */

export type ConnectError =
  | MailErrorCode
  | "invalid_email"
  | "password_required"
  | "oauth_required"
  | "unsupported_provider"
  | "already_connected";

export interface DetectedProvider {
  id: ProviderInfo["id"];
  name: string;
  auth: ProviderInfo["auth"];
  appPasswordHelp: string | null;
  username: string;
  imapHost: string;
  imapPort: number;
  smtpHost: string;
  smtpPort: number;
  /** "guess": the settings are a likely default, shown for confirmation. */
  source: "domain" | "mx" | "srv" | "guess";
  /** Sign-in with the provider (Gmail API, Graph), when this server has it set up. */
  signIn: SignInProvider | null;
}

const email = z
  .email()
  .max(254)
  .transform((value) => value.trim().toLowerCase());

export async function detectMailProviderAction(
  input: string,
): Promise<{ ok: true; provider: DetectedProvider } | { ok: false; error: ConnectError }> {
  if (!(await getSessionUser())) return { ok: false, error: "not_signed_in" };
  const parsed = email.safeParse(input.trim());
  if (!parsed.success) return { ok: false, error: "invalid_email" };
  if (!(await withinRateLimit("mail:detect", 30, 300))) return { ok: false, error: "rate_limited" };
  const { provider, source } = await detectProvider(parsed.data);
  const signIn = provider.id === "gmail" || provider.id === "outlook" ? SIGN_IN_FOR[provider.id] : null;
  return {
    ok: true,
    provider: {
      id: provider.id,
      name: provider.name,
      auth: provider.auth,
      appPasswordHelp: provider.appPasswordHelp ?? null,
      username: suggestedUsername(parsed.data, provider),
      imapHost: provider.settings?.imap.host ?? "",
      imapPort: provider.settings?.imap.port ?? 993,
      smtpHost: provider.settings?.smtp.host ?? "",
      smtpPort: provider.settings?.smtp.port ?? 587,
      source,
      signIn: signIn && signInOptions()[signIn] ? signIn : null,
    },
  };
}

const host = z
  .string()
  .trim()
  .min(1)
  .max(253)
  .regex(/^[a-z0-9.-]+$/i);

const connectSchema = z.object({
  email,
  password: z.string().min(1).max(512),
  username: z.string().trim().max(254).optional(),
  senderName: z.string().trim().max(80).optional(),
  imapHost: host.optional(),
  imapPort: z.coerce.number().int().optional(),
  smtpHost: host.optional(),
  smtpPort: z.coerce.number().int().optional(),
});

export type ConnectInput = z.input<typeof connectSchema>;

export async function connectMailAccountAction(
  input: ConnectInput,
): Promise<{ ok: true; accountId: string } | { ok: false; error: ConnectError }> {
  const user = await getSessionUser();
  if (!user) return { ok: false, error: "not_signed_in" };
  const key = credentialsKey();
  if (!key) return { ok: false, error: "mail_not_configured" };
  const parsed = connectSchema.safeParse(input);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    return {
      ok: false,
      error: field === "email" ? "invalid_email" : field === "password" ? "password_required" : "invalid_request",
    };
  }
  // Limits password guessing through this server against any mail provider.
  if (!(await withinRateLimit("mail:connect", 10, 900))) return { ok: false, error: "rate_limited" };
  const data = parsed.data;

  // Provider details are always worked out here, never taken from the browser.
  const { provider } = await detectProvider(data.email);
  if (provider.auth === "oauth" && provider.id === "outlook") return { ok: false, error: "oauth_required" };
  if (provider.auth === "unsupported") return { ok: false, error: "unsupported_provider" };
  const settings = {
    imap_host: data.imapHost ?? provider.settings?.imap.host ?? null,
    imap_port: data.imapPort ?? provider.settings?.imap.port ?? 993,
    smtp_host: data.smtpHost ?? provider.settings?.smtp.host ?? null,
    smtp_port: data.smtpPort ?? provider.settings?.smtp.port ?? 587,
  };
  const login = { username: data.username || suggestedUsername(data.email, provider), password: data.password };

  try {
    const { imap, smtp } = await resolveEndpoints(settings);
    const folders = await verifyImap(imap, login);
    await verifySmtp(smtp, login);

    const supabase = await createSupabaseServerClient();
    const { data: row, error } = await supabase
      .from("mail_accounts")
      .insert({
        provider: provider.id === "icloud" || provider.id === "gmail" ? provider.id : "imap",
        auth_method: "password",
        email_address: data.email,
        sender_name: data.senderName || null,
        username: login.username,
        ...settings,
        saves_sent: provider.savesSentMessages,
      })
      .select("id")
      .single();
    if (error?.code === "23505") return { ok: false, error: "already_connected" };
    if (error || !row) {
      // Codes only: messages can contain the address.
      console.error("mail account insert failed", error?.code);
      return { ok: false, error: "failed" };
    }

    const stored = await supabase.rpc("mail_credentials_set", {
      p_account_id: row.id,
      p_payload: encryptSecret(data.password, key, row.id),
    });
    if (stored.error) {
      console.error("mail credentials could not be stored", stored.error.code);
      await supabase.from("mail_accounts").delete().eq("id", row.id);
      return { ok: false, error: "failed" };
    }
    await reconcileFolders(supabase, row.id, folders);
    revalidatePath("/", "layout");
    return { ok: true, accountId: row.id };
  } catch (error) {
    const code = mailErrorCode(error);
    if (code === "failed")
      console.error("mail account connection failed", error instanceof Error ? error.name : "unknown");
    return { ok: false, error: code };
  }
}

const accountId = z.uuid();

export async function testMailAccountAction(id: string): Promise<{ ok: true } | { ok: false; error: ConnectError }> {
  if (!(await getSessionUser())) return { ok: false, error: "not_signed_in" };
  const parsed = accountId.safeParse(id);
  if (!parsed.success) return { ok: false, error: "invalid_request" };
  if (!(await withinRateLimit("mail:connect", 10, 900))) return { ok: false, error: "rate_limited" };
  const supabase = await createSupabaseServerClient();
  try {
    const account = await openAccount(supabase, parsed.data);
    if (!account) return { ok: false, error: "not_found" };
    await verifyAccount(account);
    await markAccount(supabase, parsed.data, null);
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    const code = mailErrorCode(error);
    await markAccount(supabase, parsed.data, code);
    revalidatePath("/", "layout");
    return { ok: false, error: code };
  }
}

export async function updateMailPasswordAction(
  id: string,
  password: string,
): Promise<{ ok: true } | { ok: false; error: ConnectError }> {
  if (!(await getSessionUser())) return { ok: false, error: "not_signed_in" };
  const key = credentialsKey();
  if (!key) return { ok: false, error: "mail_not_configured" };
  const parsed = z.object({ id: accountId, password: z.string().min(1).max(512) }).safeParse({ id, password });
  if (!parsed.success) return { ok: false, error: "password_required" };
  if (!(await withinRateLimit("mail:connect", 10, 900))) return { ok: false, error: "rate_limited" };
  const supabase = await createSupabaseServerClient();
  const { data: row } = await supabase.from("mail_accounts").select("*").eq("id", parsed.data.id).maybeSingle();
  if (!row) return { ok: false, error: "not_found" };
  // Accounts signed in with Google or Microsoft have no password here; they sign in again instead.
  if (row.auth_method === "oauth") return { ok: false, error: "invalid_request" };
  try {
    const { imap, smtp } = await resolveEndpoints(row);
    const login = { username: row.username ?? row.email_address, password: parsed.data.password };
    await verifyImap(imap, login);
    await verifySmtp(smtp, login);
    const stored = await supabase.rpc("mail_credentials_set", {
      p_account_id: row.id,
      p_payload: encryptSecret(parsed.data.password, key, row.id),
    });
    if (stored.error) return { ok: false, error: "failed" };
    await markAccount(supabase, row.id, null);
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    return { ok: false, error: mailErrorCode(error) };
  }
}

export async function updateMailAccountAction(
  id: string,
  senderName: string,
): Promise<{ ok: true } | { ok: false; error: ConnectError }> {
  if (!(await getSessionUser())) return { ok: false, error: "not_signed_in" };
  const parsed = z.object({ id: accountId, senderName: z.string().trim().max(80) }).safeParse({ id, senderName });
  if (!parsed.success) return { ok: false, error: "invalid_request" };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("mail_accounts")
    .update({ sender_name: parsed.data.senderName || null })
    .eq("id", parsed.data.id);
  if (error) return { ok: false, error: "failed" };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Removes the connection and everything stored for it here. Mail on the provider's servers is not touched. */
export async function removeMailAccountAction(id: string): Promise<{ ok: true } | { ok: false; error: ConnectError }> {
  if (!(await getSessionUser())) return { ok: false, error: "not_signed_in" };
  const parsed = accountId.safeParse(id);
  if (!parsed.success) return { ok: false, error: "invalid_request" };
  const supabase = await createSupabaseServerClient();
  await revokeGrant(supabase, parsed.data);
  const { error } = await supabase.from("mail_accounts").delete().eq("id", parsed.data);
  if (error) return { ok: false, error: "failed" };
  revalidatePath("/", "layout");
  return { ok: true };
}

/**
 * Ends the app's access at the provider when an OAuth account is removed
 * (Google offers revocation; Microsoft accounts are disconnected under
 * account.microsoft.com → Privacy → Apps and services). Best effort: the
 * stored tokens are deleted with the account either way.
 */
async function revokeGrant(supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>, id: string) {
  const key = credentialsKey();
  const { data: row } = await supabase.from("mail_accounts").select("*").eq("id", id).maybeSingle();
  if (!key || row?.auth_method !== "oauth") return;
  try {
    const { data: payload } = await supabase.rpc("mail_credentials_get", { p_account_id: id });
    if (!payload) return;
    const tokens = parseTokens(decryptSecret(payload, key, id));
    await revokeToken(oauthEndpoints(signInProviderOf(row)), tokens.refreshToken);
  } catch {
    // Nothing to revoke with: unreadable or already invalid tokens.
  }
}
