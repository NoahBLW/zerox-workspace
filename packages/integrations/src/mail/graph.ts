import {
  INLINE_IMAGE_LIMIT,
  INLINE_TOTAL_LIMIT,
  INLINE_TYPES,
  cut,
  toAddress,
  toIso,
  referencedCids,
} from "./api-content";
import {
  type ApiFolder,
  type ApiFolderRef,
  type ApiFolderState,
  type ApiFolderSync,
  type ApiMailbox,
  type ApiMessage,
  type AttachmentStream,
  type FlagChanges,
} from "./api-mailbox";
import { ApiStatusError, apiErrorCode, httpRequest, limitStream, mapLimit, withToken, type HttpRequest } from "./http";
import {
  MailConnectionError,
  SYNC_LIMITS,
  type Address,
  type AttachmentInfo,
  type FolderRole,
  type MessageContent,
} from "./imap";
import { snippetFrom } from "./sanitize";
import { htmlToText } from "./text";
import { normalizeMessageId } from "./threads";

/**
 * Outlook.com, Hotmail and Microsoft 365 mailboxes through Microsoft Graph
 * (delegated Mail.ReadWrite and Mail.Send).
 *
 * Ids are requested as immutable ids, so a message keeps its id when it is
 * moved. Messages are grouped by Outlook's conversation id. Sending and drafts
 * use the MIME format, built by the same code as for SMTP.
 *
 * Sync per folder: the newest messages first, then every call asks for
 * messages changed since the last call (lastModifiedDateTime), which covers
 * new mail, messages moved in, and read or flag changes; removals are found by
 * comparing the ids in the stored date range.
 */

export const GRAPH_API = "https://graph.microsoft.com/v1.0";

const WELL_KNOWN: [string, FolderRole][] = [
  ["inbox", "inbox"],
  ["drafts", "drafts"],
  ["sentitems", "sent"],
  ["junkemail", "junk"],
  ["deleteditems", "trash"],
  ["archive", "archive"],
];

const SELECT =
  "id,conversationId,internetMessageId,subject,from,toRecipients,ccRecipients,receivedDateTime,sentDateTime," +
  "bodyPreview,isRead,isDraft,flag,hasAttachments,lastModifiedDateTime";

/** Graph limits a request to 4 MB; a MIME message is sent base64-encoded, which adds a third. */
const MAX_REQUEST_BYTES = 4 * 1000 * 1000;

interface GraphRecipient {
  emailAddress?: { name?: string | null; address?: string | null } | null;
}

interface GraphMessage {
  id: string;
  conversationId?: string | null;
  internetMessageId?: string | null;
  subject?: string | null;
  from?: GraphRecipient | null;
  toRecipients?: GraphRecipient[] | null;
  ccRecipients?: GraphRecipient[] | null;
  replyTo?: GraphRecipient[] | null;
  receivedDateTime?: string | null;
  sentDateTime?: string | null;
  bodyPreview?: string | null;
  isRead?: boolean | null;
  isDraft?: boolean | null;
  flag?: { flagStatus?: string | null } | null;
  hasAttachments?: boolean | null;
  lastModifiedDateTime?: string | null;
  body?: { contentType?: string | null; content?: string | null } | null;
  internetMessageHeaders?: { name: string; value: string }[] | null;
}

interface GraphAttachment {
  "@odata.type"?: string;
  id: string;
  name?: string | null;
  contentType?: string | null;
  size?: number | null;
  isInline?: boolean | null;
  contentId?: string | null;
  contentBytes?: string | null;
}

interface Page<T> {
  value?: T[];
  "@odata.nextLink"?: string;
}

const recipients = (list: GraphRecipient[] | null | undefined, max = 50): Address[] =>
  (list ?? [])
    .map((r) => toAddress(r.emailAddress))
    .filter((a): a is Address => a !== null)
    .slice(0, max);

const flagsOf = (m: GraphMessage) => ({
  seen: m.isRead ?? false,
  flagged: m.flag?.flagStatus === "flagged",
  draft: m.isDraft ?? false,
});

export function toGraphMessage(m: GraphMessage): ApiMessage {
  const messageId = cut(normalizeMessageId(m.internetMessageId), 998);
  return {
    remoteId: m.id,
    messageId,
    // Outlook's own conversation grouping; not a Message-ID, so never used in References headers.
    threadKey: m.conversationId ? cut(`conversation:${m.conversationId}`, 998) : messageId,
    inReplyTo: null,
    subject: cut(m.subject, 998),
    from: toAddress(m.from?.emailAddress),
    to: recipients(m.toRecipients),
    cc: recipients(m.ccRecipients),
    sentAt: toIso(m.sentDateTime),
    receivedAt: toIso(m.receivedDateTime) ?? toIso(m.sentDateTime) ?? new Date(0).toISOString(),
    snippet: snippetFrom(m.bodyPreview, 280),
    ...flagsOf(m),
    answered: false,
    hasAttachments: m.hasAttachments ?? false,
    size: null,
  };
}

/** OData query strings with spaces as %20 (Graph does not read "+" as a space everywhere). */
const query = (params: Record<string, string>) =>
  Object.entries(params)
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join("&");

/** Graph dates in filters: no milliseconds, always UTC. */
const filterDate = (iso: string) => new Date(iso).toISOString().replace(/\.\d{3}Z$/, "Z");

export interface GraphOptions {
  accessToken: (refresh: boolean) => Promise<string>;
  baseUrl?: string;
}

export class GraphMailbox implements ApiMailbox {
  readonly kind = "graph";
  readonly maxRawBytes = Math.floor((MAX_REQUEST_BYTES * 3) / 4) - 4096;
  private readonly base: string;

  constructor(private readonly options: GraphOptions) {
    this.base = (options.baseUrl ?? GRAPH_API).replace(/\/$/, "");
  }

  // ------------------------------------------------------------ plumbing

  private url(pathOrLink: string): string {
    if (!/^https?:/i.test(pathOrLink)) return `${this.base}${pathOrLink}`;
    // Paging links come from Graph; never follow one to another host.
    if (!pathOrLink.startsWith(`${this.base}/`)) throw new MailConnectionError("server_error");
    return pathOrLink;
  }

  private call(pathOrLink: string, init: HttpRequest = {}, prefer: string[] = []): Promise<Response> {
    const url = this.url(pathOrLink);
    return withToken(this.options.accessToken, (token) =>
      httpRequest(url, {
        ...init,
        headers: {
          Accept: "application/json",
          Prefer: ['IdType="ImmutableId"', ...prefer].join(", "),
          ...init.headers,
          Authorization: `Bearer ${token}`,
        },
      }),
    );
  }

  private async json<T>(pathOrLink: string, init: HttpRequest = {}, prefer: string[] = []): Promise<T> {
    return (await (await this.call(pathOrLink, init, prefer)).json()) as T;
  }

  private async guard<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof ApiStatusError) throw new MailConnectionError(apiErrorCode(error));
      throw error;
    }
  }

  private async orNull<T>(run: () => Promise<T>): Promise<T | null> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof ApiStatusError && error.status === 404) return null;
      throw error;
    }
  }

  private messages(folderId: string, params: Record<string, string>) {
    return `/me/mailFolders/${encodeURIComponent(folderId)}/messages?${query(params)}`;
  }

  private message(id: string, suffix = "") {
    return `/me/messages/${encodeURIComponent(id)}${suffix}`;
  }

  // ------------------------------------------------------------ account and folders

  profile() {
    return this.guard(async () => {
      const me = await this.json<{
        displayName?: string | null;
        mail?: string | null;
        userPrincipalName?: string | null;
      }>("/me?$select=displayName,mail,userPrincipalName");
      const email = me.mail || me.userPrincipalName;
      if (!email?.includes("@")) throw new MailConnectionError("server_error");
      return { emailAddress: email.toLowerCase(), displayName: cut(me.displayName, 80) };
    });
  }

  listFolders() {
    return this.guard(async () => {
      const roles = new Map<string, FolderRole>();
      await mapLimit(WELL_KNOWN, 3, async ([name, role]) => {
        const folder = await this.orNull(() => this.json<{ id: string }>(`/me/mailFolders/${name}?$select=id`));
        if (folder && !roles.has(folder.id)) roles.set(folder.id, role);
      });

      const folders: ApiFolder[] = [];
      const select = "id,displayName,childFolderCount";
      const visit = async (start: string, parent: string | null, depth: number) => {
        let link: string | undefined = start;
        while (link && folders.length < 300) {
          const page: Page<{ id: string; displayName?: string | null; childFolderCount?: number | null }> =
            await this.json(link);
          for (const folder of page.value ?? []) {
            const name = (folder.displayName || "Folder").slice(0, 256);
            const path = (parent ? `${parent}/${name}` : name).slice(0, 512);
            folders.push({
              remoteId: folder.id,
              path,
              name,
              role: roles.get(folder.id) ?? null,
              selectable: true,
              isAllMail: false,
            });
            if ((folder.childFolderCount ?? 0) > 0 && depth < 3) {
              await visit(
                `/me/mailFolders/${encodeURIComponent(folder.id)}/childFolders?${query({ $top: "100", $select: select })}`,
                path,
                depth + 1,
              );
            }
          }
          link = page["@odata.nextLink"];
        }
      };
      await visit(`/me/mailFolders?${query({ $top: "100", $select: select })}`, null, 0);
      return folders;
    });
  }

  // ------------------------------------------------------------ sync

  /** Every message id in the folder received since `since`; null when there are too many to compare. */
  private async idsSince(folderId: string, since: string): Promise<string[] | null> {
    const ids: string[] = [];
    let link: string | undefined = this.messages(folderId, {
      $filter: `receivedDateTime ge ${filterDate(since)}`,
      $select: "id",
      $top: "1000",
    });
    while (link) {
      const page: Page<{ id: string }> = await this.json(link);
      ids.push(...(page.value ?? []).map((m) => m.id));
      if (ids.length > 5000) return null;
      link = page["@odata.nextLink"];
    }
    return ids;
  }

  syncFolder(state: ApiFolderState, known: (ids: string[]) => Promise<Set<string>>) {
    return this.guard(async (): Promise<ApiFolderSync> => {
      // A margin for clock differences: changes in the overlap are seen twice, which is harmless.
      const startedAt = new Date(Date.now() - 2 * 60_000).toISOString();
      const position = state.syncToken && !Number.isNaN(Date.parse(state.syncToken)) ? state.syncToken : null;

      if (!position) {
        const page = await this.json<Page<GraphMessage>>(
          this.messages(state.remoteId, {
            $orderby: "receivedDateTime desc",
            $top: String(SYNC_LIMITS.initial),
            $select: SELECT,
          }),
        );
        const value = page.value ?? [];
        return {
          reset: state.storedCount > 0,
          added: value.map(toGraphMessage),
          flagUpdates: [],
          removed: [],
          existing: null,
          syncToken: startedAt,
          historyComplete: !page["@odata.nextLink"] && value.length < SYNC_LIMITS.initial,
          more: false,
        };
      }

      const changed: GraphMessage[] = [];
      let link: string | undefined = this.messages(state.remoteId, {
        $filter: `lastModifiedDateTime ge ${filterDate(position)}`,
        $orderby: "lastModifiedDateTime asc",
        $select: SELECT,
        $top: "100",
      });
      while (link && changed.length < SYNC_LIMITS.newPerCall) {
        const page: Page<GraphMessage> = await this.json(link);
        changed.push(...(page.value ?? []));
        link = page["@odata.nextLink"];
      }
      const more = Boolean(link);
      const stored = changed.length ? await known(changed.map((m) => m.id)) : new Set<string>();
      const ids = state.oldestReceivedAt ? await this.idsSince(state.remoteId, state.oldestReceivedAt) : null;
      return {
        reset: false,
        added: changed.filter((m) => !stored.has(m.id)).map(toGraphMessage),
        flagUpdates: changed.filter((m) => stored.has(m.id)).map((m) => ({ remoteId: m.id, ...flagsOf(m) })),
        removed: [],
        existing: ids && state.oldestReceivedAt ? { since: state.oldestReceivedAt, ids } : null,
        syncToken: more ? (changed.at(-1)?.lastModifiedDateTime ?? position) : startedAt,
        historyComplete: null,
        more,
      };
    });
  }

  fetchOlder(state: ApiFolderState) {
    return this.guard(async () => {
      if (!state.oldestReceivedAt) return { added: [], historyComplete: true };
      const page = await this.json<Page<GraphMessage>>(
        this.messages(state.remoteId, {
          $filter: `receivedDateTime lt ${filterDate(state.oldestReceivedAt)}`,
          $orderby: "receivedDateTime desc",
          $top: String(SYNC_LIMITS.older),
          $select: SELECT,
        }),
      );
      const value = page.value ?? [];
      return {
        added: value.map(toGraphMessage),
        historyComplete: !page["@odata.nextLink"] && value.length < SYNC_LIMITS.older,
      };
    });
  }

  // ------------------------------------------------------------ reading

  private async attachmentList(remoteId: string): Promise<GraphAttachment[] | null> {
    const page = await this.orNull(() =>
      this.json<Page<GraphAttachment>>(
        this.message(remoteId, `/attachments?${query({ $select: "id,name,contentType,size,isInline" })}`),
      ),
    );
    // Links to files in the cloud have no content to download.
    return page ? (page.value ?? []).filter((a) => a["@odata.type"] !== "#microsoft.graph.referenceAttachment") : null;
  }

  read(remoteId: string) {
    return this.guard(async (): Promise<MessageContent | null> => {
      const message = await this.orNull(() =>
        this.json<GraphMessage>(
          this.message(remoteId, `?${query({ $select: "body,replyTo,internetMessageHeaders,hasAttachments" })}`),
          {},
          ['outlook.body-content-type="html"'],
        ),
      );
      if (!message) return null;
      const isHtml = message.body?.contentType?.toLowerCase() === "html";
      const content = message.body?.content ?? "";
      const html = isHtml ? content : null;
      const text = isHtml ? htmlToText(content) : content;

      const list =
        message.hasAttachments || /cid:/i.test(html ?? "") ? ((await this.attachmentList(remoteId)) ?? []) : [];
      const inlineImages: Record<string, string> = {};
      const contentIds = new Map<string, string>();
      const referenced = referencedCids(html);
      let total = 0;
      for (const item of list) {
        const type = (item.contentType ?? "").toLowerCase();
        if (!item.isInline || !referenced.size || !INLINE_TYPES.has(type)) continue;
        if ((item.size ?? 0) > INLINE_IMAGE_LIMIT * 1.4 || total > INLINE_TOTAL_LIMIT) continue;
        const full = await this.orNull(() =>
          this.json<GraphAttachment>(this.message(remoteId, `/attachments/${encodeURIComponent(item.id)}`)),
        );
        const cid = normalizeMessageId(full?.contentId);
        if (!full?.contentBytes || !cid || !referenced.has(cid)) continue;
        const bytes = Buffer.from(full.contentBytes, "base64");
        if (bytes.length > INLINE_IMAGE_LIMIT) continue;
        total += bytes.length;
        contentIds.set(item.id, cid);
        inlineImages[cid] = `data:${type};base64,${bytes.toString("base64")}`;
      }

      const attachments: AttachmentInfo[] = list.map((item, index) => ({
        part: String(index + 1),
        filename: (item.name || `attachment-${index + 1}`).slice(0, 255),
        contentType: (item.contentType || "application/octet-stream").toLowerCase(),
        size: item.size ?? null,
        inline: Boolean(item.isInline),
        contentId: contentIds.get(item.id) ?? null,
      }));
      const header = (name: string) =>
        message.internetMessageHeaders?.find((h) => h.name.toLowerCase() === name)?.value ?? null;
      return {
        html,
        text,
        attachments,
        inlineImages,
        references: header("references"),
        replyTo: recipients(message.replyTo),
      };
    });
  }

  attachment(remoteId: string, part: string, maxBytes: number) {
    return this.guard(async (): Promise<AttachmentStream | null> => {
      const item = (await this.attachmentList(remoteId))?.[Number(part) - 1];
      if (!item) return null;
      if ((item.size ?? 0) > maxBytes * 1.1) throw new MailConnectionError("server_error");
      const response = await this.orNull(() =>
        this.call(this.message(remoteId, `/attachments/${encodeURIComponent(item.id)}/$value`), {
          headers: { Accept: "*/*" },
          timeoutMs: 55_000,
        }),
      );
      if (!response?.body) return null;
      return {
        meta: {
          filename: item.name ?? undefined,
          contentType: item.contentType ?? undefined,
          expectedSize: item.size ?? undefined,
        },
        stream: limitStream(response.body, maxBytes),
      };
    });
  }

  // ------------------------------------------------------------ changes

  setFlags(remoteIds: string[], changes: FlagChanges) {
    return this.guard(async () => {
      const patch: Record<string, unknown> = {};
      if (changes.seen !== undefined) patch.isRead = changes.seen;
      if (changes.flagged !== undefined) patch.flag = { flagStatus: changes.flagged ? "flagged" : "notFlagged" };
      if (!Object.keys(patch).length) return;
      // Outlook allows four concurrent requests per mailbox.
      await mapLimit(remoteIds, 4, (id) =>
        this.call(this.message(id), {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        }),
      );
    });
  }

  move(remoteIds: string[], _from: ApiFolderRef, to: ApiFolderRef) {
    return this.guard(async () => {
      const map: Record<string, string> = {};
      await mapLimit(remoteIds, 4, async (id) => {
        const moved = await this.json<{ id?: string }>(this.message(id, "/move"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ destinationId: to.remoteId }),
        });
        if (moved.id) map[id] = moved.id;
      });
      return map;
    });
  }

  private mime(raw: Buffer): HttpRequest {
    const body = raw.toString("base64");
    if (body.length > MAX_REQUEST_BYTES) throw new MailConnectionError("server_error");
    return { method: "POST", headers: { "Content-Type": "text/plain" }, body, timeoutMs: 55_000 };
  }

  send(raw: Buffer, _options: { replyToRemoteId?: string | null }) {
    return this.guard(async () => {
      await this.call("/me/sendMail", this.mime(raw));
    });
  }

  saveDraft(raw: Buffer, _options: { replyToRemoteId?: string | null }) {
    return this.guard(async () => {
      const draft = await this.json<{ id?: string }>("/me/messages", this.mime(raw));
      return draft.id ?? null;
    });
  }

  deleteDraft(remoteId: string) {
    return this.guard(async () => {
      // Replaced or discarded drafts are removed for good instead of piling up in Deleted Items.
      await this.orNull(() => this.call(this.message(remoteId, "/permanentDelete"), { method: "POST" }));
    });
  }
}
