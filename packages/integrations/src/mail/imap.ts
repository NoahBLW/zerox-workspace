import {
  ImapFlow,
  type FetchMessageObject,
  type FetchQueryObject,
  type ListResponse,
  type MessageStructureObject,
} from "imapflow";
import { isIP } from "node:net";
import type { Readable } from "node:stream";
import type { ResolvedEndpoint } from "./network-guard";
import { snippetFrom } from "./sanitize";
import { decodeTextPart, htmlToText } from "./text";
import { normalizeMessageId, threadKey } from "./threads";

/**
 * IMAP access: connect, list folders, sync message metadata in bounded
 * batches, read one message, change flags, move, append.
 *
 * Connections are short-lived (one per request) because the app runs on
 * serverless functions; there is no long-running IDLE connection.
 */

export interface MailLogin {
  username: string;
  password: string;
}

export type MailErrorCode =
  "auth_failed" | "tls_failed" | "timeout" | "connection_failed" | "server_error" | "rate_limited";

/** A connection problem, reduced to a code. Server responses are not kept: they can contain personal data. */
export class MailConnectionError extends Error {
  constructor(public readonly code: MailErrorCode) {
    super(`Mail connection failed: ${code}`);
    this.name = "MailConnectionError";
  }
}

const TLS_CODES = new Set([
  "CERT_HAS_EXPIRED",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "ERR_TLS_CERT_ALTNAME_INVALID",
  "ERR_SSL_WRONG_VERSION_NUMBER",
  "EPROTO",
]);

export function classifyMailError(error: unknown): MailErrorCode {
  if (error instanceof MailConnectionError) return error.code;
  const e = (error ?? {}) as { code?: string; authenticationFailed?: boolean; responseCode?: number; message?: string };
  if (e.authenticationFailed || e.code === "EAUTH" || e.responseCode === 535 || e.responseCode === 534)
    return "auth_failed";
  if (e.code && TLS_CODES.has(e.code)) return "tls_failed";
  if (
    e.code === "ETIMEDOUT" ||
    e.code === "ETIMEOUT" ||
    e.code === "CONNECT_TIMEOUT" ||
    /timeout/i.test(e.message ?? "")
  ) {
    return "timeout";
  }
  if (
    e.code === "ECONNREFUSED" ||
    e.code === "ECONNRESET" ||
    e.code === "EHOSTUNREACH" ||
    e.code === "ENETUNREACH" ||
    e.code === "ESOCKET" ||
    e.code === "ECONNECTION" ||
    e.code === "NoConnection"
  ) {
    return "connection_failed";
  }
  return "server_error";
}

export function tlsOptions(endpoint: ResolvedEndpoint) {
  return {
    // SNI carries host names only; an IP literal is verified against the certificate's IP entries.
    servername: isIP(endpoint.hostname) ? undefined : endpoint.hostname,
    minVersion: "TLSv1.2" as const,
    rejectUnauthorized: endpoint.insecureTls !== true,
  };
}

function connectClient(endpoint: ResolvedEndpoint, login: MailLogin): ImapFlow {
  const client = new ImapFlow({
    // Connect to the address the network guard checked; the host name is used for TLS only.
    host: endpoint.address,
    servername: isIP(endpoint.hostname) ? undefined : endpoint.hostname,
    port: endpoint.port,
    secure: endpoint.security === "tls",
    doSTARTTLS: endpoint.security === "starttls" ? true : undefined,
    tls: tlsOptions(endpoint),
    auth: { user: login.username, pass: login.password },
    logger: false,
    disableAutoIdle: true,
    connectionTimeout: 15_000,
    greetingTimeout: 10_000,
    socketTimeout: 60_000,
  });
  // Errors after connect are reported through the promise of the running command.
  client.on("error", () => undefined);
  return client;
}

export async function withImap<T>(
  endpoint: ResolvedEndpoint,
  login: MailLogin,
  run: (client: ImapFlow) => Promise<T>,
): Promise<T> {
  const client = connectClient(endpoint, login);
  try {
    await client.connect();
  } catch (error) {
    throw new MailConnectionError(classifyMailError(error));
  }
  try {
    return await run(client);
  } finally {
    await client.logout().catch(() => client.close());
  }
}

// ---------------------------------------------------------------- folders

export type FolderRole = "inbox" | "sent" | "drafts" | "archive" | "trash" | "junk";

export interface RemoteFolder {
  path: string;
  name: string;
  role: FolderRole | null;
  /** Folders that cannot be opened (\Noselect containers). */
  selectable: boolean;
  /** Gmail's "All Mail": large, never synced automatically. */
  isAllMail: boolean;
}

const SPECIAL_USE: Record<string, FolderRole> = {
  "\\Inbox": "inbox",
  "\\Sent": "sent",
  "\\Drafts": "drafts",
  "\\Archive": "archive",
  "\\Trash": "trash",
  "\\Junk": "junk",
};

export function mapFolders(list: ListResponse[]): RemoteFolder[] {
  const folders = list.map((entry) => ({
    path: entry.path,
    name: entry.path.toUpperCase() === "INBOX" ? "Inbox" : entry.name,
    role: entry.path.toUpperCase() === "INBOX" ? ("inbox" as const) : (SPECIAL_USE[entry.specialUse ?? ""] ?? null),
    selectable: !entry.flags.has("\\Noselect") && !entry.flags.has("\\NonExistent"),
    isAllMail: entry.specialUse === "\\All",
  }));
  // Gmail has no \Archive folder; archiving there means "remove from Inbox", i.e. move to All Mail.
  if (!folders.some((f) => f.role === "archive")) {
    const allMail = folders.find((f) => f.isAllMail);
    if (allMail) allMail.role = "archive";
  }
  // One folder per role: the first one the server lists wins.
  const seen = new Set<FolderRole>();
  for (const folder of folders) {
    if (!folder.role) continue;
    if (seen.has(folder.role)) folder.role = null;
    else seen.add(folder.role);
  }
  return folders;
}

export async function listFolders(client: ImapFlow): Promise<RemoteFolder[]> {
  return mapFolders(await client.list());
}

// ---------------------------------------------------------------- message metadata

// A type alias (not an interface) so addresses can be stored as JSON columns directly.
export type Address = {
  name: string | null;
  address: string;
};

export interface MessageSummary {
  uid: number;
  messageId: string | null;
  threadKey: string | null;
  inReplyTo: string | null;
  subject: string | null;
  from: Address | null;
  to: Address[];
  cc: Address[];
  sentAt: string | null;
  receivedAt: string;
  snippet: string;
  seen: boolean;
  flagged: boolean;
  answered: boolean;
  draft: boolean;
  hasAttachments: boolean;
  size: number | null;
}

const cut = (value: string | undefined | null, max: number) => (value ? value.slice(0, max) : null);

function addresses(list: { name?: string; address?: string }[] | undefined, max = 50): Address[] {
  return (list ?? [])
    .filter((a): a is { name?: string; address: string } => Boolean(a.address))
    .slice(0, max)
    .map((a) => ({ name: cut(a.name, 256), address: a.address.slice(0, 254).toLowerCase() }));
}

function toIso(value: Date | string | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function flagsOf(flags: Set<string> | undefined) {
  return {
    seen: flags?.has("\\Seen") ?? false,
    flagged: flags?.has("\\Flagged") ?? false,
    answered: flags?.has("\\Answered") ?? false,
    draft: flags?.has("\\Draft") ?? false,
  };
}

/** Walks a body structure, depth first. */
function* walk(node: MessageStructureObject | undefined): Generator<MessageStructureObject> {
  if (!node) return;
  yield node;
  for (const child of node.childNodes ?? []) yield* walk(child);
}

const isAttachment = (node: MessageStructureObject) =>
  !node.childNodes &&
  (node.disposition === "attachment" ||
    (!node.type.startsWith("text/") &&
      !node.type.startsWith("multipart/") &&
      !(node.disposition === "inline" && node.id)));

/** The text part to show (and to build the preview from): text/plain first, then text/html. */
export function bodyParts(structure: MessageStructureObject | undefined) {
  let text: MessageStructureObject | undefined;
  let html: MessageStructureObject | undefined;
  for (const node of walk(structure)) {
    if (node.childNodes || node.disposition === "attachment") continue;
    if (node.type === "message/rfc822") break; // a forwarded message's parts are its own
    if (node.type === "text/plain" && !text) text = node;
    if (node.type === "text/html" && !html) html = node;
  }
  // Single-part messages have no part number; IMAP calls that part "1".
  const key = (node: MessageStructureObject | undefined) => (node ? (node.part ?? "1") : undefined);
  return { text, html, textKey: key(text), htmlKey: key(html) };
}

/** The leaf node for an IMAP part number; a single-part message is its own part "1". */
function partNode(structure: MessageStructureObject | undefined, key: string) {
  if (structure && !structure.childNodes) return structure;
  for (const node of walk(structure)) if (!node.childNodes && node.part === key) return node;
  return undefined;
}

export function hasAttachments(structure: MessageStructureObject | undefined): boolean {
  for (const node of walk(structure)) if (isAttachment(node)) return true;
  return false;
}

const SUMMARY_QUERY: FetchQueryObject = {
  uid: true,
  flags: true,
  envelope: true,
  bodyStructure: true,
  internalDate: true,
  size: true,
  headers: ["references"],
};

function summarize(message: FetchMessageObject, snippet: string): MessageSummary {
  const env = message.envelope ?? {};
  const referencesHeader = message.headers?.toString("utf8").replace(/^references:\s*/i, "") ?? null;
  const receivedAt = toIso(message.internalDate) ?? toIso(env.date) ?? new Date(0).toISOString();
  return {
    uid: message.uid,
    messageId: cut(normalizeMessageId(env.messageId), 998),
    threadKey: cut(
      threadKey({ messageId: env.messageId, inReplyTo: env.inReplyTo, references: referencesHeader }),
      998,
    ),
    inReplyTo: cut(normalizeMessageId(env.inReplyTo), 998),
    subject: cut(env.subject, 998),
    from: addresses(env.from)[0] ?? null,
    to: addresses(env.to),
    cc: addresses(env.cc),
    sentAt: toIso(env.date),
    receivedAt,
    snippet,
    ...flagsOf(message.flags),
    hasAttachments: hasAttachments(message.bodyStructure),
    size: message.size ?? null,
  };
}

/**
 * Fetch summaries for a message range, including a short text preview. Each
 * preview needs only the first few kilobytes of one body part, fetched in one
 * command per distinct part number.
 */
async function fetchSummaries(client: ImapFlow, range: string, byUid: boolean): Promise<MessageSummary[]> {
  const messages: FetchMessageObject[] = [];
  for await (const message of client.fetch(range, SUMMARY_QUERY, { uid: byUid })) messages.push(message);

  const previews = new Map<number, string>();
  const groups = new Map<string, FetchMessageObject[]>();
  for (const message of messages) {
    const { textKey, htmlKey } = bodyParts(message.bodyStructure);
    const key = textKey ?? htmlKey;
    if (!key) continue;
    groups.set(key, [...(groups.get(key) ?? []), message]);
  }
  for (const [key, group] of groups) {
    const uids = group.map((m) => m.uid).join(",");
    for await (const part of client.fetch(uids, { uid: true, bodyParts: [{ key, maxLength: 3072 }] }, { uid: true })) {
      const raw = part.bodyParts?.get(key);
      const message = group.find((m) => m.uid === part.uid);
      if (!raw || !message) continue;
      const node = partNode(message.bodyStructure, key);
      const decoded = decodeTextPart(raw, node?.encoding, node?.parameters?.charset, true);
      previews.set(part.uid, snippetFrom(node?.type === "text/html" ? htmlToText(decoded) : decoded, 280));
    }
  }
  return messages.map((m) => summarize(m, previews.get(m.uid) ?? "")).sort((a, b) => a.uid - b.uid);
}

// ---------------------------------------------------------------- folder sync

export interface FolderState {
  path: string;
  uidValidity: string | null;
  uidNext: number | null;
  highestModseq: string | null;
  /** Lowest and highest UID stored locally, or null when nothing is stored. */
  minUid: number | null;
  maxUid: number | null;
}

export interface FolderSyncResult {
  uidValidity: string;
  uidNext: number;
  highestModseq: string | null;
  /** UIDVALIDITY changed or first sync: everything stored for the folder must be replaced. */
  reset: boolean;
  added: MessageSummary[];
  flagUpdates: { uid: number; seen: boolean; flagged: boolean; answered: boolean; draft: boolean }[];
  /** UIDs that still exist between minUid and maxUid; stored messages outside this list were removed. */
  existingUids: number[] | null;
  /** True when the folder's oldest message is now stored. */
  historyComplete: boolean | null;
  /** More new messages are waiting; call again. */
  more: boolean;
}

export const SYNC_LIMITS = { initial: 150, newPerCall: 250, older: 100 } as const;

export async function syncFolder(client: ImapFlow, state: FolderState): Promise<FolderSyncResult> {
  const lock = await client.getMailboxLock(state.path, { readOnly: true });
  try {
    const mailbox = client.mailbox;
    if (!mailbox) throw new MailConnectionError("server_error");
    const uidValidity = String(mailbox.uidValidity);
    const uidNext = Number(mailbox.uidNext);
    const highestModseq = mailbox.highestModseq ? String(mailbox.highestModseq) : null;
    const exists = mailbox.exists;

    const reset = state.uidValidity !== uidValidity || state.maxUid === null;
    if (reset) {
      const from = Math.max(1, exists - SYNC_LIMITS.initial + 1);
      const added = exists > 0 ? await fetchSummaries(client, `${from}:*`, false) : [];
      return {
        uidValidity,
        uidNext,
        highestModseq,
        reset: true,
        added,
        flagUpdates: [],
        existingUids: null,
        historyComplete: exists <= SYNC_LIMITS.initial,
        more: false,
      };
    }

    // New messages since the last sync, oldest first, at most one batch per call.
    let added: MessageSummary[] = [];
    let more = false;
    const nextUid = Math.max(state.uidNext ?? 0, (state.maxUid ?? 0) + 1);
    if (uidNext > nextUid && exists > 0) {
      const found = (await client.search({ uid: `${nextUid}:*` }, { uid: true })) || [];
      const fresh = found.filter((uid) => uid >= nextUid).sort((a, b) => a - b);
      const batch = fresh.slice(0, SYNC_LIMITS.newPerCall);
      more = fresh.length > batch.length;
      if (batch.length > 0) added = await fetchSummaries(client, batch.join(","), true);
    }

    // Flag changes and removals among the messages stored so far.
    const range = `${state.minUid}:${state.maxUid}`;
    const flagUpdates: FolderSyncResult["flagUpdates"] = [];
    // With CONDSTORE (a modseq is reported) only changed messages are fetched; without it, all flags in the range.
    const canDiff = Boolean(state.highestModseq && highestModseq);
    if (!(canDiff && state.highestModseq === highestModseq)) {
      const options =
        canDiff && state.highestModseq ? { uid: true, changedSince: BigInt(state.highestModseq) } : { uid: true };
      for await (const message of client.fetch(range, { uid: true, flags: true }, options)) {
        flagUpdates.push({ uid: message.uid, ...flagsOf(message.flags) });
      }
    }
    const existingUids = ((await client.search({ uid: range }, { uid: true })) || []).sort((a, b) => a - b);

    const lastAdded = added.at(-1)?.uid;
    return {
      uidValidity,
      uidNext: more && lastAdded ? lastAdded + 1 : uidNext,
      highestModseq,
      reset: false,
      added,
      flagUpdates,
      existingUids,
      historyComplete: null,
      more,
    };
  } finally {
    lock.release();
  }
}

/** The next batch of older messages below `beforeUid`. */
export async function fetchOlder(client: ImapFlow, path: string, beforeUid: number) {
  const lock = await client.getMailboxLock(path, { readOnly: true });
  try {
    if (beforeUid <= 1) return { added: [], historyComplete: true };
    const older = ((await client.search({ uid: `1:${beforeUid - 1}` }, { uid: true })) || []).sort((a, b) => a - b);
    const batch = older.slice(-SYNC_LIMITS.older);
    const added = batch.length > 0 ? await fetchSummaries(client, batch.join(","), true) : [];
    return { added, historyComplete: older.length <= SYNC_LIMITS.older };
  } finally {
    lock.release();
  }
}

// ---------------------------------------------------------------- reading one message

export interface AttachmentInfo {
  part: string;
  filename: string;
  contentType: string;
  size: number | null;
  inline: boolean;
  contentId: string | null;
}

export interface MessageContent {
  html: string | null;
  text: string | null;
  attachments: AttachmentInfo[];
  /** Inline images referenced by `cid:` in the HTML, as data URLs. */
  inlineImages: Record<string, string>;
  references: string | null;
  replyTo: Address[];
}

const BODY_LIMIT = 2 * 1024 * 1024;
const INLINE_IMAGE_LIMIT = 1024 * 1024;
const INLINE_TOTAL_LIMIT = 4 * 1024 * 1024;
const INLINE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

async function readStream(stream: Readable, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
    size += buffer.length;
    if (size > limit) {
      stream.destroy();
      break;
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}

function filenameOf(node: MessageStructureObject): string {
  return node.dispositionParameters?.filename ?? node.parameters?.name ?? `attachment-${node.part ?? "1"}`;
}

export async function readMessage(client: ImapFlow, path: string, uid: number): Promise<MessageContent | null> {
  const lock = await client.getMailboxLock(path, { readOnly: true });
  try {
    const message = await client.fetchOne(
      String(uid),
      { uid: true, bodyStructure: true, envelope: true, headers: ["references"] },
      { uid: true },
    );
    if (!message || !message.bodyStructure) return null;
    const structure = message.bodyStructure;
    const { textKey, htmlKey } = bodyParts(structure);

    const download = async (key: string | undefined) => {
      if (!key) return null;
      const result = await client.download(String(uid), key, { uid: true, maxBytes: BODY_LIMIT });
      return result.content ? (await readStream(result.content, BODY_LIMIT)).toString("utf8") : null;
    };
    const html = await download(htmlKey);
    const text = await download(textKey);

    const attachments: AttachmentInfo[] = [];
    for (const node of walk(structure)) {
      if (node.childNodes || !node.part) continue;
      if (node.part === textKey || node.part === htmlKey) continue;
      const inline = node.disposition !== "attachment" && Boolean(node.id);
      if (!isAttachment(node) && !inline) continue;
      attachments.push({
        part: node.part,
        filename: filenameOf(node).slice(0, 255),
        contentType: node.type,
        size: node.size ?? null,
        inline,
        contentId: node.id ? (normalizeMessageId(node.id) ?? null) : null,
      });
    }

    // Inline images that the HTML actually references, within size limits.
    const inlineImages: Record<string, string> = {};
    if (html) {
      const referenced = new Set(
        [...html.matchAll(/cid:([^"'\s)>]+)/gi)].map((m) => decodeURIComponent(m[1]!).toLowerCase()),
      );
      let total = 0;
      for (const attachment of attachments) {
        if (!attachment.contentId || !referenced.has(attachment.contentId)) continue;
        if (!INLINE_TYPES.has(attachment.contentType)) continue;
        if ((attachment.size ?? 0) > INLINE_IMAGE_LIMIT * 1.4 || total > INLINE_TOTAL_LIMIT) continue;
        const result = await client.download(String(uid), attachment.part, { uid: true, maxBytes: INLINE_IMAGE_LIMIT });
        if (!result.content) continue;
        const data = await readStream(result.content, INLINE_IMAGE_LIMIT);
        total += data.length;
        inlineImages[attachment.contentId] = `data:${attachment.contentType};base64,${data.toString("base64")}`;
      }
    }

    const env = message.envelope ?? {};
    return {
      html,
      text,
      attachments,
      inlineImages,
      references:
        message.headers
          ?.toString("utf8")
          .replace(/^references:\s*/i, "")
          .trim() || null,
      replyTo: addresses(env.replyTo),
    };
  } finally {
    lock.release();
  }
}

/**
 * Streams one attachment without holding it in memory. The IMAP connection
 * stays open while the stream is read and is closed when it ends, fails or is
 * cancelled.
 */
export async function streamAttachment(
  endpoint: ResolvedEndpoint,
  login: MailLogin,
  path: string,
  uid: number,
  part: string,
  maxBytes: number,
): Promise<{
  meta: { filename?: string; contentType?: string; expectedSize?: number };
  stream: ReadableStream<Uint8Array>;
} | null> {
  const client = connectClient(endpoint, login);
  try {
    await client.connect();
  } catch (error) {
    throw new MailConnectionError(classifyMailError(error));
  }
  const close = () => void client.logout().catch(() => client.close());
  let lock: Awaited<ReturnType<ImapFlow["getMailboxLock"]>> | undefined;
  try {
    lock = await client.getMailboxLock(path, { readOnly: true });
    const result = await client.download(String(uid), part, { uid: true, maxBytes, decodeText: false });
    if (!result.content) {
      lock.release();
      close();
      return null;
    }
    const source = result.content;
    const release = () => {
      lock?.release();
      close();
    };
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        source.on("data", (chunk: Buffer) => controller.enqueue(new Uint8Array(chunk)));
        source.on("end", () => {
          controller.close();
          release();
        });
        source.on("error", (error) => {
          controller.error(error);
          release();
        });
      },
      cancel() {
        source.destroy();
        release();
      },
    });
    return { meta: result.meta, stream };
  } catch (error) {
    lock?.release();
    close();
    throw new MailConnectionError(classifyMailError(error));
  }
}

/** Downloads one attachment into memory, up to a size limit. */
export async function downloadAttachment(client: ImapFlow, path: string, uid: number, part: string, maxBytes: number) {
  const lock = await client.getMailboxLock(path, { readOnly: true });
  try {
    const result = await client.download(String(uid), part, { uid: true, maxBytes, decodeText: false });
    if (!result.content) return null;
    return { meta: result.meta, data: await readStream(result.content, maxBytes) };
  } finally {
    lock.release();
  }
}

// ---------------------------------------------------------------- changes

export async function setFlags(
  client: ImapFlow,
  path: string,
  uids: number[],
  changes: { seen?: boolean; flagged?: boolean; answered?: boolean },
) {
  const lock = await client.getMailboxLock(path);
  try {
    const range = uids.join(",");
    const add: string[] = [];
    const remove: string[] = [];
    for (const [key, flag] of [
      ["seen", "\\Seen"],
      ["flagged", "\\Flagged"],
      ["answered", "\\Answered"],
    ] as const) {
      if (changes[key] === true) add.push(flag);
      if (changes[key] === false) remove.push(flag);
    }
    if (add.length) await client.messageFlagsAdd(range, add, { uid: true });
    if (remove.length) await client.messageFlagsRemove(range, remove, { uid: true });
  } finally {
    lock.release();
  }
}

/** Moves messages and returns their new UIDs in the destination, when the server reports them. */
export async function moveMessages(client: ImapFlow, path: string, uids: number[], destination: string) {
  const lock = await client.getMailboxLock(path);
  try {
    const result = await client.messageMove(uids.join(","), destination, { uid: true });
    return result ? Object.fromEntries(result.uidMap ?? new Map<number, number>()) : {};
  } finally {
    lock.release();
  }
}

export async function appendMessage(client: ImapFlow, path: string, raw: Buffer, flags: string[]) {
  const result = await client.append(path, raw, flags, new Date());
  return result ? (result.uid ?? null) : null;
}

/**
 * Stores a sent message in Sent unless the provider already did. Some
 * providers file messages sent over SMTP themselves (Gmail always, others
 * sometimes); checking for the Message-ID avoids both duplicates and gaps
 * without guessing per provider.
 */
export async function ensureSentCopy(client: ImapFlow, path: string, messageId: string, raw: Buffer, waitMs = 1200) {
  const present = async () => {
    const lock = await client.getMailboxLock(path, { readOnly: true });
    try {
      const found = await client.search({ header: { "message-id": `<${messageId}>` } }, { uid: true });
      return Array.isArray(found) && found.length > 0;
    } finally {
      lock.release();
    }
  };
  if (await present()) return "provider";
  await new Promise((resolve) => setTimeout(resolve, waitMs));
  if (await present()) return "provider";
  await appendMessage(client, path, raw, ["\\Seen"]);
  return "appended";
}

/** Removes one message for good. Only used to replace an older version of a draft. */
export async function deleteMessage(client: ImapFlow, path: string, uid: number) {
  const lock = await client.getMailboxLock(path);
  try {
    await client.messageDelete(String(uid), { uid: true });
  } finally {
    lock.release();
  }
}
