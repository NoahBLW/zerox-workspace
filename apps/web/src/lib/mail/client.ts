"use client";

import type { MailboxKey, MailboxesResponse, MessageDetail, MessageListResponse, SyncResponse } from "./types";

/** A failed mail request, reduced to a code the UI explains (Mail.errors.*). */
export class MailApiError extends Error {
  constructor(public readonly code: string) {
    super(code);
    this.name = "MailApiError";
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, credentials: "same-origin", cache: "no-store" });
  } catch {
    throw new MailApiError("network");
  }
  const body = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || (body && typeof body === "object" && "error" in body && body.error)) {
    throw new MailApiError(body?.error ?? "failed");
  }
  return body as T;
}

const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const mailApi = {
  mailboxes: () => request<MailboxesResponse>("/api/mail/mailboxes"),
  messages: (params: { mailbox: MailboxKey; q?: string; scope?: "mailbox" | "all"; cursor?: string | null }) => {
    const search = new URLSearchParams({ mailbox: params.mailbox });
    if (params.q) search.set("q", params.q);
    if (params.scope) search.set("scope", params.scope);
    if (params.cursor) search.set("cursor", params.cursor);
    return request<MessageListResponse>(`/api/mail/messages?${search.toString()}`);
  },
  message: (id: string) => request<MessageDetail>(`/api/mail/messages/${id}`),
  setFlags: (ids: string[], changes: { seen?: boolean; flagged?: boolean }) =>
    request<{ ok: true }>("/api/mail/messages", { ...json({ ids, ...changes }), method: "PATCH" }),
  move: (ids: string[], target: string) =>
    request<{ moved: { id: string | null; from: string }[] }>("/api/mail/messages/move", json({ ids, target })),
  sync: (input: { accountId?: string; folderId?: string } = {}) => request<SyncResponse>("/api/mail/sync", json(input)),
  older: (folderId: string) =>
    request<{ added: number; historyComplete: boolean }>("/api/mail/older", json({ folderId })),
  send: (form: FormData) => request<{ ok: true; warnings: string[] }>("/api/mail/send", { method: "POST", body: form }),
  saveDraft: (form: FormData) =>
    request<{ draftId: string | null }>("/api/mail/drafts", { method: "POST", body: form }),
  deleteDraft: (id: string) => request<{ ok: true }>(`/api/mail/drafts/${id}`, { method: "DELETE" }),
};

export const mailKeys = {
  mailboxes: ["mail", "mailboxes"] as const,
  messages: (mailbox: MailboxKey, q: string, scope: string) => ["mail", "messages", mailbox, q, scope] as const,
  allMessages: ["mail", "messages"] as const,
  message: (id: string) => ["mail", "message", id] as const,
};
