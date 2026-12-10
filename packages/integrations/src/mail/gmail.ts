import { randomBytes } from "node:crypto";
import {
  BODY_LIMIT,
  INLINE_IMAGE_LIMIT,
  INLINE_TOTAL_LIMIT,
  INLINE_TYPES,
  bufferStream,
  cut,
  parseAddresses,
  referencedCids,
  toIso,
} from "./api-content";
import {
  MAX_SYNC_PAGES,
  type ApiFolder,
  type ApiFolderRef,
  type ApiFolderState,
  type ApiFolderSync,
  type ApiMailbox,
  type ApiMessage,
  type AttachmentStream,
  type FlagChanges,
} from "./api-mailbox";
import { ApiStatusError, apiErrorCode, httpRequest, mapLimit, withToken, type HttpRequest } from "./http";
import { MailConnectionError, SYNC_LIMITS, type AttachmentInfo, type FolderRole, type MessageContent } from "./imap";
import { snippetFrom } from "./sanitize";
import { decodeTextPart, htmlToText } from "./text";
import { normalizeMessageId, threadKey } from "./threads";

/**
 * Gmail through the official Gmail API (scope gmail.modify).
 *
 * Gmail has labels, not folders. Inbox, Sent, Drafts, Spam and Trash map to
 * the system labels; "All Mail" (every message outside Spam and Trash) is the
 * archive, as in Gmail's own IMAP view; user labels appear as folders.
 * Archiving removes the Inbox label; moving to Trash uses messages.trash.
 *
 * Sync: the newest messages first, then the mailbox history (history.list)
 * from the stored position, which reports new messages, label changes and
 * deletions. An expired position starts the folder over.
 */

export const GMAIL_API = "https://gmail.googleapis.com";
export const GMAIL_ALL_MAIL = "ALL";

const SYSTEM_FOLDERS: Record<string, { role: FolderRole; name: string }> = {
  INBOX: { role: "inbox", name: "Inbox" },
  DRAFT: { role: "drafts", name: "Drafts" },
  SENT: { role: "sent", name: "Sent" },
  SPAM: { role: "junk", name: "Spam" },
  TRASH: { role: "trash", name: "Trash" },
};
/** System labels that cannot be removed from a message. */
const FIXED_LABELS = new Set(["SENT", "DRAFT"]);

interface GmailHeader {
  name: string;
  value: string;
}

interface GmailPart {
  partId?: string;
  mimeType?: string;
  filename?: string;
  headers?: GmailHeader[];
  body?: { attachmentId?: string; size?: number; data?: string };
  parts?: GmailPart[];
}

interface GmailMessage {
  id: string;
  threadId?: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  sizeEstimate?: number;
  payload?: GmailPart;
}

interface GmailHistoryMessage {
  message: { id: string; labelIds?: string[] };
}

interface GmailHistory {
  id: string;
  messagesAdded?: GmailHistoryMessage[];
  messagesDeleted?: GmailHistoryMessage[];
  labelsAdded?: GmailHistoryMessage[];
  labelsRemoved?: GmailHistoryMessage[];
}

const SUMMARY_FIELDS =
  "id,threadId,labelIds,snippet,internalDate,sizeEstimate," +
  "payload(mimeType,filename,headers,parts(mimeType,filename,parts(mimeType,filename,parts(mimeType,filename,parts(mimeType,filename)))))";

/** Whether a message with these labels is listed in the folder (Gmail hides Spam and Trash everywhere else). */
export function inGmailFolder(labels: readonly string[], folder: string): boolean {
  const trash = labels.includes("TRASH");
  const spam = labels.includes("SPAM");
  if (folder === "TRASH") return trash;
  if (folder === "SPAM") return spam && !trash;
  if (trash || spam) return false;
  if (folder === GMAIL_ALL_MAIL) return !labels.includes("DRAFT");
  return labels.includes(folder);
}

const flagsOf = (labels: readonly string[]) => ({
  seen: !labels.includes("UNREAD"),
  flagged: labels.includes("STARRED"),
  draft: labels.includes("DRAFT"),
});

const headerOf = (part: GmailPart | undefined, name: string) =>
  part?.headers?.find((h) => h.name.toLowerCase() === name)?.value ?? null;

function* walk(part: GmailPart | undefined, parent: GmailPart | null = null): Generator<[GmailPart, GmailPart | null]> {
  if (!part) return;
  yield [part, parent];
  for (const child of part.parts ?? []) yield* walk(child, part);
}

/** Attachments as Gmail lists them: named leaf parts, except images embedded in an HTML body. */
export function gmailHasAttachments(payload: GmailPart | undefined): boolean {
  for (const [part, parent] of walk(payload)) {
    if (part.parts?.length || !part.filename) continue;
    const embedded = parent?.mimeType === "multipart/related" && part.mimeType?.startsWith("image/");
    if (!embedded) return true;
  }
  return false;
}

/** Gmail's snippet is HTML-escaped plain text. */
const unescapeSnippet = (snippet: string | undefined) => snippetFrom(htmlToText(snippet ?? ""), 280);

export function toGmailMessage(message: GmailMessage): ApiMessage {
  const payload = message.payload;
  const messageIdHeader = headerOf(payload, "message-id");
  const inReplyTo = headerOf(payload, "in-reply-to");
  const references = headerOf(payload, "references");
  const date = headerOf(payload, "date");
  const labels = message.labelIds ?? [];
  return {
    remoteId: message.id,
    messageId: cut(normalizeMessageId(messageIdHeader), 998),
    threadKey: cut(threadKey({ messageId: messageIdHeader, inReplyTo, references }), 998),
    inReplyTo: cut(normalizeMessageId(inReplyTo), 998),
    subject: cut(headerOf(payload, "subject"), 998),
    from: parseAddresses(headerOf(payload, "from"), 1)[0] ?? null,
    to: parseAddresses(headerOf(payload, "to")),
    cc: parseAddresses(headerOf(payload, "cc")),
    sentAt: toIso(date),
    receivedAt: toIso(message.internalDate) ?? toIso(date) ?? new Date(0).toISOString(),
    snippet: unescapeSnippet(message.snippet),
    ...flagsOf(labels),
    answered: false,
    hasAttachments: gmailHasAttachments(payload),
    size: typeof message.sizeEstimate === "number" ? message.sizeEstimate : null,
  };
}

const contentType = (part: GmailPart) => (part.mimeType ?? "application/octet-stream").toLowerCase();
const charsetOf = (part: GmailPart) => /charset="?([^";\s]+)"?/i.exec(headerOf(part, "content-type") ?? "")?.[1];
const dispositionOf = (part: GmailPart) =>
  /^\s*(attachment|inline)/i.exec(headerOf(part, "content-disposition") ?? "")?.[1]?.toLowerCase() ?? null;
const contentIdOf = (part: GmailPart) => normalizeMessageId(headerOf(part, "content-id"));
/** Gmail calls the root of a single-part message "", which the attachment route cannot address. */
const partKey = (part: GmailPart) => part.partId || "0";

export interface GmailOptions {
  /** Returns a valid access token; `refresh` forces a new one after the API rejected the last. */
  accessToken: (refresh: boolean) => Promise<string>;
  baseUrl?: string;
}

export class GmailMailbox implements ApiMailbox {
  readonly kind = "gmail";
  /** Gmail accepts messages up to 35 MB through the upload endpoints. */
  readonly maxRawBytes = 35 * 1024 * 1024;
  private readonly base: string;

  constructor(private readonly options: GmailOptions) {
    this.base = (options.baseUrl ?? GMAIL_API).replace(/\/$/, "");
  }

  // ------------------------------------------------------------ plumbing

  private call(path: string, init: HttpRequest = {}): Promise<Response> {
    return withToken(this.options.accessToken, (token) =>
      httpRequest(`${this.base}${path}`, {
        ...init,
        headers: { Accept: "application/json", ...init.headers, Authorization: `Bearer ${token}` },
      }),
    );
  }

  private async json<T>(path: string, init: HttpRequest = {}): Promise<T> {
    return (await (await this.call(path, init)).json()) as T;
  }

  /** Runs an operation and turns provider errors into connection errors the app can explain. */
  private async guard<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof ApiStatusError) throw new MailConnectionError(apiErrorCode(error));
      throw error;
    }
  }

  private async getMessage(id: string, query: string): Promise<GmailMessage | null> {
    try {
      return await this.json<GmailMessage>(`/gmail/v1/users/me/messages/${encodeURIComponent(id)}?${query}`);
    } catch (error) {
      if (error instanceof ApiStatusError && (error.status === 404 || error.status === 400)) return null;
      throw error;
    }
  }

  private async summaries(ids: readonly string[], folder: string): Promise<ApiMessage[]> {
    // Gmail allows about 250 quota units per second and user; a message costs 5.
    const fetched = await mapLimit(ids, 5, (id) =>
      this.getMessage(id, `format=full&fields=${encodeURIComponent(SUMMARY_FIELDS)}`),
    );
    return fetched
      .filter((m): m is GmailMessage => m !== null && inGmailFolder(m.labelIds ?? [], folder))
      .map(toGmailMessage);
  }

  private async listIds(folder: string, max: number, q?: string) {
    const params = new URLSearchParams({ maxResults: String(max) });
    if (folder !== GMAIL_ALL_MAIL) params.set("labelIds", folder);
    if (folder === "TRASH" || folder === "SPAM") params.set("includeSpamTrash", "true");
    if (q) params.set("q", q);
    const data = await this.json<{ messages?: { id: string }[]; nextPageToken?: string }>(
      `/gmail/v1/users/me/messages?${params}`,
    );
    return { ids: (data.messages ?? []).map((m) => m.id), more: Boolean(data.nextPageToken) };
  }

  private multipart(metadata: object, raw: Buffer) {
    const boundary = `zx-${randomBytes(16).toString("hex")}`;
    const head =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\nContent-Type: message/rfc822\r\n\r\n`;
    return {
      body: new Uint8Array(Buffer.concat([Buffer.from(head), raw, Buffer.from(`\r\n--${boundary}--\r\n`)])),
      contentType: `multipart/related; boundary=${boundary}`,
    };
  }

  private async threadOf(remoteId: string | null | undefined): Promise<string | undefined> {
    if (!remoteId) return undefined;
    const message = await this.getMessage(remoteId, "format=minimal&fields=threadId");
    return message?.threadId;
  }

  // ------------------------------------------------------------ account and folders

  profile() {
    return this.guard(async () => {
      const data = await this.json<{ emailAddress?: string }>("/gmail/v1/users/me/profile");
      if (!data.emailAddress) throw new MailConnectionError("server_error");
      return { emailAddress: data.emailAddress.toLowerCase(), displayName: null };
    });
  }

  listFolders() {
    return this.guard(async (): Promise<ApiFolder[]> => {
      const data = await this.json<{
        labels?: { id: string; name: string; type?: string; labelListVisibility?: string }[];
      }>("/gmail/v1/users/me/labels");
      const system: ApiFolder[] = [];
      const user: ApiFolder[] = [];
      for (const label of data.labels ?? []) {
        const known = SYSTEM_FOLDERS[label.id];
        if (known) {
          system.push({
            remoteId: label.id,
            path: label.id,
            name: known.name,
            role: known.role,
            selectable: true,
            isAllMail: false,
          });
        } else if (label.type === "user" && label.labelListVisibility !== "labelHide") {
          const name = label.name.split("/").at(-1) || label.name;
          user.push({ remoteId: label.id, path: label.name, name, role: null, selectable: true, isAllMail: false });
        }
      }
      return [
        ...system,
        {
          remoteId: GMAIL_ALL_MAIL,
          path: "[Gmail]/All Mail",
          name: "All Mail",
          role: "archive",
          selectable: true,
          isAllMail: true,
        },
        ...user.sort((a, b) => a.path.localeCompare(b.path)),
      ];
    });
  }

  // ------------------------------------------------------------ sync

  private async initialSync(state: ApiFolderState): Promise<ApiFolderSync> {
    // The position is taken first, so changes made while listing are replayed by the next sync.
    const { historyId } = await this.json<{ historyId?: string }>("/gmail/v1/users/me/profile");
    const { ids, more } = await this.listIds(state.remoteId, SYNC_LIMITS.initial);
    return {
      reset: state.storedCount > 0,
      added: await this.summaries(ids, state.remoteId),
      flagUpdates: [],
      removed: [],
      existing: null,
      syncToken: historyId ?? "0",
      historyComplete: !more,
      more: false,
    };
  }

  syncFolder(state: ApiFolderState, known: (ids: string[]) => Promise<Set<string>>) {
    return this.guard(async (): Promise<ApiFolderSync> => {
      if (!state.syncToken || !/^\d+$/.test(state.syncToken)) return this.initialSync(state);

      // id → latest labels (undefined: not reported), or null once the message was deleted. Records arrive oldest first.
      const latest = new Map<string, string[] | null | undefined>();
      let pageToken: string | undefined;
      let position = state.syncToken;
      let pages = 0;
      let more = false;
      do {
        const params = new URLSearchParams({ startHistoryId: state.syncToken, maxResults: "500" });
        for (const type of ["messageAdded", "messageDeleted", "labelAdded", "labelRemoved"])
          params.append("historyTypes", type);
        if (pageToken) params.set("pageToken", pageToken);
        let page: { history?: GmailHistory[]; historyId?: string; nextPageToken?: string };
        try {
          page = await this.json(`/gmail/v1/users/me/history?${params}`);
        } catch (error) {
          // The stored position is too old (Gmail keeps about a week of history): start over.
          if (error instanceof ApiStatusError && error.status === 404)
            return this.initialSync({ ...state, storedCount: 1 });
          throw error;
        }
        for (const record of page.history ?? []) {
          const changes = [record.messagesAdded, record.labelsAdded, record.labelsRemoved];
          for (const list of changes)
            for (const { message } of list ?? []) latest.set(message.id, message.labelIds ?? latest.get(message.id));
          for (const { message } of record.messagesDeleted ?? []) latest.set(message.id, null);
          position = record.id;
        }
        pageToken = page.nextPageToken;
        if (!pageToken && page.historyId) position = page.historyId;
        if (pageToken && ++pages >= MAX_SYNC_PAGES) more = true;
      } while (pageToken && !more);

      const unreported = [...latest].filter(([, labels]) => labels === undefined).map(([id]) => id);
      const looked = await mapLimit(unreported, 5, (id) => this.getMessage(id, "format=minimal&fields=id,labelIds"));
      unreported.forEach((id, index) => latest.set(id, looked[index] ? (looked[index].labelIds ?? []) : null));

      const removed: string[] = [];
      const present: [string, string[]][] = [];
      for (const [id, labels] of latest) {
        if (labels === undefined) continue;
        if (labels === null || !inGmailFolder(labels, state.remoteId)) removed.push(id);
        else present.push([id, labels]);
      }
      const stored = present.length ? await known(present.map(([id]) => id)) : new Set<string>();
      const missing = present.filter(([id]) => !stored.has(id)).map(([id]) => id);
      // A large burst (a bulk move elsewhere) is cheaper to pick up by starting the folder over.
      if (missing.length > SYNC_LIMITS.newPerCall) return this.initialSync({ ...state, storedCount: 1 });

      return {
        reset: false,
        added: await this.summaries(missing, state.remoteId),
        flagUpdates: present
          .filter(([id]) => stored.has(id))
          .map(([remoteId, labels]) => ({ remoteId, ...flagsOf(labels) })),
        removed,
        existing: null,
        syncToken: position,
        historyComplete: null,
        more,
      };
    });
  }

  fetchOlder(state: ApiFolderState) {
    return this.guard(async () => {
      if (!state.oldestReceivedAt) return { added: [], historyComplete: true };
      // before: takes seconds; one second later re-lists messages of that same second, which are skipped as stored.
      const before = Math.floor(Date.parse(state.oldestReceivedAt) / 1000) + 1;
      const { ids, more } = await this.listIds(state.remoteId, SYNC_LIMITS.older, `before:${before}`);
      return { added: await this.summaries(ids, state.remoteId), historyComplete: !more };
    });
  }

  // ------------------------------------------------------------ reading

  private async partData(remoteId: string, part: GmailPart, limit: number): Promise<Buffer | null> {
    if (part.body?.data) return Buffer.from(part.body.data, "base64url");
    if (!part.body?.attachmentId || (part.body.size ?? 0) > limit) return null;
    const data = await this.json<{ data?: string }>(
      `/gmail/v1/users/me/messages/${encodeURIComponent(remoteId)}/attachments/${encodeURIComponent(part.body.attachmentId)}`,
    );
    return data.data ? Buffer.from(data.data, "base64url") : null;
  }

  read(remoteId: string) {
    return this.guard(async (): Promise<MessageContent | null> => {
      const message = await this.getMessage(remoteId, "format=full");
      if (!message?.payload) return null;
      let textPart: GmailPart | undefined;
      let htmlPart: GmailPart | undefined;
      for (const [part] of walk(message.payload)) {
        if (part.parts?.length || dispositionOf(part) === "attachment" || part.filename) continue;
        if (contentType(part) === "message/rfc822") break;
        if (contentType(part) === "text/plain") textPart ??= part;
        if (contentType(part) === "text/html") htmlPart ??= part;
      }
      const decode = async (part: GmailPart | undefined) => {
        if (!part) return null;
        const data = await this.partData(remoteId, part, BODY_LIMIT);
        return data ? decodeTextPart(data.subarray(0, BODY_LIMIT), "binary", charsetOf(part)) : null;
      };
      const html = await decode(htmlPart);
      const text = await decode(textPart);

      const attachments: (AttachmentInfo & { source: GmailPart })[] = [];
      for (const [part] of walk(message.payload)) {
        if (part.parts?.length || part === textPart || part === htmlPart) continue;
        const type = contentType(part);
        if (type.startsWith("multipart/")) continue;
        const disposition = dispositionOf(part);
        const contentId = contentIdOf(part);
        const inline = disposition !== "attachment" && Boolean(contentId);
        const attachment =
          disposition === "attachment" || Boolean(part.filename) || (!type.startsWith("text/") && !inline);
        if (!attachment && !inline) continue;
        attachments.push({
          part: partKey(part),
          filename: (part.filename || `attachment-${partKey(part)}`).slice(0, 255),
          contentType: type,
          size: part.body?.size ?? null,
          inline,
          contentId,
          source: part,
        });
      }

      const inlineImages: Record<string, string> = {};
      const referenced = referencedCids(html);
      let total = 0;
      for (const attachment of attachments) {
        if (!attachment.contentId || !referenced.has(attachment.contentId)) continue;
        if (!INLINE_TYPES.has(attachment.contentType) || total > INLINE_TOTAL_LIMIT) continue;
        const data = await this.partData(remoteId, attachment.source, INLINE_IMAGE_LIMIT);
        if (!data || data.length > INLINE_IMAGE_LIMIT) continue;
        total += data.length;
        inlineImages[attachment.contentId] = `data:${attachment.contentType};base64,${data.toString("base64")}`;
      }

      return {
        html,
        text,
        attachments: attachments.map(({ source: _source, ...info }) => info),
        inlineImages,
        references: headerOf(message.payload, "references"),
        replyTo: parseAddresses(headerOf(message.payload, "reply-to")),
      };
    });
  }

  attachment(remoteId: string, part: string, maxBytes: number) {
    return this.guard(async (): Promise<AttachmentStream | null> => {
      const message = await this.getMessage(remoteId, "format=full");
      let found: GmailPart | undefined;
      for (const [node] of walk(message?.payload)) if (!node.parts?.length && partKey(node) === part) found = node;
      if (!found) return null;
      if ((found.body?.size ?? 0) > maxBytes) throw new MailConnectionError("server_error");
      const data = await this.partData(remoteId, found, maxBytes);
      if (!data) return null;
      return {
        meta: { filename: found.filename || undefined, contentType: contentType(found), expectedSize: data.length },
        stream: bufferStream(new Uint8Array(data)),
      };
    });
  }

  // ------------------------------------------------------------ changes

  setFlags(remoteIds: string[], changes: FlagChanges) {
    return this.guard(async () => {
      const add: string[] = [];
      const remove: string[] = [];
      if (changes.seen !== undefined) (changes.seen ? remove : add).push("UNREAD");
      if (changes.flagged !== undefined) (changes.flagged ? add : remove).push("STARRED");
      if (!remoteIds.length || (!add.length && !remove.length)) return;
      for (let i = 0; i < remoteIds.length; i += 1000) {
        await this.call("/gmail/v1/users/me/messages/batchModify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids: remoteIds.slice(i, i + 1000), addLabelIds: add, removeLabelIds: remove }),
        });
      }
    });
  }

  move(remoteIds: string[], from: ApiFolderRef, to: ApiFolderRef) {
    return this.guard(async () => {
      const identity = Object.fromEntries(remoteIds.map((id) => [id, id]));
      if (!remoteIds.length || from.remoteId === to.remoteId) return identity;
      const each = (action: "trash" | "untrash") =>
        mapLimit(remoteIds, 5, (id) =>
          this.call(`/gmail/v1/users/me/messages/${encodeURIComponent(id)}/${action}`, { method: "POST" }),
        );
      if (to.remoteId === "TRASH") {
        await each("trash");
        return identity;
      }
      if (from.remoteId === "TRASH") await each("untrash");
      const add = to.remoteId === GMAIL_ALL_MAIL ? [] : [to.remoteId];
      const remove =
        from.remoteId === GMAIL_ALL_MAIL || from.remoteId === "TRASH" || FIXED_LABELS.has(from.remoteId)
          ? []
          : [from.remoteId];
      // Spam is its own place: a message marked as junk leaves the Inbox.
      if (to.remoteId === "SPAM" && !remove.includes("INBOX")) remove.push("INBOX");
      if (add.length || remove.length) {
        await this.call("/gmail/v1/users/me/messages/batchModify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids: remoteIds, addLabelIds: add, removeLabelIds: remove }),
        });
      }
      return identity;
    });
  }

  send(raw: Buffer, options: { replyToRemoteId?: string | null }) {
    return this.guard(async () => {
      const threadId = await this.threadOf(options.replyToRemoteId);
      const { body, contentType: type } = this.multipart(threadId ? { threadId } : {}, raw);
      await this.call("/upload/gmail/v1/users/me/messages/send?uploadType=multipart", {
        method: "POST",
        headers: { "Content-Type": type },
        body,
        timeoutMs: 55_000,
      });
    });
  }

  saveDraft(raw: Buffer, options: { replyToRemoteId?: string | null }) {
    return this.guard(async () => {
      const threadId = await this.threadOf(options.replyToRemoteId);
      const { body, contentType: type } = this.multipart({ message: threadId ? { threadId } : {} }, raw);
      const draft = await this.json<{ message?: { id?: string } }>(
        "/upload/gmail/v1/users/me/drafts?uploadType=multipart",
        { method: "POST", headers: { "Content-Type": type }, body, timeoutMs: 55_000 },
      );
      return draft.message?.id ?? null;
    });
  }

  deleteDraft(remoteId: string) {
    return this.guard(async () => {
      // Drafts are deleted by draft id; the stored id is the draft's message id.
      let pageToken: string | undefined;
      for (let page = 0; page < MAX_SYNC_PAGES; page++) {
        const params = new URLSearchParams({ maxResults: "500" });
        if (pageToken) params.set("pageToken", pageToken);
        const data = await this.json<{ drafts?: { id: string; message?: { id?: string } }[]; nextPageToken?: string }>(
          `/gmail/v1/users/me/drafts?${params}`,
        );
        const draft = data.drafts?.find((d) => d.message?.id === remoteId);
        if (draft) {
          await this.call(`/gmail/v1/users/me/drafts/${encodeURIComponent(draft.id)}`, { method: "DELETE" });
          return;
        }
        pageToken = data.nextPageToken;
        if (!pageToken) return;
      }
    });
  }
}
