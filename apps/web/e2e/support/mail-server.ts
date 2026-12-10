import { randomUUID } from "node:crypto";
import { withImap, type Address } from "@repo/integrations/mail/imap";
import { resolveMailEndpoint } from "@repo/integrations/mail/network-guard";
import { buildMessage, type OutgoingAttachment } from "@repo/integrations/mail/smtp";

/**
 * Synthetic mailboxes on the local GreenMail test server (npm run mail:start):
 * one fresh mailbox per test, `.test` addresses, invented content only.
 */
const API = "http://127.0.0.1:3080/api";

export interface TestMailbox {
  email: string;
  password: string;
}

const endpoint = () => resolveMailEndpoint("imap", "127.0.0.1", 3993, { allowLocalTestServer: true });

export async function createMailbox(label: string): Promise<TestMailbox> {
  const email = `e2e-${label}-${randomUUID().slice(0, 8)}@example.test`;
  const password = `pw-${randomUUID()}`;
  const response = await fetch(`${API}/user`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, login: email, password }),
  });
  if (!response.ok) throw new Error(`GreenMail user could not be created (${response.status})`);
  await withImap(await endpoint(), { username: email, password }, async (client) => {
    for (const folder of ["Sent", "Drafts", "Archive", "Trash"])
      await client.mailboxCreate(folder).catch(() => undefined);
  });
  return { email, password };
}

export interface SeedMessage {
  from: Address;
  subject: string;
  text: string;
  html?: string;
  messageId?: string;
  inReplyTo?: string;
  references?: string[];
  attachments?: OutgoingAttachment[];
  minutesAgo: number;
}

/** Puts messages straight into the INBOX, with chosen dates (IMAP APPEND). */
export async function seed(mailbox: TestMailbox, messages: SeedMessage[]) {
  await withImap(await endpoint(), { username: mailbox.email, password: mailbox.password }, async (client) => {
    for (const message of messages) {
      const date = new Date(Date.now() - message.minutesAgo * 60_000);
      let raw = await buildMessage(
        {
          from: message.from,
          to: [{ name: null, address: mailbox.email }],
          cc: [],
          bcc: [],
          subject: message.subject,
          text: message.text,
          inReplyTo: message.inReplyTo,
          references: message.references,
          attachments: message.attachments ?? [],
        },
        { messageId: message.messageId ?? `${randomUUID()}@example.test`, keepBcc: false, date },
      );
      if (message.html) {
        // A single-part HTML message, as many newsletters are.
        const headers = raw
          .toString("utf8")
          .split(/\r?\n\r?\n/)[0]!
          .replace(/^Content-Type:.*(\r?\n\s+.*)*$/im, "");
        raw = Buffer.from(`${headers.trim()}\r\nContent-Type: text/html; charset=utf-8\r\n\r\n${message.html}\r\n`);
      }
      await client.append("INBOX", raw, [], date);
    }
  });
}

/** Subjects in a mailbox folder, read directly from the server. */
export async function subjects(mailbox: TestMailbox, folder = "INBOX"): Promise<string[]> {
  return withImap(await endpoint(), { username: mailbox.email, password: mailbox.password }, async (client) => {
    const lock = await client.getMailboxLock(folder);
    try {
      const found: string[] = [];
      if (!client.mailbox || client.mailbox.exists === 0) return found;
      for await (const message of client.fetch("1:*", { envelope: true })) found.push(message.envelope?.subject ?? "");
      return found;
    } finally {
      lock.release();
    }
  });
}

/** A believable but entirely invented inbox for screenshots. */
const DEMO: SeedMessage[] = [
  {
    from: { name: "Mara Lindqvist", address: "mara@example.test" },
    subject: "Launch checklist",
    text: "Hi,\n\nhere is where we stand for Thursday:\n\n1. Release notes: done\n2. Status page: ready to switch\n3. Support macros: Jonas is on it\n\nAnything missing from your side? I'd like to freeze the list tomorrow at noon.\n\nMara",
    attachments: [{ filename: "launch-plan.pdf", contentType: "application/pdf", content: Buffer.from("%PDF-1.4\n") }],
    minutesAgo: 18,
  },
  {
    from: { name: "Jonas Weber", address: "jonas@example.test" },
    subject: "Support macros for the launch",
    text: "Drafted six macros for the most likely questions. Could you take a look before Wednesday?",
    minutesAgo: 75,
  },
  {
    from: { name: "Field Notes", address: "digest@example.test" },
    subject: "This week: quiet interfaces",
    text: "Five essays on restraint in product design, and one on why defaults matter more than settings.",
    minutesAgo: 190,
  },
  {
    from: { name: "Priya Raman", address: "priya@example.test" },
    subject: "Dinner on Saturday?",
    text: "We're thinking of the little place by the river, around seven. Are you in?",
    minutesAgo: 60 * 26,
  },
  {
    from: { name: "Example Bank", address: "notices@bank.example.test" },
    subject: "Your monthly statement is ready",
    text: "Your statement for last month is available in online banking.",
    minutesAgo: 60 * 50,
  },
  {
    from: { name: "Leon Brandt", address: "leon@example.test" },
    subject: "Photos from the workshop",
    text: "Uploaded the photos from Tuesday. The whiteboard shots came out surprisingly readable.",
    minutesAgo: 60 * 72,
  },
];
export const DEMO_COUNT = DEMO.length;

export async function seedDemo(mailbox: TestMailbox) {
  await seed(mailbox, DEMO);
}
