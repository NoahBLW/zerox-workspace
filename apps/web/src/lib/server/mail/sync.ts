import "server-only";
import type { ApiFolderState, ApiMessage } from "@repo/integrations/mail/api-mailbox";
import {
  fetchOlder,
  listFolders,
  syncFolder,
  withImap,
  type FolderState,
  type MessageSummary,
} from "@repo/integrations/mail/imap";
import {
  reconcileFolders,
  type ApiAccount,
  type FolderRow,
  type ImapAccount,
  type OpenAccount,
  type Supabase,
} from "./accounts";

/**
 * Sync strategy (serverless-friendly, no permanent connections):
 * - runs when the inbox is opened, every few minutes while it stays visible,
 *   and on demand; each call is bounded (see SYNC_LIMITS) and reports `more`;
 * - special folders (Inbox, Drafts, Sent, Archive, Trash) sync automatically,
 *   other folders when they are opened;
 * - per folder: new UIDs since the last sync, flag changes (CONDSTORE when the
 *   server supports it), and removals; a changed UIDVALIDITY starts over;
 * - older history loads in batches when the person scrolls to the end.
 *
 * Gmail and Outlook accounts signed in with OAuth follow the same plan through
 * their APIs: the provider reports changes since a stored position (Gmail's
 * history id, Graph's last-modified time) instead of UIDs and MODSEQ.
 */

const AUTO_SYNC_ROLES = new Set(["inbox", "drafts", "sent", "archive", "trash"]);

export function toRow(accountId: string, folderId: string, m: MessageSummary | ApiMessage) {
  return {
    account_id: accountId,
    folder_id: folderId,
    uid: "uid" in m ? m.uid : null,
    remote_id: "remoteId" in m ? m.remoteId : null,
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
  for (const [identity, list] of [
    ["folder_id,uid", rows.filter((r) => r.uid !== null)],
    ["folder_id,remote_id", rows.filter((r) => r.remote_id !== null)],
  ] as const) {
    for (let i = 0; i < list.length; i += 200) {
      const { error } = await supabase
        .from("mail_messages")
        .upsert(list.slice(i, i + 200), { onConflict: identity, ignoreDuplicates: true });
      if (error) throw new Error(`Messages could not be stored (${error.code})`);
    }
  }
}

async function uidBounds(supabase: Supabase, folderId: string) {
  const [low, high] = await Promise.all([
    supabase.from("mail_messages").select("uid").eq("folder_id", folderId).order("uid", { ascending: true }).limit(1),
    supabase.from("mail_messages").select("uid").eq("folder_id", folderId).order("uid", { ascending: false }).limit(1),
  ]);
  return { minUid: low.data?.[0]?.uid ?? null, maxUid: high.data?.[0]?.uid ?? null };
}

const AUTO_SYNC = (folder: FolderRow, requested: string | undefined) =>
  (folder.role !== null && AUTO_SYNC_ROLES.has(folder.role)) || folder.id === requested;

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
  return account.kind === "api"
    ? syncApiAccount(supabase, account, options)
    : syncImapAccount(supabase, account, options);
}

async function syncImapAccount(supabase: Supabase, account: ImapAccount, options: { folderId?: string }) {
  return withImap(account.imap, account.login, async (client) => {
    await reconcileFolders(supabase, account.row.id, await listFolders(client));
    const { data: folders } = await supabase.from("mail_folders").select("*").eq("account_id", account.row.id);
    const targets = (folders ?? []).filter((f) => AUTO_SYNC(f, options.folderId));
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

// ---------------------------------------------------------------- API accounts (Gmail, Graph)

/** How much of a folder is stored: the range the provider sync keeps up to date. */
async function apiFolderState(supabase: Supabase, folder: FolderRow): Promise<ApiFolderState | null> {
  if (!folder.remote_id) return null;
  const [count, oldest] = await Promise.all([
    supabase.from("mail_messages").select("id", { count: "exact", head: true }).eq("folder_id", folder.id),
    supabase
      .from("mail_messages")
      .select("received_at")
      .eq("folder_id", folder.id)
      .order("received_at", { ascending: true })
      .limit(1),
  ]);
  return {
    remoteId: folder.remote_id,
    role: folder.role as ApiFolderState["role"],
    syncToken: folder.sync_token,
    storedCount: count.count ?? 0,
    oldestReceivedAt: oldest.data?.[0]?.received_at ?? null,
  };
}

async function storedRemoteIds(supabase: Supabase, folderId: string, ids: string[]) {
  const found = new Set<string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabase
      .from("mail_messages")
      .select("remote_id")
      .eq("folder_id", folderId)
      .in("remote_id", ids.slice(i, i + 200));
    if (error) throw new Error(`Messages could not be read (${error.code})`);
    for (const row of data) if (row.remote_id) found.add(row.remote_id);
  }
  return found;
}

async function syncApiFolder(supabase: Supabase, account: ApiAccount, folder: FolderRow) {
  const state = await apiFolderState(supabase, folder);
  if (!state) return { changed: false, more: false };
  const result = await account.mailbox.syncFolder(state, (ids) => storedRemoteIds(supabase, folder.id, ids));
  let changed = result.added.length > 0;

  if (result.reset && state.storedCount > 0) {
    await supabase.from("mail_messages").delete().eq("folder_id", folder.id);
    changed = true;
  }
  await insertMessages(
    supabase,
    result.added.map((m) => toRow(account.row.id, folder.id, m)),
  );
  if (result.flagUpdates.length) {
    const { data } = await supabase.rpc("mail_apply_remote_flags", {
      p_folder_id: folder.id,
      p_flags: result.flagUpdates,
    });
    changed ||= (data ?? 0) > 0;
  }
  for (let i = 0; i < result.removed.length; i += 200) {
    const { count } = await supabase
      .from("mail_messages")
      .delete({ count: "exact" })
      .eq("folder_id", folder.id)
      .in("remote_id", result.removed.slice(i, i + 200));
    changed ||= (count ?? 0) > 0;
  }
  if (result.existing) {
    const { data } = await supabase.rpc("mail_prune_remote", {
      p_folder_id: folder.id,
      p_since: result.existing.since,
      p_existing: result.existing.ids,
    });
    changed ||= (data ?? 0) > 0;
  }
  await supabase
    .from("mail_folders")
    .update({
      sync_token: result.syncToken.slice(0, 512),
      ...(result.historyComplete === null ? {} : { history_complete: result.historyComplete }),
      last_synced_at: new Date().toISOString(),
    })
    .eq("id", folder.id);
  return { changed, more: result.more };
}

async function syncApiAccount(supabase: Supabase, account: ApiAccount, options: { folderId?: string }) {
  await reconcileFolders(supabase, account.row.id, await account.mailbox.listFolders());
  const { data: folders } = await supabase.from("mail_folders").select("*").eq("account_id", account.row.id);
  let changed = false;
  let more = false;
  for (const folder of (folders ?? []).filter((f) => AUTO_SYNC(f, options.folderId))) {
    const result = await syncApiFolder(supabase, account, folder);
    changed ||= result.changed;
    more ||= result.more;
  }
  return { changed, more };
}

/** Loads the next batch of older messages for one folder. */
export async function syncOlder(supabase: Supabase, account: OpenAccount, folder: FolderRow) {
  if (account.kind === "api") {
    const state = await apiFolderState(supabase, folder);
    if (!state?.oldestReceivedAt) return { added: 0, historyComplete: folder.history_complete };
    const result = await account.mailbox.fetchOlder(state);
    await insertMessages(
      supabase,
      result.added.map((m) => toRow(account.row.id, folder.id, m)),
    );
    await supabase.from("mail_folders").update({ history_complete: result.historyComplete }).eq("id", folder.id);
    return { added: result.added.length, historyComplete: result.historyComplete };
  }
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
