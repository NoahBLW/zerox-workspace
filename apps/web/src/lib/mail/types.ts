/**
 * Mail data as the browser sees it. Shared between route handlers and client
 * components; contains no server code and no credentials.
 */

export type MailProviderId = "icloud" | "imap" | "gmail" | "outlook";
export type FolderRole = "inbox" | "sent" | "drafts" | "archive" | "trash" | "junk";

export interface MailAddress {
  name: string | null;
  address: string;
}

export interface MailAccountView {
  id: string;
  provider: MailProviderId;
  /** "oauth": signed in with Google or Microsoft (Gmail API, Graph); "password": IMAP/SMTP. */
  authMethod: "password" | "oauth";
  emailAddress: string;
  displayName: string | null;
  senderName: string | null;
  status: "active" | "error";
  lastError: string | null;
  lastSyncedAt: string | null;
}

export interface MailFolderView {
  id: string;
  accountId: string;
  path: string;
  name: string;
  role: FolderRole | null;
  unread: number;
  total: number;
  historyComplete: boolean;
}

export interface MailboxesResponse {
  /** Sign-in options this server offers (an OAuth client is configured). */
  signIn: { google: boolean; microsoft: boolean };
  accounts: MailAccountView[];
  folders: MailFolderView[];
}

/** A list selection: the unified inbox, all flagged messages, or one folder. */
export type MailboxKey = "inbox" | "flagged" | `folder:${string}`;

export interface MessageListItem {
  id: string;
  accountId: string;
  folderId: string;
  subject: string | null;
  fromName: string | null;
  fromAddress: string | null;
  to: MailAddress[];
  receivedAt: string;
  snippet: string | null;
  seen: boolean;
  flagged: boolean;
  answered: boolean;
  draft: boolean;
  hasAttachments: boolean;
}

export interface MessageListResponse {
  items: MessageListItem[];
  /** Cursor for the next page, or null at the end of what is stored. */
  next: string | null;
}

export interface AttachmentView {
  part: string;
  filename: string;
  contentType: string;
  size: number | null;
}

export interface MessageDetail extends MessageListItem {
  cc: MailAddress[];
  replyTo: MailAddress[];
  sentAt: string | null;
  messageId: string | null;
  references: string[];
  /** The body is HTML and is shown from the sandboxed body route. */
  hasHtml: boolean;
  text: string | null;
  blockedImages: number;
  attachments: AttachmentView[];
  thread: MessageListItem[];
}

export interface SyncResponse {
  changed: boolean;
  more: boolean;
  errors: { accountId: string; code: string }[];
}

export type MailErrorCode =
  | "not_signed_in"
  | "cross_site_request"
  | "invalid_request"
  | "rate_limited"
  | "not_found"
  | "mail_not_configured"
  | "auth_failed"
  | "tls_failed"
  | "timeout"
  | "connection_failed"
  | "server_error"
  | "address_not_allowed"
  | "port_not_allowed"
  | "dns_failed"
  | "invalid_host"
  | "too_large"
  | "no_folder"
  | "network"
  | "oauth_denied"
  | "oauth_scope_missing"
  | "oauth_not_configured"
  | "oauth_wrong_account"
  | "oauth_expired"
  | "already_connected"
  | "failed";
