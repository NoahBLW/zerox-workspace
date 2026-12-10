/**
 * A local stand-in for Google's and Microsoft's OAuth endpoints, the Gmail API
 * and Microsoft Graph mail — for tests only. Every mailbox is synthetic
 * (example.test addresses, invented names) and lives in memory.
 *
 * It implements the subset of each API the app uses, with the behaviour that
 * matters for correctness: PKCE and client secrets are checked, access tokens
 * expire on request, Gmail reports changes through history ids, Graph keeps
 * immutable ids only when asked for them and rejects filter/sort combinations
 * it would reject in production (InefficientFilter).
 *
 * Self-contained (Node built-ins only) so it also runs as a process:
 *   node packages/integrations/src/mail/testing/fake-mail-api.ts   (port FAKE_MAIL_API_PORT, default 3091)
 */
import { createHash, randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { fileURLToPath } from "node:url";

type Provider = "google" | "microsoft";

export const FAKE_CLIENTS: Record<Provider, { clientId: string; clientSecret: string }> = {
  google: { clientId: "fake-google-client", clientSecret: "fake-google-secret" },
  microsoft: { clientId: "fake-microsoft-client", clientSecret: "fake-microsoft-secret" },
};

const SCOPES: Record<Provider, string> = {
  google: "https://www.googleapis.com/auth/gmail.modify",
  microsoft:
    "https://graph.microsoft.com/Mail.ReadWrite https://graph.microsoft.com/Mail.Send https://graph.microsoft.com/User.Read",
};

interface FakeAttachment {
  filename: string;
  mimeType: string;
  data: Buffer;
  contentId?: string;
}

interface FakeMessage {
  id: string;
  /** Gmail: labels. Graph: the single folder id is kept in `folderId`. */
  labels: Set<string>;
  folderId: string;
  threadId: string;
  conversationId: string;
  messageId: string;
  inReplyTo: string | null;
  subject: string;
  from: { name: string; address: string };
  to: { name: string; address: string }[];
  cc: { name: string; address: string }[];
  date: number;
  modified: number;
  text: string;
  html: string | null;
  attachments: FakeAttachment[];
  read: boolean;
  flagged: boolean;
  draft: boolean;
  /** Raw MIME for messages the app sent or saved. */
  raw: string | null;
}

interface HistoryRecord {
  id: number;
  kind: "messagesAdded" | "messagesDeleted" | "labelsAdded" | "labelsRemoved";
  messageId: string;
  labels: string[];
}

export interface FakeUser {
  provider: Provider;
  email: string;
  displayName: string;
  messages: Map<string, FakeMessage>;
  /** Gmail */
  historyId: number;
  historyFloor: number;
  history: HistoryRecord[];
  drafts: Map<string, string>;
  /** Graph */
  folders: { id: string; displayName: string; parentId: string | null; wellKnown: string | null }[];
  /** Raw MIME of every message sent through the API. */
  sent: string[];
}

interface Grant {
  provider: Provider;
  email: string;
  challenge: string;
  redirectUri: string;
}

const id = (prefix: string) => `${prefix}${randomBytes(8).toString("hex")}`;
const minutesAgo = (n: number) => Date.now() - n * 60_000;

const PEOPLE = {
  mara: { name: "Mara Lindqvist", address: "mara@example.test" },
  jonas: { name: "Jonas Weber", address: "jonas.weber@example.test" },
  notes: { name: "Field Notes", address: "digest@field-notes.example.test" },
  priya: { name: "Priya Raman", address: "priya@studio.example.test" },
};

/** A transparent 1×1 PNG, for inline images. */
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

function seedMessages(user: FakeUser, place: { inbox: string; archive: string; projects: string }) {
  const me = { name: user.displayName, address: user.email };
  const thread = id("t");
  const add = (m: Partial<FakeMessage> & Pick<FakeMessage, "subject" | "from" | "text" | "date">, where: string[]) => {
    const message: FakeMessage = {
      id: id("m"),
      labels: new Set(where),
      folderId: where[0]!,
      threadId: id("t"),
      conversationId: id("c"),
      messageId: `${id("msg")}@example.test`,
      inReplyTo: null,
      to: [me],
      cc: [],
      modified: m.date,
      html: null,
      attachments: [],
      read: false,
      flagged: false,
      draft: false,
      raw: null,
      ...m,
    };
    user.messages.set(message.id, message);
    return message;
  };
  const first = add(
    {
      subject: "Studio schedule for Thursday",
      from: PEOPLE.mara,
      date: minutesAgo(30),
      text: "Hi! The studio is booked from 10 to 4 on Thursday. The floor plan is attached.",
      html: '<p>Hi! The studio is booked from <b>10 to 4</b> on Thursday.</p><p><img src="cid:plan@example.test" alt="Plan"></p><p>The floor plan is attached.</p>',
      attachments: [
        { filename: "floor-plan.png", mimeType: "image/png", data: PIXEL, contentId: "plan@example.test" },
        { filename: "schedule.txt", mimeType: "text/plain", data: Buffer.from("Thursday 10:00-16:00 Studio B\n") },
      ],
      threadId: thread,
      conversationId: thread,
    },
    [place.inbox],
  );
  add(
    {
      subject: "Re: Studio schedule for Thursday",
      from: PEOPLE.jonas,
      date: minutesAgo(20),
      text: "Thursday works for me. I will bring the prints.",
      threadId: thread,
      conversationId: thread,
      inReplyTo: first.messageId,
    },
    [place.inbox],
  );
  add(
    {
      subject: "Weekly digest: field recordings",
      from: PEOPLE.notes,
      date: minutesAgo(180),
      text: "Five new field recordings this week, from coastal wetlands to city rooftops.",
      read: true,
    },
    [place.inbox],
  );
  add(
    {
      subject: "Invoice draft for the poster series",
      from: PEOPLE.priya,
      date: minutesAgo(60 * 26),
      text: "Here is the invoice draft for the poster series. Due in 14 days.",
      read: true,
      flagged: true,
    },
    [place.archive],
  );
  add(
    {
      subject: "Moodboard notes",
      from: PEOPLE.mara,
      date: minutesAgo(60 * 50),
      text: "A few notes on the moodboard.",
      read: true,
    },
    [place.projects],
  );
}

function createUser(provider: Provider, email: string): FakeUser {
  const user: FakeUser = {
    provider,
    email,
    displayName: "Avery Example",
    messages: new Map(),
    historyId: 1000,
    historyFloor: 1000,
    history: [],
    drafts: new Map(),
    folders: [],
    sent: [],
  };
  if (provider === "google") {
    seedMessages(user, { inbox: "INBOX", archive: "Label_archive_only", projects: "Label_projects" });
    // Archived mail in Gmail is mail without the Inbox label.
    for (const message of user.messages.values()) message.labels.delete("Label_archive_only");
    for (const message of user.messages.values()) {
      if (!message.read) message.labels.add("UNREAD");
      if (message.flagged) message.labels.add("STARRED");
    }
  } else {
    const folder = (displayName: string, wellKnown: string | null, parentId: string | null = null) => {
      const entry = { id: id("f"), displayName, parentId, wellKnown };
      user.folders.push(entry);
      return entry.id;
    };
    const inbox = folder("Inbox", "inbox");
    folder("Drafts", "drafts");
    folder("Sent Items", "sentitems");
    folder("Junk Email", "junkemail");
    folder("Deleted Items", "deleteditems");
    const archive = folder("Archive", "archive");
    const projects = folder("Projects", null);
    folder("2026", null, projects);
    seedMessages(user, { inbox, archive, projects });
  }
  return user;
}

// ---------------------------------------------------------------- HTTP helpers

class HttpError extends Error {
  status: number;
  body: unknown;
  constructor(status: number, body: unknown) {
    super(`HTTP ${status}`);
    this.status = status;
    this.body = body;
  }
}

const googleError = (status: number, reason: string) =>
  new HttpError(status, { error: { code: status, status: reason, errors: [{ reason }] } });
const graphError = (status: number, code: string) => new HttpError(status, { error: { code, message: code } });

async function readBody(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

function send(response: ServerResponse, status: number, body?: unknown, type = "application/json") {
  if (body === undefined) {
    response.writeHead(status).end();
    return;
  }
  const data = Buffer.isBuffer(body)
    ? body
    : Buffer.from(typeof body === "string" && type !== "application/json" ? body : JSON.stringify(body));
  response.writeHead(status, { "Content-Type": type, "Content-Length": data.length }).end(data);
}

/** Minimal MIME header parsing for messages the app uploads (sent mail and drafts). */
function parseRaw(raw: string) {
  const [head = "", ...rest] = raw.split(/\r?\n\r?\n/);
  const headers = new Map<string, string>();
  for (const line of head.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon > 0) headers.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim());
  }
  const list = (value: string | undefined) =>
    (value ?? "")
      .split(",")
      .map((entry) => /<([^>]+)>/.exec(entry)?.[1] ?? entry.trim())
      .filter((address) => address.includes("@"))
      .map((address) => ({ name: "", address }));
  return {
    headers,
    subject: headers.get("subject") ?? "",
    to: list(headers.get("to")),
    cc: list(headers.get("cc")),
    messageId: (/<([^>]+)>/.exec(headers.get("message-id") ?? "")?.[1] ?? id("msg")) + "",
    inReplyTo: /<([^>]+)>/.exec(headers.get("in-reply-to") ?? "")?.[1] ?? null,
    text: rest.join("\n\n").slice(0, 2000),
  };
}

function messageFromRaw(user: FakeUser, raw: string, place: string, draft: boolean): FakeMessage {
  const parsed = parseRaw(raw);
  const message: FakeMessage = {
    id: id("m"),
    labels: new Set([place]),
    folderId: place,
    threadId: id("t"),
    conversationId: id("c"),
    messageId: parsed.messageId,
    inReplyTo: parsed.inReplyTo,
    subject: parsed.subject,
    from: { name: user.displayName, address: user.email },
    to: parsed.to,
    cc: parsed.cc,
    date: Date.now(),
    modified: Date.now(),
    text: parsed.text,
    html: null,
    attachments: [],
    read: true,
    flagged: false,
    draft,
    raw,
  };
  user.messages.set(message.id, message);
  return message;
}

// ---------------------------------------------------------------- Gmail

function recordHistory(user: FakeUser, kind: HistoryRecord["kind"], message: FakeMessage) {
  user.historyId += 1;
  user.history.push({ id: user.historyId, kind, messageId: message.id, labels: [...message.labels] });
}

const addressHeader = (list: { name: string; address: string }[]) =>
  list.map((a) => (a.name ? `"${a.name}" <${a.address}>` : a.address)).join(", ");

function gmailPayload(message: FakeMessage) {
  const headers = [
    { name: "Message-ID", value: `<${message.messageId}>` },
    { name: "Subject", value: message.subject },
    { name: "From", value: addressHeader([message.from]) },
    { name: "To", value: addressHeader(message.to) },
    { name: "Date", value: new Date(message.date).toUTCString() },
    ...(message.cc.length ? [{ name: "Cc", value: addressHeader(message.cc) }] : []),
    ...(message.inReplyTo
      ? [
          { name: "In-Reply-To", value: `<${message.inReplyTo}>` },
          { name: "References", value: `<${message.inReplyTo}>` },
        ]
      : []),
  ];
  const textPart = (partId: string, type: string, content: string) => ({
    partId,
    mimeType: type,
    filename: "",
    headers: [{ name: "Content-Type", value: `${type}; charset="UTF-8"` }],
    body: { size: Buffer.byteLength(content), data: Buffer.from(content).toString("base64url") },
  });
  const alternative = message.html
    ? {
        partId: "0",
        mimeType: "multipart/alternative",
        filename: "",
        headers: [],
        body: { size: 0 },
        parts: [textPart("0.0", "text/plain", message.text), textPart("0.1", "text/html", message.html)],
      }
    : textPart("0", "text/plain", message.text);
  const attachments = message.attachments.map((a, index) => ({
    partId: String(index + 1),
    mimeType: a.mimeType,
    filename: a.filename,
    headers: [
      { name: "Content-Type", value: `${a.mimeType}; name="${a.filename}"` },
      { name: "Content-Disposition", value: `${a.contentId ? "inline" : "attachment"}; filename="${a.filename}"` },
      ...(a.contentId ? [{ name: "Content-ID", value: `<${a.contentId}>` }] : []),
    ],
    body: { size: a.data.length, attachmentId: `att-${message.id}-${index + 1}-${randomBytes(4).toString("hex")}` },
  }));
  return {
    partId: "",
    mimeType: "multipart/mixed",
    filename: "",
    headers,
    body: { size: 0 },
    parts: [alternative, ...attachments],
  };
}

function gmailResource(message: FakeMessage, format: string) {
  const base = { id: message.id, threadId: message.threadId, labelIds: [...message.labels] };
  if (format === "minimal") return base;
  return {
    ...base,
    snippet: message.text.slice(0, 120).replace(/'/g, "&#39;"),
    internalDate: String(message.date),
    sizeEstimate: 2000 + message.attachments.reduce((sum, a) => sum + a.data.length, 0),
    payload: gmailPayload(message),
  };
}

function gmailVisible(message: FakeMessage, labelIds: string[], includeSpamTrash: boolean) {
  if (!includeSpamTrash && (message.labels.has("SPAM") || message.labels.has("TRASH"))) return false;
  return labelIds.every((label) => message.labels.has(label));
}

function parseMultipart(body: Buffer, contentType: string) {
  const boundary = /boundary="?([^";]+)"?/.exec(contentType)?.[1];
  if (!boundary) throw googleError(400, "badRequest");
  const text = body.toString("latin1");
  const parts = text.split(`--${boundary}`).slice(1, -1);
  const [jsonPart = "", rawPart = ""] = parts.map((p) =>
    p
      .replace(/^\r\n/, "")
      .split(/\r\n\r\n/)
      .slice(1)
      .join("\r\n\r\n")
      .replace(/\r\n$/, ""),
  );
  return {
    metadata: JSON.parse(jsonPart || "{}") as Record<string, unknown>,
    raw: Buffer.from(rawPart, "latin1").toString("utf8"),
  };
}

async function handleGmail(user: FakeUser, request: IncomingMessage, url: URL, response: ServerResponse) {
  const path = url.pathname;
  const method = request.method ?? "GET";
  const q = url.searchParams;

  if (path === "/gmail/v1/users/me/profile")
    return send(response, 200, {
      emailAddress: user.email,
      historyId: String(user.historyId),
      messagesTotal: user.messages.size,
    });
  if (path === "/gmail/v1/users/me/labels") {
    const system = ["INBOX", "SENT", "DRAFT", "SPAM", "TRASH", "UNREAD", "STARRED", "IMPORTANT", "CATEGORY_SOCIAL"].map(
      (label) => ({ id: label, name: label, type: "system" }),
    );
    return send(response, 200, {
      labels: [
        ...system,
        { id: "Label_projects", name: "Projects", type: "user", labelListVisibility: "labelShow" },
        { id: "Label_hidden", name: "Hidden", type: "user", labelListVisibility: "labelHide" },
      ],
    });
  }
  if (path === "/gmail/v1/users/me/messages" && method === "GET") {
    const labelIds = q.getAll("labelIds");
    const before = /before:(\d+)/.exec(q.get("q") ?? "")?.[1];
    const includeSpamTrash =
      q.get("includeSpamTrash") === "true" || labelIds.includes("SPAM") || labelIds.includes("TRASH");
    const max = Math.min(Number(q.get("maxResults") ?? "100"), 500);
    const matching = [...user.messages.values()]
      .filter((m) => gmailVisible(m, labelIds, includeSpamTrash))
      .filter((m) => !before || m.date < Number(before) * 1000)
      .sort((a, b) => b.date - a.date);
    return send(response, 200, {
      messages: matching.slice(0, max).map((m) => ({ id: m.id, threadId: m.threadId })),
      ...(matching.length > max ? { nextPageToken: "next" } : {}),
      resultSizeEstimate: matching.length,
    });
  }
  if (path === "/gmail/v1/users/me/messages/batchModify" && method === "POST") {
    const body = JSON.parse((await readBody(request)).toString()) as {
      ids: string[];
      addLabelIds?: string[];
      removeLabelIds?: string[];
    };
    for (const messageId of body.ids) {
      const message = user.messages.get(messageId);
      if (!message) continue;
      for (const label of body.removeLabelIds ?? []) {
        if (label === "SENT" || label === "DRAFT") throw googleError(400, "invalidArgument");
        if (message.labels.delete(label)) recordHistory(user, "labelsRemoved", message);
      }
      for (const label of body.addLabelIds ?? []) {
        if (!message.labels.has(label)) {
          message.labels.add(label);
          recordHistory(user, "labelsAdded", message);
        }
      }
    }
    return send(response, 204);
  }
  if (path === "/gmail/v1/users/me/history") {
    const start = Number(q.get("startHistoryId"));
    if (!Number.isFinite(start) || start < user.historyFloor) throw googleError(404, "notFound");
    const max = Number(q.get("maxResults") ?? "100");
    const offset = Number(q.get("pageToken") ?? "0");
    const records = user.history.filter((h) => h.id > start);
    const page = records.slice(offset, offset + max);
    return send(response, 200, {
      history: page.map((h) => ({
        id: String(h.id),
        messages: [{ id: h.messageId }],
        [h.kind]: [{ message: { id: h.messageId, threadId: "t", labelIds: h.labels } }],
      })),
      historyId: String(user.historyId),
      ...(offset + max < records.length ? { nextPageToken: String(offset + max) } : {}),
    });
  }
  if (path === "/gmail/v1/users/me/drafts" && method === "GET") {
    return send(response, 200, {
      drafts: [...user.drafts].map(([draftId, messageId]) => ({ id: draftId, message: { id: messageId } })),
    });
  }
  let match = /^\/gmail\/v1\/users\/me\/drafts\/([^/]+)$/.exec(path);
  if (match && method === "DELETE") {
    const messageId = user.drafts.get(match[1]!);
    if (!messageId) throw googleError(404, "notFound");
    user.drafts.delete(match[1]!);
    const message = user.messages.get(messageId);
    if (message) {
      user.messages.delete(messageId);
      recordHistory(user, "messagesDeleted", message);
    }
    return send(response, 204);
  }
  if (path === "/upload/gmail/v1/users/me/messages/send" && method === "POST") {
    const { metadata, raw } = parseMultipart(await readBody(request), request.headers["content-type"] ?? "");
    user.sent.push(raw);
    const message = messageFromRaw(user, raw, "SENT", false);
    if (typeof metadata.threadId === "string") message.threadId = metadata.threadId;
    recordHistory(user, "messagesAdded", message);
    return send(response, 200, { id: message.id, threadId: message.threadId, labelIds: ["SENT"] });
  }
  if (path === "/upload/gmail/v1/users/me/drafts" && method === "POST") {
    const { metadata, raw } = parseMultipart(await readBody(request), request.headers["content-type"] ?? "");
    const message = messageFromRaw(user, raw, "DRAFT", true);
    const threadId = (metadata.message as { threadId?: unknown } | undefined)?.threadId;
    if (typeof threadId === "string") message.threadId = threadId;
    const draftId = id("r");
    user.drafts.set(draftId, message.id);
    recordHistory(user, "messagesAdded", message);
    return send(response, 200, {
      id: draftId,
      message: { id: message.id, threadId: message.threadId, labelIds: ["DRAFT"] },
    });
  }
  match = /^\/gmail\/v1\/users\/me\/messages\/([^/]+)(?:\/(trash|untrash)|\/attachments\/([^/]+))?$/.exec(path);
  if (match) {
    const message = user.messages.get(match[1]!);
    if (!message) throw googleError(404, "notFound");
    if (match[2] && method === "POST") {
      if (match[2] === "trash") message.labels.add("TRASH");
      else message.labels.delete("TRASH");
      recordHistory(user, match[2] === "trash" ? "labelsAdded" : "labelsRemoved", message);
      return send(response, 200, { id: message.id, labelIds: [...message.labels] });
    }
    if (match[3]) {
      const index = Number(/^att-[^-]+-(\d+)-/.exec(match[3])?.[1] ?? "0") - 1;
      const attachment = message.attachments[index];
      if (!attachment) throw googleError(404, "notFound");
      return send(response, 200, { size: attachment.data.length, data: attachment.data.toString("base64url") });
    }
    return send(response, 200, gmailResource(message, q.get("format") ?? "full"));
  }
  throw googleError(404, "notFound");
}

// ---------------------------------------------------------------- Graph

const graphRecipient = (a: { name: string; address: string }) => ({
  emailAddress: { name: a.name, address: a.address },
});

function graphResource(message: FakeMessage, select: string[] | null) {
  const full: Record<string, unknown> = {
    id: message.id,
    conversationId: message.conversationId,
    internetMessageId: `<${message.messageId}>`,
    subject: message.subject,
    from: graphRecipient(message.from),
    toRecipients: message.to.map(graphRecipient),
    ccRecipients: message.cc.map(graphRecipient),
    replyTo: [],
    receivedDateTime: new Date(message.date).toISOString().replace(/\.\d{3}Z$/, "Z"),
    sentDateTime: new Date(message.date).toISOString().replace(/\.\d{3}Z$/, "Z"),
    lastModifiedDateTime: new Date(message.modified).toISOString(),
    bodyPreview: message.text.slice(0, 255),
    isRead: message.read,
    isDraft: message.draft,
    flag: { flagStatus: message.flagged ? "flagged" : "notFlagged" },
    hasAttachments: message.attachments.some((a) => !a.contentId),
    body: message.html
      ? { contentType: "html", content: message.html }
      : { contentType: "text", content: message.text },
    internetMessageHeaders: [
      { name: "Message-ID", value: `<${message.messageId}>` },
      ...(message.inReplyTo ? [{ name: "References", value: `<${message.inReplyTo}>` }] : []),
    ],
  };
  if (!select) return full;
  return Object.fromEntries(Object.entries(full).filter(([key]) => key === "id" || select.includes(key)));
}

function graphAttachment(message: FakeMessage, index: number, withContent: boolean) {
  const a = message.attachments[index]!;
  return {
    "@odata.type": "#microsoft.graph.fileAttachment",
    id: `ga-${message.id}-${index}`,
    name: a.filename,
    contentType: a.mimeType,
    size: a.data.length,
    isInline: Boolean(a.contentId),
    ...(withContent ? { contentId: a.contentId ?? null, contentBytes: a.data.toString("base64") } : {}),
  };
}

/** The few OData filters the app uses, evaluated like Graph does. */
function graphFilter(filter: string | null): (m: FakeMessage) => boolean {
  if (!filter) return () => true;
  const match = /^(receivedDateTime|lastModifiedDateTime) (ge|lt) (\S+)$/.exec(filter);
  if (!match) throw graphError(400, "BadRequest");
  const value = Date.parse(match[3]!);
  if (Number.isNaN(value)) throw graphError(400, "BadRequest");
  return (m) => {
    const field = match[1] === "receivedDateTime" ? m.date : m.modified;
    return match[2] === "ge" ? field >= value : field < value;
  };
}

async function handleGraph(
  user: FakeUser,
  request: IncomingMessage,
  url: URL,
  response: ServerResponse,
  origin: string,
) {
  const path = url.pathname.replace(/^\/graph\/v1\.0/, "");
  const method = request.method ?? "GET";
  const q = url.searchParams;
  const immutable = /IdType="ImmutableId"/.test(String(request.headers.prefer ?? ""));
  const select = q.get("$select")?.split(",") ?? null;
  const folderOf = (key: string) => user.folders.find((f) => f.id === key || f.wellKnown === key.toLowerCase()) ?? null;

  if (path === "/me")
    return send(response, 200, { displayName: user.displayName, mail: user.email, userPrincipalName: user.email });

  let match = /^\/me\/mailFolders(?:\/([^/]+)(?:\/(childFolders|messages))?)?$/.exec(path);
  if (match && method === "GET") {
    const [, key, sub] = match;
    if (!key || sub === "childFolders") {
      const parent = key ? folderOf(key) : null;
      if (key && !parent) throw graphError(404, "ErrorItemNotFound");
      const list = user.folders.filter((f) => f.parentId === (parent?.id ?? null));
      return send(response, 200, {
        value: list.map((f) => ({
          id: f.id,
          displayName: f.displayName,
          childFolderCount: user.folders.filter((c) => c.parentId === f.id).length,
        })),
      });
    }
    const folder = folderOf(key);
    if (!folder) throw graphError(404, "ErrorItemNotFound");
    if (!sub) return send(response, 200, { id: folder.id, displayName: folder.displayName });

    const filter = q.get("$filter");
    const orderby = q.get("$orderby");
    // Graph rejects sorting by a property that the filter does not start with.
    if (filter && orderby && !filter.startsWith(orderby.split(" ")[0]!)) throw graphError(400, "InefficientFilter");
    const top = Number(q.get("$top") ?? "10");
    const skip = Number(q.get("$skip") ?? "0");
    const [field, direction] = (orderby ?? "receivedDateTime desc").split(" ");
    const value = (m: FakeMessage) => (field === "lastModifiedDateTime" ? m.modified : m.date);
    const list = [...user.messages.values()]
      .filter((m) => m.folderId === folder.id)
      .filter(graphFilter(filter))
      .sort((a, b) => (direction === "asc" ? value(a) - value(b) : value(b) - value(a)));
    const page = list.slice(skip, skip + top);
    const next = new URL(url.toString(), origin);
    next.searchParams.set("$skip", String(skip + top));
    return send(response, 200, {
      value: page.map((m) => graphResource(m, select)),
      ...(skip + top < list.length ? { "@odata.nextLink": next.toString().replace(/\+/g, "%20") } : {}),
    });
  }

  if (path === "/me/sendMail" && method === "POST") {
    const raw = Buffer.from((await readBody(request)).toString(), "base64").toString("utf8");
    if (!/^[\x20-\x7e\r\n]+:/.test(raw)) throw graphError(400, "ErrorMimeContentInvalid");
    user.sent.push(raw);
    messageFromRaw(user, raw, folderOf("sentitems")!.id, false);
    return send(response, 202);
  }
  if (path === "/me/messages" && method === "POST") {
    const raw = Buffer.from((await readBody(request)).toString(), "base64").toString("utf8");
    const message = messageFromRaw(user, raw, folderOf("drafts")!.id, true);
    return send(response, 201, graphResource(message, null));
  }

  match = /^\/me\/messages\/([^/]+)(?:\/(move|permanentDelete|attachments)(?:\/([^/]+)(\/\$value)?)?)?$/.exec(path);
  if (match) {
    const [, messageId, action, attachmentId, rawValue] = match;
    const message = user.messages.get(messageId!);
    if (!message) throw graphError(404, "ErrorItemNotFound");
    if (!action && method === "GET") return send(response, 200, graphResource(message, select));
    if (!action && method === "PATCH") {
      const patch = JSON.parse((await readBody(request)).toString()) as {
        isRead?: boolean;
        flag?: { flagStatus?: string };
      };
      if (patch.isRead !== undefined) message.read = patch.isRead;
      if (patch.flag?.flagStatus) message.flagged = patch.flag.flagStatus === "flagged";
      message.modified = Date.now();
      return send(response, 200, graphResource(message, null));
    }
    if (action === "move" && method === "POST") {
      const { destinationId } = JSON.parse((await readBody(request)).toString()) as { destinationId: string };
      const destination = folderOf(destinationId);
      if (!destination) throw graphError(404, "ErrorItemNotFound");
      message.folderId = destination.id;
      message.modified = Date.now();
      // Without immutable ids, Outlook gives a moved message a new id.
      if (!immutable) {
        user.messages.delete(message.id);
        message.id = id("m");
        user.messages.set(message.id, message);
      }
      return send(response, 201, graphResource(message, null));
    }
    if (action === "permanentDelete" && method === "POST") {
      user.messages.delete(message.id);
      return send(response, 204);
    }
    if (action === "attachments" && method === "GET") {
      if (!attachmentId) {
        return send(response, 200, {
          value: message.attachments.map((_, index) => graphAttachment(message, index, !select)),
        });
      }
      const index = Number(/-(\d+)$/.exec(attachmentId)?.[1] ?? "-1");
      const attachment = message.attachments[index];
      if (!attachment) throw graphError(404, "ErrorItemNotFound");
      if (rawValue) return send(response, 200, attachment.data, attachment.mimeType);
      return send(response, 200, graphAttachment(message, index, true));
    }
  }
  throw graphError(404, "ErrorInvalidUrl");
}

// ---------------------------------------------------------------- OAuth and server

export interface FakeMailApi {
  url: string;
  users: Map<string, FakeUser>;
  /** Invalidates every access token of the user, so the next API call must refresh. */
  expireTokens(email: string): void;
  close(): Promise<void>;
}

export async function startFakeMailApi(port = 0): Promise<FakeMailApi> {
  const users = new Map<string, FakeUser>();
  const grants = new Map<string, Grant>();
  const accessTokens = new Map<string, string>();
  const refreshTokens = new Map<string, { provider: Provider; email: string }>();
  let counter = 0;

  const issue = (provider: Provider, email: string, scope: string, refresh: boolean) => {
    const accessToken = id("at-");
    accessTokens.set(accessToken, email);
    const body: Record<string, unknown> = { access_token: accessToken, token_type: "Bearer", expires_in: 3599, scope };
    if (refresh) {
      const refreshToken = id("rt-");
      refreshTokens.set(refreshToken, { provider, email });
      body.refresh_token = refreshToken;
    }
    return body;
  };

  const handle = async (request: IncomingMessage, response: ServerResponse) => {
    const origin = `http://${request.headers.host ?? "127.0.0.1"}`;
    const url = new URL(request.url ?? "/", origin);
    const path = url.pathname;

    const oauth = /^\/(google|microsoft)\/(authorize|token|revoke)$/.exec(path);
    if (oauth) {
      const provider = oauth[1] as Provider;
      const client = FAKE_CLIENTS[provider];
      if (oauth[2] === "authorize") {
        const q = url.searchParams;
        const redirectUri = q.get("redirect_uri") ?? "";
        if (
          q.get("client_id") !== client.clientId ||
          !/^https?:\/\//.test(redirectUri) ||
          q.get("code_challenge_method") !== "S256"
        )
          return send(response, 400, "invalid authorization request", "text/plain");
        const target = new URL(redirectUri);
        const hint = q.get("login_hint");
        target.searchParams.set("state", q.get("state") ?? "");
        if (hint === "deny@example.test") {
          target.searchParams.set("error", "access_denied");
        } else {
          const email =
            hint && hint.endsWith("@example.test")
              ? hint
              : `${provider === "google" ? "gmail" : "outlook"}-user-${++counter}-${randomBytes(3).toString("hex")}@example.test`;
          if (!users.has(email)) users.set(email, createUser(provider, email));
          const code = id("code-");
          grants.set(code, { provider, email, challenge: q.get("code_challenge") ?? "", redirectUri });
          target.searchParams.set("code", code);
        }
        response.writeHead(302, { Location: target.toString() }).end();
        return;
      }
      const form = new URLSearchParams((await readBody(request)).toString());
      if (oauth[2] === "revoke") {
        refreshTokens.delete(form.get("token") ?? "");
        return send(response, 200, {});
      }
      if (form.get("client_id") !== client.clientId || form.get("client_secret") !== client.clientSecret)
        return send(response, 401, { error: "invalid_client" });
      if (form.get("grant_type") === "authorization_code") {
        const grant = grants.get(form.get("code") ?? "");
        grants.delete(form.get("code") ?? "");
        const verifier = form.get("code_verifier") ?? "";
        const challenge = createHash("sha256").update(verifier).digest("base64url");
        if (
          !grant ||
          grant.provider !== provider ||
          grant.challenge !== challenge ||
          grant.redirectUri !== form.get("redirect_uri")
        )
          return send(response, 400, { error: "invalid_grant" });
        const scope = grant.email.startsWith("noscope") ? "openid" : SCOPES[provider];
        return send(response, 200, issue(provider, grant.email, scope, true));
      }
      if (form.get("grant_type") === "refresh_token") {
        const entry = refreshTokens.get(form.get("refresh_token") ?? "");
        if (!entry || entry.provider !== provider) return send(response, 400, { error: "invalid_grant" });
        // Microsoft rotates refresh tokens; Google keeps the old one.
        return send(response, 200, issue(provider, entry.email, SCOPES[provider], provider === "microsoft"));
      }
      return send(response, 400, { error: "unsupported_grant_type" });
    }

    if (path.startsWith("/_control/")) {
      const email = url.searchParams.get("email") ?? "";
      const user = users.get(email);
      if (!user) return send(response, 404, { error: "unknown user" });
      return send(response, 200, {
        email: user.email,
        sent: user.sent,
        messages: [...user.messages.values()].map((m) => ({
          id: m.id,
          subject: m.subject,
          labels: [...m.labels],
          folder: user.folders.find((f) => f.id === m.folderId)?.wellKnown ?? m.folderId,
          read: m.read,
          flagged: m.flagged,
        })),
      });
    }

    const token = /^Bearer (.+)$/.exec(request.headers.authorization ?? "")?.[1];
    const user = token ? users.get(accessTokens.get(token) ?? "") : undefined;
    const isGraph = path.startsWith("/graph/");
    if (!user) throw isGraph ? graphError(401, "InvalidAuthenticationToken") : googleError(401, "UNAUTHENTICATED");
    if (isGraph) return handleGraph(user, request, url, response, origin);
    return handleGmail(user, request, url, response);
  };

  const server: Server = createServer((request, response) => {
    handle(request, response).catch((error: unknown) => {
      if (error instanceof HttpError) send(response, error.status, error.body);
      else send(response, 500, { error: { code: "internal" } });
    });
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  const address = server.address();
  const actualPort = typeof address === "object" && address ? address.port : port;
  return {
    url: `http://127.0.0.1:${actualPort}`,
    users,
    expireTokens(email) {
      for (const [token, owner] of accessTokens) if (owner === email) accessTokens.delete(token);
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const api = await startFakeMailApi(Number(process.env.FAKE_MAIL_API_PORT ?? "3091"));
  process.stdout.write(`fake mail API listening on ${api.url}\n`);
}
