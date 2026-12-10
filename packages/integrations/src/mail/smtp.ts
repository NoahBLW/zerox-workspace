import { randomUUID } from "node:crypto";
import nodemailer from "nodemailer";
import MailComposer from "nodemailer/lib/mail-composer";
import { MailConnectionError, classifyMailError, tlsOptions, type Address, type MailLogin } from "./imap";
import type { ResolvedEndpoint } from "./network-guard";

/**
 * Sending mail over SMTP, and building the MIME message once so the exact
 * bytes that were sent can also be stored in Sent or Drafts.
 */

export interface OutgoingAttachment {
  filename: string;
  contentType: string;
  content: Buffer;
}

export interface OutgoingMessage {
  from: Address;
  to: Address[];
  cc: Address[];
  bcc: Address[];
  subject: string;
  text: string;
  inReplyTo?: string | null;
  references?: string[];
  attachments: OutgoingAttachment[];
}

const format = (a: Address) => ({ name: a.name ?? "", address: a.address });

/** Builds the RFC 5322 message. `keepBcc` only for the copy stored in Sent or Drafts. */
export async function buildMessage(
  message: OutgoingMessage,
  options: { messageId: string; keepBcc: boolean; date?: Date },
) {
  const composer = new MailComposer({
    from: format(message.from),
    to: message.to.map(format),
    cc: message.cc.map(format),
    bcc: message.bcc.map(format),
    subject: message.subject,
    text: message.text,
    messageId: `<${options.messageId}>`,
    date: options.date ?? new Date(),
    inReplyTo: message.inReplyTo ? `<${message.inReplyTo}>` : undefined,
    references: message.references?.map((id) => `<${id}>`),
    attachments: message.attachments.map((a) => ({
      filename: a.filename,
      contentType: a.contentType,
      content: a.content,
    })),
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  const node = composer.compile();
  // Bcc recipients must never appear in the copy that is sent; nodemailer drops the header unless told otherwise.
  node.keepBcc = options.keepBcc;
  return node.build();
}

export function newMessageId(domain: string): string {
  return `${randomUUID()}@${domain.replace(/[^a-z0-9.-]/gi, "") || "localhost"}`;
}

function transport(endpoint: ResolvedEndpoint, login: MailLogin) {
  return nodemailer.createTransport({
    host: endpoint.address,
    port: endpoint.port,
    secure: endpoint.security === "tls",
    requireTLS: endpoint.security === "starttls",
    tls: tlsOptions(endpoint),
    auth: { user: login.username, pass: login.password },
    connectionTimeout: 15_000,
    greetingTimeout: 10_000,
    socketTimeout: 60_000,
    logger: false,
    debug: false,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
}

export async function verifySmtp(endpoint: ResolvedEndpoint, login: MailLogin): Promise<void> {
  const smtp = transport(endpoint, login);
  try {
    await smtp.verify();
  } catch (error) {
    throw new MailConnectionError(classifyMailError(error));
  } finally {
    smtp.close();
  }
}

/** Sends the message; returns the raw copy for Sent (with Bcc) and the Message-ID. */
export async function sendMessage(endpoint: ResolvedEndpoint, login: MailLogin, message: OutgoingMessage) {
  const messageId = newMessageId(message.from.address.split("@")[1] ?? "");
  const date = new Date();
  const raw = await buildMessage(message, { messageId, keepBcc: false, date });
  const smtp = transport(endpoint, login);
  try {
    await smtp.sendMail({
      envelope: {
        from: message.from.address,
        to: [...message.to, ...message.cc, ...message.bcc].map((a) => a.address),
      },
      raw,
    });
  } catch (error) {
    throw new MailConnectionError(classifyMailError(error));
  } finally {
    smtp.close();
  }
  const sentCopy = await buildMessage(message, { messageId, keepBcc: true, date });
  return { messageId, sentCopy };
}
