import "server-only";
import { listFolders, withImap, type MailLogin, type RemoteFolder } from "@repo/integrations/mail/imap";
import { NetworkGuardError, resolveMailEndpoint, type ResolvedEndpoint } from "@repo/integrations/mail/network-guard";
import { decryptSecret } from "@repo/integrations/mail/secrets";
import type { Database } from "@repo/types/database";
import type { MailAccountView, MailFolderView, MailboxesResponse, MailProviderId } from "@/lib/mail/types";
import type { createSupabaseServerClient } from "@/lib/server/supabase";
import { credentialsKey, guardOptions } from "./config";

export type Supabase = Awaited<ReturnType<typeof createSupabaseServerClient>>;
export type AccountRow = Database["public"]["Tables"]["mail_accounts"]["Row"];
export type FolderRow = Database["public"]["Tables"]["mail_folders"]["Row"];

export class MailConfigError extends Error {
  constructor() {
    super("CREDENTIALS_KEY is not configured");
    this.name = "MailConfigError";
  }
}

/** Everything needed to talk to one account's servers, for the duration of a request. */
export interface OpenAccount {
  row: AccountRow;
  login: MailLogin;
  imap: ResolvedEndpoint;
  smtp: ResolvedEndpoint;
}

export function toAccountView(row: AccountRow): MailAccountView {
  return {
    id: row.id,
    provider: row.provider as MailProviderId,
    emailAddress: row.email_address,
    displayName: row.display_name,
    senderName: row.sender_name,
    status: row.status as MailAccountView["status"],
    lastError: row.last_error,
    lastSyncedAt: row.last_synced_at,
  };
}

export async function loadMailboxes(supabase: Supabase): Promise<MailboxesResponse> {
  const [accounts, folders, counts] = await Promise.all([
    supabase.from("mail_accounts").select("*").order("created_at"),
    supabase.from("mail_folders").select("*"),
    supabase.rpc("mail_folder_counts"),
  ]);
  if (accounts.error || folders.error || counts.error) throw new Error("Mailboxes could not be loaded");
  const countBy = new Map((counts.data ?? []).map((c) => [c.folder_id, c]));
  const roleOrder = ["inbox", "drafts", "sent", "junk", "trash", "archive"];
  const sorted = [...(folders.data ?? [])].sort((a, b) => {
    const ra = a.role ? roleOrder.indexOf(a.role) : 99;
    const rb = b.role ? roleOrder.indexOf(b.role) : 99;
    return ra - rb || a.path.localeCompare(b.path);
  });
  return {
    accounts: (accounts.data ?? []).map(toAccountView),
    folders: sorted.map((f): MailFolderView => ({
      id: f.id,
      accountId: f.account_id,
      path: f.path,
      name: f.name,
      role: f.role as MailFolderView["role"],
      unread: Number(countBy.get(f.id)?.unread ?? 0),
      total: Number(countBy.get(f.id)?.total ?? 0),
      historyComplete: f.history_complete,
    })),
  };
}

export async function resolveEndpoints(row: Pick<AccountRow, "imap_host" | "imap_port" | "smtp_host" | "smtp_port">) {
  if (!row.imap_host || !row.imap_port || !row.smtp_host || !row.smtp_port) throw new NetworkGuardError("invalid_host");
  const options = guardOptions();
  const [imap, smtp] = await Promise.all([
    resolveMailEndpoint("imap", row.imap_host, row.imap_port, options),
    resolveMailEndpoint("smtp", row.smtp_host, row.smtp_port, options),
  ]);
  return { imap, smtp };
}

/** Loads an account of the signed-in person (RLS) with its decrypted credentials. */
export async function openAccount(supabase: Supabase, accountId: string): Promise<OpenAccount | null> {
  const key = credentialsKey();
  if (!key) throw new MailConfigError();
  const { data: row } = await supabase.from("mail_accounts").select("*").eq("id", accountId).maybeSingle();
  if (!row) return null;
  const { data: payload } = await supabase.rpc("mail_credentials_get", { p_account_id: accountId });
  if (!payload) return null;
  const password = decryptSecret(payload, key, accountId);
  const { imap, smtp } = await resolveEndpoints(row);
  return { row, login: { username: row.username ?? row.email_address, password }, imap, smtp };
}

export async function markAccount(supabase: Supabase, accountId: string, error: string | null) {
  await supabase
    .from("mail_accounts")
    .update(
      error
        ? { status: "error", last_error: error.slice(0, 64) }
        : { status: "active", last_error: null, last_synced_at: new Date().toISOString() },
    )
    .eq("id", accountId);
}

/** Brings the stored folder list in line with the server: new folders are added, renamed roles updated, removed ones deleted. */
export async function reconcileFolders(supabase: Supabase, accountId: string, remote: RemoteFolder[]) {
  const { data: stored } = await supabase.from("mail_folders").select("*").eq("account_id", accountId);
  const byPath = new Map((stored ?? []).map((f) => [f.path, f]));
  const selectable = remote.filter((f) => f.selectable);
  const remotePaths = new Set(selectable.map((f) => f.path));

  const inserts = selectable
    .filter((f) => !byPath.has(f.path))
    .map((f) => ({ account_id: accountId, path: f.path.slice(0, 512), name: f.name.slice(0, 256), role: f.role }));
  if (inserts.length) await supabase.from("mail_folders").insert(inserts);

  for (const folder of selectable) {
    const existing = byPath.get(folder.path);
    if (existing && (existing.role !== folder.role || existing.name !== folder.name)) {
      await supabase
        .from("mail_folders")
        .update({ role: folder.role, name: folder.name.slice(0, 256) })
        .eq("id", existing.id);
    }
  }
  const removed = (stored ?? []).filter((f) => !remotePaths.has(f.path)).map((f) => f.id);
  if (removed.length) await supabase.from("mail_folders").delete().in("id", removed);
}

/** Checks a login against IMAP and returns the server's folders. */
export async function verifyImap(imap: ResolvedEndpoint, login: MailLogin) {
  return withImap(imap, login, (client) => listFolders(client));
}
