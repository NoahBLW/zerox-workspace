import "server-only";
import {
  fetchOlder,
  listFolders,
  syncFolder,
  withImap,
  type FolderState,
  type MessageSummary,
} from "@repo/integrations/mail/imap";
import { reconcileFolders, type FolderRow, type OpenAccount, type Supabase } from "./accounts";

/**
 * Sync strategy (serverless-friendly, no permanent connections):
 * - runs when the inbox is opened, every few minutes while it stays visible,
 *   and on demand; each call is bounded (see SYNC_LIMITS) and reports `more`;
 * - special folders (Inbox, Drafts, Sent, Archive, Trash) sync automatically,
 *   other folders when they are opened;
 * - per folder: new UIDs since the last sync, flag changes (CONDSTORE when the
 *   server supports it), and removals; a changed UIDVALIDITY starts over;
 * - older history loads in batches when the person scrolls to the end.
 */

const AUTO_SYNC_ROLES = new Set(["inbox", "drafts", "sent", "archive", "trash"]);

export function toRow(accountId: string, folderId: string, m: MessageSummary) {
  return {
    account_id: accountId,
    folder_id: folderId,
    uid: m.uid,
    message_id: m.messageId,
    thread_key: m.threadKey,
    in_reply_to: m.inReplyTo,
    subject: m.subject,
    from_name: m.from?.name ?? null,
    from_address: m.from?.address ?? null,
    to_addresses: m.to,
    cc_addresses: m.cc,
    sent_at: m.sentAt,
    received_at: m.receivedAt,
    snippet: m.snippet ? m.snippet.slice(0, 300) : null,
    is_seen: m.seen,
    is_flagged: m.flagged,
    is_answered: m.answered,
    is_draft: m.draft,
    has_attachments: m.hasAttachments,
    size_bytes: m.size,
  };
}

async function insertMessages(supabase: Supabase, rows: ReturnType<typeof toRow>[]) {
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await supabase
      .from("mail_messages")
      .upsert(rows.slice(i, i + 200), { onConflict: "folder_id,uid", ignoreDuplicates: true });
    if (error) throw new Error(`Messages could not be stored (${error.code})`);
  }
}

async function uidBounds(supabase: Supabase, folderId: string) {
  const [low, high] = await Promise.all([
    supabase.from("mail_messages").select("uid").eq("folder_id", folderId).order("uid", { ascending: true }).limit(1),
    supabase.from("mail_messages").select("uid").eq("folder_id", folderId).order("uid", { ascending: false }).limit(1),
  ]);
  return { minUid: low.data?.[0]?.uid ?? null, maxUid: high.data?.[0]?.uid ?? null };
}

async function syncOne(
  client: Parameters<typeof syncFolder>[0],
  supabase: Supabase,
  accountId: string,
  folder: FolderRow,
) {
  const bounds = await uidBounds(supabase, folder.id);
  const state: FolderState = {
    path: folder.path,
    uidValidity: folder.uid_validity === null ? null : String(folder.uid_validity),
    uidNext: folder.uid_next,
    highestModseq: folder.highest_modseq,
    ...bounds,
  };
  const result = await syncFolder(client, state);
  let changed = result.added.length > 0;

  if (result.reset && bounds.maxUid !== null) {
    await supabase.from("mail_messages").delete().eq("folder_id", folder.id);
    changed = true;
  }
  await insertMessages(
    supabase,
    result.added.map((m) => toRow(accountId, folder.id, m)),
  );
  if (result.flagUpdates.length) {
    const { data } = await supabase.rpc("mail_apply_flags", { p_folder_id: folder.id, p_flags: result.flagUpdates });
    changed ||= (data ?? 0) > 0;
  }
  if (result.existingUids && bounds.minUid !== null && bounds.maxUid !== null) {
    const { data } = await supabase.rpc("mail_prune_folder", {
      p_folder_id: folder.id,
      p_min_uid: bounds.minUid,
      p_max_uid: bounds.maxUid,
      p_existing: result.existingUids,
    });
    changed ||= (data ?? 0) > 0;
  }
  await supabase
    .from("mail_folders")
    .update({
      uid_validity: Number(result.uidValidity),
      uid_next: result.uidNext,
      highest_modseq: result.highestModseq,
      ...(result.historyComplete === null ? {} : { history_complete: result.historyComplete }),
      last_synced_at: new Date().toISOString(),
    })
    .eq("id", folder.id);
  return { changed, more: result.more };
}

export async function syncAccount(supabase: Supabase, account: OpenAccount, options: { folderId?: string } = {}) {
  return withImap(account.imap, account.login, async (client) => {
    await reconcileFolders(supabase, account.row.id, await listFolders(client));
    const { data: folders } = await supabase.from("mail_folders").select("*").eq("account_id", account.row.id);
    const targets = (folders ?? []).filter((f) => (f.role && AUTO_SYNC_ROLES.has(f.role)) || f.id === options.folderId);
    let changed = false;
    let more = false;
    for (const folder of targets) {
      const result = await syncOne(client, supabase, account.row.id, folder);
      changed ||= result.changed;
      more ||= result.more;
    }
    return { changed, more };
  });
}

/** Loads the next batch of older messages for one folder. */
export async function syncOlder(supabase: Supabase, account: OpenAccount, folder: FolderRow) {
  const { minUid } = await uidBounds(supabase, folder.id);
  if (minUid === null) return { added: 0, historyComplete: folder.history_complete };
  const result = await withImap(account.imap, account.login, (client) => fetchOlder(client, folder.path, minUid));
  await insertMessages(
    supabase,
    result.added.map((m) => toRow(account.row.id, folder.id, m)),
  );
  await supabase.from("mail_folders").update({ history_complete: result.historyComplete }).eq("id", folder.id);
  return { added: result.added.length, historyComplete: result.historyComplete };
}
