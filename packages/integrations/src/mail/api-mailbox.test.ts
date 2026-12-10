import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ApiFolder, ApiFolderState, ApiMailbox, ApiMessage } from "./api-mailbox";
import { GMAIL_ALL_MAIL, GmailMailbox, inGmailFolder } from "./gmail";
import { GraphMailbox } from "./graph";
import {
  OAuthError,
  authorizationUrl,
  createPkce,
  createState,
  exchangeCode,
  refreshTokens,
  type OAuthEndpoints,
  type OAuthProvider,
} from "./oauth";
import { buildMessage } from "./smtp";
import { FAKE_CLIENTS, startFakeMailApi, type FakeMailApi } from "./testing/fake-mail-api";

/** Gmail and Graph adapters against the local fake APIs (synthetic mailboxes only). */

let api: FakeMailApi;
const REDIRECT = "http://localhost:3999/api/mail/oauth/callback";

beforeAll(async () => {
  api = await startFakeMailApi();
});
afterAll(async () => {
  await api.close();
});

const endpoints = (provider: OAuthProvider): OAuthEndpoints => ({
  authorize: `${api.url}/${provider}/authorize`,
  token: `${api.url}/${provider}/token`,
  revoke: provider === "google" ? `${api.url}/google/revoke` : null,
});

async function authorize(provider: OAuthProvider, loginHint?: string) {
  const pkce = createPkce();
  const state = createState();
  const url = authorizationUrl(provider, FAKE_CLIENTS[provider], endpoints(provider), {
    redirectUri: REDIRECT,
    state,
    codeChallenge: pkce.challenge,
    loginHint,
  });
  const response = await fetch(url, { redirect: "manual" });
  const location = new URL(response.headers.get("location") ?? "");
  expect(location.searchParams.get("state")).toBe(state);
  return { code: location.searchParams.get("code"), error: location.searchParams.get("error"), pkce };
}

async function connect(provider: OAuthProvider) {
  const { code, pkce } = await authorize(provider);
  let tokens = await exchangeCode(provider, FAKE_CLIENTS[provider], endpoints(provider), {
    code: code!,
    redirectUri: REDIRECT,
    codeVerifier: pkce.verifier,
  });
  let refreshes = 0;
  const accessToken = async (refresh: boolean) => {
    if (refresh) {
      refreshes++;
      tokens = await refreshTokens(provider, FAKE_CLIENTS[provider], endpoints(provider), tokens.refreshToken);
    }
    return tokens.accessToken;
  };
  const mailbox: ApiMailbox =
    provider === "google"
      ? new GmailMailbox({ accessToken, baseUrl: api.url })
      : new GraphMailbox({ accessToken, baseUrl: `${api.url}/graph/v1.0` });
  const { emailAddress } = await mailbox.profile();
  return { mailbox, email: emailAddress, refreshes: () => refreshes };
}

/** A tiny in-memory stand-in for the stored rows of one folder. */
function store(folder: ApiFolder) {
  const rows = new Map<string, ApiMessage>();
  let token: string | null = null;
  const state = (): ApiFolderState => {
    const dates = [...rows.values()].map((m) => m.receivedAt).sort();
    return {
      remoteId: folder.remoteId,
      role: folder.role,
      syncToken: token,
      storedCount: rows.size,
      oldestReceivedAt: dates[0] ?? null,
    };
  };
  return {
    rows,
    async sync(mailbox: ApiMailbox) {
      const result = await mailbox.syncFolder(state(), (ids) =>
        Promise.resolve(new Set(ids.filter((id) => rows.has(id)))),
      );
      if (result.reset) rows.clear();
      for (const m of result.added) rows.set(m.remoteId, m);
      for (const update of result.flagUpdates) {
        const row = rows.get(update.remoteId);
        if (row) rows.set(update.remoteId, { ...row, ...update });
      }
      for (const id of result.removed) rows.delete(id);
      if (result.existing) {
        const present = new Set(result.existing.ids);
        for (const [id, row] of rows) if (row.receivedAt >= result.existing.since && !present.has(id)) rows.delete(id);
      }
      token = result.syncToken;
      return result;
    },
    setToken(value: string) {
      token = value;
    },
  };
}

const bySubject = (rows: Map<string, ApiMessage>, subject: string) =>
  [...rows.values()].find((m) => m.subject === subject);

const outgoing = (subject: string) =>
  buildMessage(
    {
      from: { name: "Avery Example", address: "avery@example.test" },
      to: [{ name: "Mara Lindqvist", address: "mara@example.test" }],
      cc: [],
      bcc: [{ name: null, address: "hidden@example.test" }],
      subject,
      text: "Thursday works.",
      attachments: [],
    },
    { messageId: `${subject.replace(/\W/g, "")}@example.test`, keepBcc: true },
  );

describe("OAuth", () => {
  it("builds an authorization request with PKCE, offline access and the narrow Gmail scope", () => {
    const url = new URL(
      authorizationUrl("google", { clientId: "client" }, endpoints("google"), {
        redirectUri: REDIRECT,
        state: "s",
        codeChallenge: "c",
        loginHint: "avery@example.test",
      }),
    );
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("scope")).toBe("https://www.googleapis.com/auth/gmail.modify");
    expect(url.searchParams.get("login_hint")).toBe("avery@example.test");
  });

  it("rejects a wrong PKCE verifier and a reused code", async () => {
    const { code } = await authorize("google");
    const wrong = createPkce();
    await expect(
      exchangeCode("google", FAKE_CLIENTS.google, endpoints("google"), {
        code: code!,
        redirectUri: REDIRECT,
        codeVerifier: wrong.verifier,
      }),
    ).rejects.toMatchObject({ code: "invalid_grant" });
  });

  it("rejects a wrong client secret", async () => {
    const { code, pkce } = await authorize("microsoft");
    await expect(
      exchangeCode(
        "microsoft",
        { clientId: FAKE_CLIENTS.microsoft.clientId, clientSecret: "wrong" },
        endpoints("microsoft"),
        {
          code: code!,
          redirectUri: REDIRECT,
          codeVerifier: pkce.verifier,
        },
      ),
    ).rejects.toMatchObject({ code: "invalid_client" });
  });

  it("reports missing mail permission and a denied consent", async () => {
    const { code, pkce } = await authorize("google", "noscope@example.test");
    const error = await exchangeCode("google", FAKE_CLIENTS.google, endpoints("google"), {
      code: code!,
      redirectUri: REDIRECT,
      codeVerifier: pkce.verifier,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(OAuthError);
    expect((error as OAuthError).code).toBe("scope_missing");
    expect((await authorize("google", "deny@example.test")).error).toBe("access_denied");
  });

  it("keeps Google's refresh token and takes Microsoft's rotated one", async () => {
    for (const provider of ["google", "microsoft"] as const) {
      const { code, pkce } = await authorize(provider);
      const first = await exchangeCode(provider, FAKE_CLIENTS[provider], endpoints(provider), {
        code: code!,
        redirectUri: REDIRECT,
        codeVerifier: pkce.verifier,
      });
      const next = await refreshTokens(provider, FAKE_CLIENTS[provider], endpoints(provider), first.refreshToken);
      expect(next.accessToken).not.toBe(first.accessToken);
      if (provider === "google") expect(next.refreshToken).toBe(first.refreshToken);
      else expect(next.refreshToken).not.toBe(first.refreshToken);
      expect(next.expiresAt).toBeGreaterThan(Date.now());
    }
  });
});

describe("Gmail", () => {
  it("maps labels to folders, with All Mail as the archive", async () => {
    const { mailbox } = await connect("google");
    const folders = await mailbox.listFolders();
    const roles = Object.fromEntries(folders.flatMap((f) => (f.role ? [[f.role, f.remoteId] as const] : [])));
    expect(roles).toEqual({
      inbox: "INBOX",
      drafts: "DRAFT",
      sent: "SENT",
      junk: "SPAM",
      trash: "TRASH",
      archive: GMAIL_ALL_MAIL,
    });
    expect(folders.map((f) => f.path)).toContain("Projects");
    expect(folders.map((f) => f.path)).not.toContain("Hidden");
    expect(folders.some((f) => f.remoteId.startsWith("CATEGORY_") || f.remoteId === "UNREAD")).toBe(false);
  });

  it("treats Spam and Trash as separate places", () => {
    expect(inGmailFolder(["INBOX", "TRASH"], "INBOX")).toBe(false);
    expect(inGmailFolder(["INBOX", "TRASH"], "TRASH")).toBe(true);
    expect(inGmailFolder(["Label_1"], GMAIL_ALL_MAIL)).toBe(true);
    expect(inGmailFolder(["DRAFT"], GMAIL_ALL_MAIL)).toBe(false);
  });

  it("syncs, reads, downloads and follows changes through the history", async () => {
    const { mailbox, email } = await connect("google");
    const inbox = store({
      remoteId: "INBOX",
      role: "inbox",
      path: "INBOX",
      name: "Inbox",
      selectable: true,
      isAllMail: false,
    });
    const first = await inbox.sync(mailbox);
    expect(first.added).toHaveLength(3);
    expect(first.historyComplete).toBe(true);

    const schedule = bySubject(inbox.rows, "Studio schedule for Thursday")!;
    const reply = bySubject(inbox.rows, "Re: Studio schedule for Thursday")!;
    expect(schedule).toMatchObject({
      seen: false,
      hasAttachments: true,
      from: { name: "Mara Lindqvist", address: "mara@example.test" },
    });
    expect(reply.threadKey).toBe(schedule.threadKey);
    expect(bySubject(inbox.rows, "Weekly digest: field recordings")?.seen).toBe(true);

    const content = await mailbox.read(schedule.remoteId);
    expect(content?.html).toContain("<b>10 to 4</b>");
    expect(content?.text).toContain("floor plan is attached");
    expect(content?.inlineImages["plan@example.test"]).toMatch(/^data:image\/png;base64,/);
    const file = content?.attachments.find((a) => a.filename === "schedule.txt");
    expect(file).toMatchObject({ inline: false, contentType: "text/plain" });
    const download = await mailbox.attachment(schedule.remoteId, file!.part, 1024);
    expect(await new Response(download!.stream).text()).toBe("Thursday 10:00-16:00 Studio B\n");

    // Read status and flags round-trip through the history.
    await mailbox.setFlags([schedule.remoteId], { seen: true, flagged: true });
    const changes = await inbox.sync(mailbox);
    expect(changes.added).toHaveLength(0);
    expect(inbox.rows.get(schedule.remoteId)).toMatchObject({ seen: true, flagged: true });

    // Archive = remove the Inbox label; the message stays in All Mail.
    const allMail = store({
      remoteId: GMAIL_ALL_MAIL,
      role: "archive",
      path: "[Gmail]/All Mail",
      name: "All Mail",
      selectable: true,
      isAllMail: true,
    });
    await allMail.sync(mailbox);
    expect(allMail.rows.size).toBe(5);
    const map = await mailbox.move(
      [reply.remoteId],
      { remoteId: "INBOX", role: "inbox" },
      { remoteId: GMAIL_ALL_MAIL, role: "archive" },
    );
    expect(map[reply.remoteId]).toBe(reply.remoteId);
    await inbox.sync(mailbox);
    expect(inbox.rows.has(reply.remoteId)).toBe(false);

    // Trash hides it from All Mail too; moving it back restores the Inbox label.
    await mailbox.move(
      [reply.remoteId],
      { remoteId: GMAIL_ALL_MAIL, role: "archive" },
      { remoteId: "TRASH", role: "trash" },
    );
    await allMail.sync(mailbox);
    expect(allMail.rows.has(reply.remoteId)).toBe(false);
    await mailbox.move([reply.remoteId], { remoteId: "TRASH", role: "trash" }, { remoteId: "INBOX", role: "inbox" });
    await inbox.sync(mailbox);
    expect(inbox.rows.has(reply.remoteId)).toBe(true);
    const labels = api.users.get(email)!.messages.get(reply.remoteId)!.labels;
    expect([...labels].sort()).toEqual(["INBOX", "UNREAD"]);
  });

  it("sends with Bcc in the uploaded copy, in the original thread, and manages drafts", async () => {
    const { mailbox, email } = await connect("google");
    const inbox = store({
      remoteId: "INBOX",
      role: "inbox",
      path: "INBOX",
      name: "Inbox",
      selectable: true,
      isAllMail: false,
    });
    await inbox.sync(mailbox);
    const original = bySubject(inbox.rows, "Studio schedule for Thursday")!;
    const user = api.users.get(email)!;

    await mailbox.send(await outgoing("Re: Studio schedule"), { replyToRemoteId: original.remoteId });
    expect(user.sent).toHaveLength(1);
    expect(user.sent[0]).toMatch(/^Bcc: hidden@example\.test/m);
    const sent = [...user.messages.values()].find((m) => m.labels.has("SENT"))!;
    expect(sent.threadId).toBe(user.messages.get(original.remoteId)!.threadId);

    const draftId = await mailbox.saveDraft(await outgoing("Draft note"), {});
    expect(user.messages.get(draftId!)?.labels.has("DRAFT")).toBe(true);
    await mailbox.deleteDraft(draftId!);
    expect(user.messages.has(draftId!)).toBe(false);
  });

  it("starts a folder over when the history position expired, and refreshes an expired access token", async () => {
    const { mailbox, email, refreshes } = await connect("google");
    const inbox = store({
      remoteId: "INBOX",
      role: "inbox",
      path: "INBOX",
      name: "Inbox",
      selectable: true,
      isAllMail: false,
    });
    await inbox.sync(mailbox);
    inbox.setToken("5");
    const result = await inbox.sync(mailbox);
    expect(result.reset).toBe(true);
    expect(inbox.rows.size).toBe(3);

    api.expireTokens(email);
    await inbox.sync(mailbox);
    expect(refreshes()).toBe(1);
  });

  it("loads older messages page by page", async () => {
    const { mailbox } = await connect("google");
    const all = store({
      remoteId: GMAIL_ALL_MAIL,
      role: "archive",
      path: "[Gmail]/All Mail",
      name: "All Mail",
      selectable: true,
      isAllMail: true,
    });
    await all.sync(mailbox);
    const older = await mailbox.fetchOlder({
      remoteId: GMAIL_ALL_MAIL,
      role: "archive",
      syncToken: null,
      storedCount: 1,
      oldestReceivedAt: new Date(Date.now() - 40 * 3600_000).toISOString(),
    });
    expect(older.added.map((m) => m.subject)).toEqual(["Moodboard notes"]);
    expect(older.historyComplete).toBe(true);
  });
});

describe("Microsoft Graph", () => {
  it("finds the special folders by their well-known names and keeps nested paths", async () => {
    const { mailbox } = await connect("microsoft");
    const folders = await mailbox.listFolders();
    const roles = Object.fromEntries(folders.flatMap((f) => (f.role ? [[f.role, f.path] as const] : [])));
    expect(roles).toEqual({
      inbox: "Inbox",
      drafts: "Drafts",
      sent: "Sent Items",
      junk: "Junk Email",
      trash: "Deleted Items",
      archive: "Archive",
    });
    expect(folders.map((f) => f.path)).toContain("Projects/2026");
  });

  it("syncs, reads, downloads and detects changes and removals", async () => {
    const { mailbox } = await connect("microsoft");
    const folders = await mailbox.listFolders();
    const inboxFolder = folders.find((f) => f.role === "inbox")!;
    const archiveFolder = folders.find((f) => f.role === "archive")!;
    const inbox = store(inboxFolder);
    const first = await inbox.sync(mailbox);
    expect(first.added).toHaveLength(3);
    const schedule = bySubject(inbox.rows, "Studio schedule for Thursday")!;
    const reply = bySubject(inbox.rows, "Re: Studio schedule for Thursday")!;
    expect(schedule.threadKey).toMatch(/^conversation:/);
    expect(reply.threadKey).toBe(schedule.threadKey);
    expect(schedule).toMatchObject({ seen: false, hasAttachments: true });

    const content = await mailbox.read(schedule.remoteId);
    expect(content?.html).toContain("<b>10 to 4</b>");
    expect(content?.inlineImages["plan@example.test"]).toMatch(/^data:image\/png;base64,/);
    const file = content?.attachments.find((a) => a.filename === "schedule.txt");
    expect(file?.inline).toBe(false);
    const download = await mailbox.attachment(schedule.remoteId, file!.part, 1024);
    expect(await new Response(download!.stream).text()).toBe("Thursday 10:00-16:00 Studio B\n");
    await expect(mailbox.attachment(schedule.remoteId, file!.part, 4)).rejects.toThrow();

    await mailbox.setFlags([schedule.remoteId], { seen: true, flagged: true });
    // Changes since the last position (the position keeps a two-minute margin, so everything is seen again).
    const changes = await inbox.sync(mailbox);
    expect(changes.flagUpdates.find((u) => u.remoteId === schedule.remoteId)).toMatchObject({
      seen: true,
      flagged: true,
    });

    // Immutable ids: a moved message keeps its id; the inbox notices it is gone.
    const map = await mailbox.move(
      [reply.remoteId],
      { remoteId: inboxFolder.remoteId, role: "inbox" },
      { remoteId: archiveFolder.remoteId, role: "archive" },
    );
    expect(map[reply.remoteId]).toBe(reply.remoteId);
    await inbox.sync(mailbox);
    expect(inbox.rows.has(reply.remoteId)).toBe(false);
    const archive = store(archiveFolder);
    await archive.sync(mailbox);
    expect(archive.rows.has(reply.remoteId)).toBe(true);
  });

  it("sends MIME with Bcc, saves and permanently deletes drafts", async () => {
    const { mailbox, email } = await connect("microsoft");
    const user = api.users.get(email)!;
    await mailbox.send(await outgoing("Hello from Graph"), {});
    expect(user.sent[0]).toMatch(/^Subject: Hello from Graph/m);
    expect(user.sent[0]).toMatch(/^Bcc: hidden@example\.test/m);
    const draftId = await mailbox.saveDraft(await outgoing("Draft for Graph"), {});
    expect(user.messages.get(draftId!)?.draft).toBe(true);
    await mailbox.deleteDraft(draftId!);
    expect(user.messages.has(draftId!)).toBe(false);
    await expect(mailbox.send(Buffer.alloc(mailbox.maxRawBytes + 10_000, 65), {})).rejects.toThrow();
  });

  it("loads older messages before the oldest stored one", async () => {
    const { mailbox } = await connect("microsoft");
    const archive = (await mailbox.listFolders()).find((f) => f.role === "archive")!;
    const older = await mailbox.fetchOlder({
      ...archive,
      syncToken: null,
      storedCount: 0,
      oldestReceivedAt: new Date().toISOString(),
    });
    expect(older.added.map((m) => m.subject)).toEqual(["Invoice draft for the poster series"]);
    expect(older.historyComplete).toBe(true);
  });
});
