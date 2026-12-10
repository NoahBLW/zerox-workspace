import "server-only";
import { GMAIL_ALL_MAIL } from "@repo/integrations/mail/gmail";
import {
  MailConnectionError,
  appendMessage,
  deleteMessage,
  ensureSentCopy,
  moveMessages,
  readMessage,
  setFlags,
  streamAttachment,
  withImap,
  type FolderRole,
  type MessageContent,
} from "@repo/integrations/mail/imap";
import {
  buildMessage,
  newMessageId,
  sendMessage,
  verifySmtp,
  type OutgoingMessage,
} from "@repo/integrations/mail/smtp";
import type { FolderRow, OpenAccount, Supabase } from "./accounts";
import { verifyImap } from "./accounts";
import { folderByRole } from "./folders";
import type { MessageRow } from "./messages";

/**
 * Mail operations for every kind of account. IMAP accounts go through
 * IMAP/SMTP; Gmail and Outlook accounts signed in with OAuth go through their
 * provider's API. Routes call these and never the protocols directly.
 */

type Identity = Pick<MessageRow, "uid" | "remote_id">;

/** The message reference a protocol call needs; a row without one is not addressable on that account. */
function uidOf(row: Identity): number {
  if (row.uid === null) throw new MailConnectionError("server_error");
  return row.uid;
}

function remoteOf(row: Pick<MessageRow, "remote_id"> | Pick<FolderRow, "remote_id">): string {
  if (!row.remote_id) throw new MailConnectionError("server_error");
  return row.remote_id;
}

const ref = (folder: FolderRow) => ({ remoteId: remoteOf(folder), role: folder.role as FolderRole | null });

export async function verifyAccount(account: OpenAccount) {
  if (account.kind === "api") {
    await account.mailbox.profile();
    return;
  }
  await verifyImap(account.imap, account.login);
  await verifySmtp(account.smtp, account.login);
}

export async function readContent(
  account: OpenAccount,
  folder: FolderRow,
  row: Identity,
): Promise<MessageContent | null> {
  if (account.kind === "api") return account.mailbox.read(remoteOf(row));
  return withImap(account.imap, account.login, (client) => readMessage(client, folder.path, uidOf(row)));
}

export async function openAttachment(
  account: OpenAccount,
  folder: FolderRow,
  row: Identity,
  part: string,
  maxBytes: number,
) {
  if (account.kind === "api") return account.mailbox.attachment(remoteOf(row), part, maxBytes);
  return streamAttachment(account.imap, account.login, folder.path, uidOf(row), part, maxBytes);
}

export async function changeFlags(
  account: OpenAccount,
  groups: { folder: FolderRow; rows: Identity[] }[],
  changes: { seen?: boolean; flagged?: boolean; answered?: boolean },
) {
  if (account.kind === "api") {
    // Neither API has a writable "answered" state; it is kept in the stored metadata only.
    if (changes.seen === undefined && changes.flagged === undefined) return;
    const ids = groups.flatMap((g) => g.rows.map(remoteOf));
    await account.mailbox.setFlags(ids, { seen: changes.seen, flagged: changes.flagged });
    return;
  }
  await withImap(account.imap, account.login, async (client) => {
    for (const { folder, rows } of groups) await setFlags(client, folder.path, rows.map(uidOf), changes);
  });
}

/**
 * Moves messages between two folders of one account. Returns the new identity
 * of every moved message (by row id) and whether the source keeps it — Gmail's
 * All Mail still lists a message that was moved back to the Inbox.
 */
export async function moveRows(
  account: OpenAccount,
  source: FolderRow,
  rows: (Identity & { id: string })[],
  destination: FolderRow,
): Promise<{ moved: Map<string, Identity>; sourceKeepsCopy: boolean }> {
  const moved = new Map<string, Identity>();
  if (account.kind === "api") {
    const map = await account.mailbox.move(rows.map(remoteOf), ref(source), ref(destination));
    for (const row of rows) {
      const next = map[remoteOf(row)];
      if (next) moved.set(row.id, { uid: null, remote_id: next });
    }
    const sourceKeepsCopy =
      account.mailbox.kind === "gmail" &&
      source.remote_id === GMAIL_ALL_MAIL &&
      destination.role !== "trash" &&
      destination.role !== "junk";
    return { moved, sourceKeepsCopy };
  }
  const uidMap = await withImap(account.imap, account.login, (client) =>
    moveMessages(client, source.path, rows.map(uidOf), destination.path),
  );
  for (const row of rows) {
    const next = uidMap[uidOf(row)];
    if (next) moved.set(row.id, { uid: next, remote_id: null });
  }
  return { moved, sourceKeepsCopy: false };
}

export class TooLargeError extends Error {
  constructor() {
    super("Message too large for this account");
    this.name = "TooLargeError";
  }
}

/** Sends a composed message. Returns warnings for steps after sending that did not work. */
export async function sendComposed(
  supabase: Supabase,
  account: OpenAccount,
  message: OutgoingMessage,
  replyTo: (Identity & { id: string; folder: FolderRow }) | null,
): Promise<string[]> {
  const warnings: string[] = [];
  if (account.kind === "api") {
    // The provider removes Bcc from delivered copies and keeps it in the copy it files in Sent.
    const raw = await buildMessage(message, {
      messageId: newMessageId(account.row.email_address.split("@")[1] ?? ""),
      keepBcc: true,
    });
    if (raw.length > account.mailbox.maxRawBytes) throw new TooLargeError();
    await account.mailbox.send(raw, { replyToRemoteId: replyTo?.remote_id ?? null });
  } else {
    const { messageId, sentCopy } = await sendMessage(account.smtp, account.login, message);
    if (!account.row.saves_sent) {
      const sent = await folderByRole(supabase, account.row.id, "sent");
      if (sent) {
        await withImap(account.imap, account.login, (client) =>
          ensureSentCopy(client, sent.path, messageId, sentCopy),
        ).catch(() => warnings.push("sent_copy_failed"));
      } else warnings.push("no_sent_folder");
    }
  }
  // After a successful send, everything else is best effort: the message is already on its way.
  if (replyTo) {
    await changeFlags(account, [{ folder: replyTo.folder, rows: [replyTo] }], { answered: true })
      .then(() => supabase.from("mail_messages").update({ is_answered: true }).eq("id", replyTo.id))
      .catch(() => undefined);
  }
  return warnings;
}

/** Stores a draft on the provider; returns the identity of the stored copy. */
export async function saveDraftRemote(
  account: OpenAccount,
  drafts: FolderRow,
  message: OutgoingMessage,
  replyToRemoteId: string | null,
): Promise<{ identity: Identity | null; messageId: string; size: number }> {
  const messageId = newMessageId(account.row.email_address.split("@")[1] ?? "");
  const raw = await buildMessage(message, { messageId, keepBcc: true });
  if (account.kind === "api") {
    if (raw.length > account.mailbox.maxRawBytes) throw new TooLargeError();
    const remoteId = await account.mailbox.saveDraft(raw, { replyToRemoteId });
    return { identity: remoteId ? { uid: null, remote_id: remoteId } : null, messageId, size: raw.length };
  }
  const uid = await withImap(account.imap, account.login, (client) =>
    appendMessage(client, drafts.path, raw, ["\\Draft", "\\Seen"]),
  );
  return { identity: uid ? { uid, remote_id: null } : null, messageId, size: raw.length };
}

export async function deleteDraftRemote(account: OpenAccount, folder: FolderRow, row: Identity) {
  if (account.kind === "api") return account.mailbox.deleteDraft(remoteOf(row));
  await withImap(account.imap, account.login, (client) => deleteMessage(client, folder.path, uidOf(row)));
}
