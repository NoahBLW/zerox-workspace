import type { FolderRole, MessageContent, MessageSummary, RemoteFolder } from "./imap";

/**
 * The interface shared by mailboxes reached through a provider's HTTP API
 * (Gmail API, Microsoft Graph) instead of IMAP/SMTP. Messages are identified
 * by the provider's own id (`remoteId`) rather than an IMAP UID; everything
 * else (stored metadata, previews, threading, flags) has the same shape as
 * for IMAP, so the inbox works the same for every account.
 */

export type ApiMessage = Omit<MessageSummary, "uid"> & { remoteId: string };

export interface ApiFolder extends RemoteFolder {
  remoteId: string;
}

export interface ApiFolderRef {
  remoteId: string;
  role: FolderRole | null;
}

export interface ApiFolderState extends ApiFolderRef {
  /** Opaque provider sync position (Gmail history id, Graph change timestamp); null before the first sync. */
  syncToken: string | null;
  /** Number of stored messages and the oldest stored date: the range that is kept in sync. */
  storedCount: number;
  oldestReceivedAt: string | null;
}

export interface ApiFolderSync {
  /** Stored messages are stale (the sync position expired): drop them before applying `added`. */
  reset: boolean;
  added: ApiMessage[];
  flagUpdates: { remoteId: string; seen: boolean; flagged: boolean; draft: boolean }[];
  removed: string[];
  /** Every message id in the folder received since `since`; stored ones in that range that are missing are gone. */
  existing: { since: string; ids: string[] } | null;
  syncToken: string;
  historyComplete: boolean | null;
  /** The bounded call stopped early; call again for the rest. */
  more: boolean;
}

export interface FlagChanges {
  seen?: boolean;
  flagged?: boolean;
}

export interface AttachmentStream {
  meta: { filename?: string; contentType?: string; expectedSize?: number };
  stream: ReadableStream<Uint8Array>;
}

export interface ApiMailbox {
  readonly kind: "gmail" | "graph";
  /** Largest raw message (MIME bytes) the provider accepts for sending or saving a draft. */
  readonly maxRawBytes: number;
  profile(): Promise<{ emailAddress: string; displayName: string | null }>;
  listFolders(): Promise<ApiFolder[]>;
  /** `known` reports which of the given ids are already stored for this folder. */
  syncFolder(state: ApiFolderState, known: (ids: string[]) => Promise<Set<string>>): Promise<ApiFolderSync>;
  fetchOlder(state: ApiFolderState): Promise<{ added: ApiMessage[]; historyComplete: boolean }>;
  read(remoteId: string): Promise<MessageContent | null>;
  attachment(remoteId: string, part: string, maxBytes: number): Promise<AttachmentStream | null>;
  setFlags(remoteIds: string[], changes: FlagChanges): Promise<void>;
  /** Returns old id → new id for every message that was moved. */
  move(remoteIds: string[], from: ApiFolderRef, to: ApiFolderRef): Promise<Record<string, string>>;
  /** Sends a raw message. The provider files it in Sent itself; Bcc headers are removed from delivered copies. */
  send(raw: Buffer, options: { replyToRemoteId?: string | null }): Promise<void>;
  /** Stores a raw message as a draft and returns its message id. */
  saveDraft(raw: Buffer, options: { replyToRemoteId?: string | null }): Promise<string | null>;
  deleteDraft(remoteId: string): Promise<void>;
}

export const MAX_SYNC_PAGES = 4;
