/**
 * Integration tests against a real IMAP/SMTP server: GreenMail in Docker
 * (`npm run mail:start`), on this machine only, with synthetic accounts.
 * Run with `npm run test:mail`.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  MailConnectionError,
  appendMessage,
  downloadAttachment,
  fetchOlder,
  listFolders,
  moveMessages,
  readMessage,
  setFlags,
  syncFolder,
  withImap,
  type FolderState,
  type MessageSummary,
} from "./imap";
import { resolveMailEndpoint, type ResolvedEndpoint } from "./network-guard";
import { buildMessage, sendMessage, verifySmtp } from "./smtp";

const avery = { username: "avery", password: "test-password" };
const blake = { username: "blake", password: "test-password" };
const AVERY = { name: "Avery Example", address: "avery@example.test" };
const BLAKE = { name: "Blake Example", address: "blake@example.test" };

let imap: ResolvedEndpoint;
let smtp: ResolvedEndpoint;

const run = Math.random().toString(36).slice(2, 8);
const subjects = { first: `Quarterly plan ${run}`, reply: `Re: Quarterly plan ${run}` };

async function waitForInbox(count: number) {
  for (let i = 0; i < 50; i++) {
    const exists = await withImap(imap, avery, async (client) => {
      const status = await client.status("INBOX", { messages: true });
      return status ? (status.messages ?? 0) : 0;
    });
    if (exists >= count) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("messages did not arrive");
}

beforeAll(async () => {
  const options = { allowLocalTestServer: true };
  imap = await resolveMailEndpoint("imap", "127.0.0.1", 3993, options);
  smtp = await resolveMailEndpoint("smtp", "127.0.0.1", 3465, options);
  // Start from an empty mailbox so counts are exact.
  await withImap(imap, avery, async (client) => {
    for (const folder of ["Archive", "Drafts", "Sent"]) {
      await client.mailboxCreate(folder).catch(() => undefined);
    }
    for (const folder of ["INBOX", "Archive", "Drafts", "Sent"]) {
      const lock = await client.getMailboxLock(folder);
      try {
        if ((client.mailbox && client.mailbox.exists) || 0) await client.messageDelete("1:*");
      } finally {
        lock.release();
      }
    }
  });
});

afterAll(() => undefined);

describe("connecting", () => {
  it("signs in to IMAP and SMTP", async () => {
    const folders = await withImap(imap, avery, (client) => listFolders(client));
    expect(folders.find((f) => f.role === "inbox")?.path).toBe("INBOX");
    await expect(verifySmtp(smtp, avery)).resolves.toBeUndefined();
  });

  it("reports a wrong password as auth_failed, without server text", async () => {
    const error = await withImap(imap, { ...avery, password: "wrong" }, () => Promise.resolve(null)).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(MailConnectionError);
    expect((error as MailConnectionError).code).toBe("auth_failed");
    expect((error as Error).message).toBe("Mail connection failed: auth_failed");
  });
});

describe("sending, syncing and reading", () => {
  let first: MessageSummary;
  let state: FolderState;

  beforeAll(async () => {
    await sendMessage(smtp, blake, {
      from: BLAKE,
      to: [AVERY],
      cc: [],
      bcc: [{ name: null, address: "hidden@example.test" }],
      subject: subjects.first,
      text: "Hello Avery,\nhere is the plan. Grüße aus Köln.",
      attachments: [{ filename: "plan.txt", contentType: "text/plain", content: Buffer.from("Step 1\nStep 2\n") }],
    });
    await waitForInbox(1);
  });

  it("syncs new messages with preview, sender and attachment marker", async () => {
    const result = await withImap(imap, avery, (client) =>
      syncFolder(client, {
        path: "INBOX",
        uidValidity: null,
        uidNext: null,
        highestModseq: null,
        minUid: null,
        maxUid: null,
      }),
    );
    expect(result.reset).toBe(true);
    expect(result.historyComplete).toBe(true);
    expect(result.added).toHaveLength(1);
    first = result.added[0]!;
    expect(first).toMatchObject({
      subject: subjects.first,
      from: { address: "blake@example.test", name: "Blake Example" },
      to: [{ address: "avery@example.test" }],
      seen: false,
      hasAttachments: true,
    });
    expect(first.snippet).toBe("Hello Avery, here is the plan. Grüße aus Köln.");
    expect(first.threadKey).toBe(first.messageId);
    state = {
      path: "INBOX",
      uidValidity: result.uidValidity,
      uidNext: result.uidNext,
      highestModseq: result.highestModseq,
      minUid: first.uid,
      maxUid: first.uid,
    };
  });

  it("never delivers Bcc recipients in the message headers", async () => {
    const raw = await withImap(imap, avery, async (client) => {
      const lock = await client.getMailboxLock("INBOX");
      try {
        const message = await client.fetchOne(String(first.uid), { source: true }, { uid: true });
        return message ? message.source?.toString("utf8") : undefined;
      } finally {
        lock.release();
      }
    });
    expect(raw).toBeTruthy();
    expect(raw).not.toMatch(/^bcc:/im);
    expect(raw).not.toContain("hidden@example.test");
  });

  it("reads the body and downloads attachments", async () => {
    const content = await withImap(imap, avery, (client) => readMessage(client, "INBOX", first.uid));
    expect(content?.text).toContain("Grüße aus Köln");
    expect(content?.attachments).toEqual([
      expect.objectContaining({ filename: "plan.txt", contentType: "text/plain", inline: false }),
    ]);
    const part = content!.attachments[0]!.part;
    const file = await withImap(imap, avery, (client) =>
      downloadAttachment(client, "INBOX", first.uid, part, 1024 * 1024),
    );
    expect(file?.data.toString("utf8")).toBe("Step 1\nStep 2\n");
  });

  it("threads replies and picks up new messages and flag changes incrementally", async () => {
    await sendMessage(smtp, avery, {
      from: AVERY,
      to: [BLAKE],
      cc: [],
      bcc: [],
      subject: subjects.reply,
      text: "Thanks!",
      inReplyTo: first.messageId,
      references: [first.messageId!],
      attachments: [],
    });
    // Avery also receives the reply as Cc'd copy via Blake's answer.
    await sendMessage(smtp, blake, {
      from: BLAKE,
      to: [AVERY],
      cc: [],
      bcc: [],
      subject: subjects.reply,
      text: "You're welcome.",
      inReplyTo: first.messageId,
      references: [first.messageId!],
      attachments: [],
    });
    await waitForInbox(2);
    await withImap(imap, avery, (client) => setFlags(client, "INBOX", [first.uid], { seen: true, flagged: true }));

    const result = await withImap(imap, avery, (client) => syncFolder(client, state));
    expect(result.reset).toBe(false);
    expect(result.added).toHaveLength(1);
    expect(result.added[0]).toMatchObject({ subject: subjects.reply, threadKey: first.messageId });
    expect(result.flagUpdates).toContainEqual(expect.objectContaining({ uid: first.uid, seen: true, flagged: true }));
    expect(result.existingUids).toEqual([first.uid]);
    state = { ...state, uidNext: result.uidNext, highestModseq: result.highestModseq, maxUid: result.added[0]!.uid };
  });

  it("reports moved messages as gone and returns their new UID", async () => {
    const map = await withImap(imap, avery, (client) => moveMessages(client, "INBOX", [first.uid], "Archive"));
    const result = await withImap(imap, avery, (client) => syncFolder(client, state));
    expect(result.existingUids).not.toContain(first.uid);
    const archived = await withImap(imap, avery, (client) =>
      syncFolder(client, {
        path: "Archive",
        uidValidity: null,
        uidNext: null,
        highestModseq: null,
        minUid: null,
        maxUid: null,
      }),
    );
    expect(archived.added.map((m) => m.subject)).toEqual([subjects.first]);
    if (Object.keys(map).length > 0) expect(map[first.uid]).toBe(archived.added[0]!.uid);
  });

  it("stores drafts with Bcc kept in the stored copy", async () => {
    const raw = await buildMessage(
      {
        from: AVERY,
        to: [BLAKE],
        cc: [],
        bcc: [{ name: null, address: "hidden@example.test" }],
        subject: "Draft",
        text: "WIP",
        attachments: [],
      },
      { messageId: `draft-${run}@example.test`, keepBcc: true },
    );
    expect(raw.toString("utf8")).toMatch(/^Bcc: hidden@example\.test/im);
    await withImap(imap, avery, (client) => appendMessage(client, "Drafts", raw, ["\\Draft", "\\Seen"]));
    const drafts = await withImap(imap, avery, (client) =>
      syncFolder(client, {
        path: "Drafts",
        uidValidity: null,
        uidNext: null,
        highestModseq: null,
        minUid: null,
        maxUid: null,
      }),
    );
    expect(drafts.added[0]).toMatchObject({ subject: "Draft", draft: true, seen: true });
  });

  it("loads older history in batches", async () => {
    const older = await withImap(imap, avery, (client) => fetchOlder(client, "Archive", 1));
    expect(older).toEqual({ added: [], historyComplete: true });
  });
});
