import "server-only";
import type { MessageContent } from "@repo/integrations/mail/imap";
import { sanitizeEmailHtml } from "@repo/integrations/mail/sanitize";
import { parseReferences } from "@repo/integrations/mail/threads";
import type { Database } from "@repo/types/database";
import type { MailAddress, MessageDetail, MessageListItem } from "@/lib/mail/types";
import { openAccount, type Supabase } from "./accounts";
import { readContent } from "./backend";

export type MessageRow = Database["public"]["Tables"]["mail_messages"]["Row"];

export const LIST_COLUMNS =
  "id, account_id, folder_id, message_id, subject, from_name, from_address, to_addresses, received_at, snippet, is_seen, is_flagged, is_answered, is_draft, has_attachments";

/**
 * One entry per message. Gmail lists a message in every label it carries, so
 * the Inbox and All Mail hold the same message; a copy of a sent message can
 * also arrive in the Inbox. Rows with the same Message-ID in one account are
 * the same message: `prefer` picks which copy to keep (default: the first).
 */
export function uniqueMessages<T extends Pick<MessageRow, "id" | "account_id" | "message_id">>(
  rows: T[],
  prefer: (candidate: T, kept: T) => boolean = () => false,
): T[] {
  const kept = new Map<string, number>();
  const result: T[] = [];
  for (const row of rows) {
    const key = row.message_id ? `${row.account_id}|${row.message_id}` : row.id;
    const index = kept.get(key);
    if (index === undefined) {
      kept.set(key, result.length);
      result.push(row);
    } else if (prefer(row, result[index]!)) result[index] = row;
  }
  return result;
}

type ListRow = Pick<
  MessageRow,
  | "id"
  | "account_id"
  | "folder_id"
  | "message_id"
  | "subject"
  | "from_name"
  | "from_address"
  | "to_addresses"
  | "received_at"
  | "snippet"
  | "is_seen"
  | "is_flagged"
  | "is_answered"
  | "is_draft"
  | "has_attachments"
>;

const asAddresses = (value: unknown): MailAddress[] =>
  Array.isArray(value)
    ? value
        .filter(
          (a: unknown): a is { name?: unknown; address: string } =>
            typeof a === "object" && a !== null && typeof (a as { address?: unknown }).address === "string",
        )
        .map((a) => ({ name: typeof a.name === "string" ? a.name : null, address: a.address }))
    : [];

export function toListItem(row: ListRow): MessageListItem {
  return {
    id: row.id,
    accountId: row.account_id,
    folderId: row.folder_id,
    subject: row.subject,
    fromName: row.from_name,
    fromAddress: row.from_address,
    to: asAddresses(row.to_addresses),
    receivedAt: row.received_at,
    snippet: row.snippet,
    seen: row.is_seen,
    flagged: row.is_flagged,
    answered: row.is_answered,
    draft: row.is_draft,
    hasAttachments: row.has_attachments,
  };
}

/**
 * Message bodies are not stored. The reader requests the detail (text and
 * attachment list) and, for HTML mail, the sandboxed body document right
 * after; a short-lived in-memory cache spares the second IMAP round trip. It
 * holds at most a few entries for two minutes and is never written to disk.
 */
const cache = new Map<string, { at: number; content: MessageContent }>();
const TTL = 120_000;

function cached(key: string) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.content;
  cache.delete(key);
  return null;
}

function remember(key: string, content: MessageContent) {
  cache.set(key, { at: Date.now(), content });
  for (const [k, v] of cache) if (cache.size > 16 || Date.now() - v.at > TTL) cache.delete(k);
}

export async function loadMessage(supabase: Supabase, userId: string, id: string) {
  const { data: row } = await supabase.from("mail_messages").select("*").eq("id", id).maybeSingle();
  if (!row) return null;
  const { data: folder } = await supabase.from("mail_folders").select("*").eq("id", row.folder_id).single();
  if (!folder) return null;
  return { row, folder, cacheKey: `${userId}:${id}` };
}

export async function loadContent(supabase: Supabase, userId: string, id: string) {
  const loaded = await loadMessage(supabase, userId, id);
  if (!loaded) return null;
  const hit = cached(loaded.cacheKey);
  if (hit) return { ...loaded, content: hit };
  const account = await openAccount(supabase, loaded.row.account_id);
  if (!account) return null;
  const content = await readContent(account, loaded.folder, loaded.row);
  if (!content) return null;
  remember(loaded.cacheKey, content);
  return { ...loaded, content };
}

/** Sanitized HTML with inline images resolved; remote images only on request. */
export function renderHtml(content: MessageContent, allowRemoteImages: boolean) {
  const html = (content.html ?? "").replace(/(["'(])cid:([^"'\s)>]+)/gi, (match, prefix: string, cid: string) => {
    const data = content.inlineImages[decodeURIComponent(cid).toLowerCase()];
    return data ? `${prefix}${data}` : match;
  });
  return sanitizeEmailHtml(html, { allowRemoteImages });
}

export async function messageDetail(supabase: Supabase, userId: string, id: string): Promise<MessageDetail | null> {
  const loaded = await loadContent(supabase, userId, id);
  if (!loaded) return null;
  const { row, content } = loaded;

  const thread = row.thread_key
    ? await supabase
        .from("mail_messages")
        .select(LIST_COLUMNS)
        .eq("account_id", row.account_id)
        .eq("thread_key", row.thread_key)
        .order("received_at", { ascending: true })
        .limit(50)
    : { data: [] };

  const html = content.html ? renderHtml(content, false) : null;
  return {
    ...toListItem(row),
    cc: asAddresses(row.cc_addresses),
    replyTo: content.replyTo,
    sentAt: row.sent_at,
    messageId: row.message_id,
    references: parseReferences(content.references),
    hasHtml: Boolean(content.html),
    text: content.text,
    blockedImages: html?.blockedImages ?? 0,
    attachments: content.attachments
      .filter((a) => !a.inline || !a.contentId || !content.inlineImages[a.contentId])
      .map((a) => ({ part: a.part, filename: a.filename, contentType: a.contentType, size: a.size })),
    // The opened copy stands for its message; then a copy in the same folder.
    thread: uniqueMessages(
      thread.data ?? [],
      (candidate, kept) =>
        kept.id !== row.id &&
        (candidate.id === row.id || (candidate.folder_id === row.folder_id && kept.folder_id !== row.folder_id)),
    ).map(toListItem),
  };
}
