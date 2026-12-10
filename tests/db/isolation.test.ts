/**
 * Tenant isolation, tested with real accounts against the local database.
 * Each test signs in as one person and tries to read or change another
 * person's data through the public Data API — exactly what an attacker with a
 * valid account could attempt. Every attempt must fail.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EXPORTED_TABLES } from "../../apps/web/src/lib/export-tables";
import { admin, anonymous, createAccount, deleteAccount, stack, type TestAccount } from "./local-stack";

let alice: TestAccount;
let bob: TestAccount;

beforeAll(async () => {
  alice = await createAccount("alice");
  bob = await createAccount("bob");
  await admin().from("profiles").update({ display_name: "Bob Example", workspace_name: "Bob's Lab" }).eq("id", bob.id);
});

afterAll(async () => {
  await deleteAccount(alice);
  await deleteAccount(bob);
});

describe("profiles", () => {
  it("are created automatically with each account", async () => {
    const { data, error } = await alice.client.from("profiles").select("id, theme, accent").single();
    expect(error).toBeNull();
    expect(data).toMatchObject({ id: alice.id, theme: "system", accent: "blue" });
  });

  it("show each person only their own row", async () => {
    const { data, error } = await alice.client.from("profiles").select("id");
    expect(error).toBeNull();
    expect(data).toEqual([{ id: alice.id }]);
  });

  it("hide another person's row even when asked for it by id", async () => {
    const { data, error } = await alice.client.from("profiles").select("*").eq("id", bob.id);
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });

  it("cannot be changed by another person", async () => {
    const { data } = await alice.client
      .from("profiles")
      .update({ display_name: "Taken over" })
      .eq("id", bob.id)
      .select();
    expect(data ?? []).toEqual([]);
    const { data: bobsRow } = await admin().from("profiles").select("display_name").eq("id", bob.id).single();
    expect(bobsRow?.display_name).toBe("Bob Example");
  });

  it("cannot be inserted or deleted by users", async () => {
    const insert = await alice.client.from("profiles").insert({ id: bob.id });
    expect(insert.error?.code).toBe("42501");
    const remove = await alice.client.from("profiles").delete().eq("id", alice.id);
    expect(remove.error?.code).toBe("42501");
  });

  it("do not let users change their id or timestamps", async () => {
    const changeId = await alice.client.from("profiles").update({ id: bob.id }).eq("id", alice.id);
    expect(changeId.error?.code).toBe("42501");
    const changeCreated = await alice.client
      .from("profiles")
      .update({ created_at: "2000-01-01T00:00:00Z" })
      .eq("id", alice.id);
    expect(changeCreated.error?.code).toBe("42501");
  });

  it("reject values outside the allowed set", async () => {
    const { error } = await alice.client.from("profiles").update({ theme: "neon" }).eq("id", alice.id);
    expect(error?.code).toBe("23514");
  });

  it("are invisible to signed-out visitors", async () => {
    const { data, error } = await anonymous().from("profiles").select("*");
    expect(data ?? []).toEqual([]);
    expect(error?.code).toBe("42501");
  });
});

describe("rate limits", () => {
  it("block an action after its limit and count per person", async () => {
    const results: boolean[] = [];
    for (let i = 0; i < 4; i++) {
      const { data } = await alice.client.rpc("consume_rate_limit", {
        p_action: "test:isolation",
        p_limit: 3,
        p_window_seconds: 60,
      });
      results.push(Boolean(data));
    }
    expect(results).toEqual([true, true, true, false]);

    // Bob's budget for the same action is untouched.
    const { data: bobAllowed } = await bob.client.rpc("consume_rate_limit", {
      p_action: "test:isolation",
      p_limit: 3,
      p_window_seconds: 60,
    });
    expect(bobAllowed).toBe(true);
  });

  it("cannot be used by signed-out visitors", async () => {
    const { error } = await anonymous().rpc("consume_rate_limit", {
      p_action: "test:isolation",
      p_limit: 3,
      p_window_seconds: 60,
    });
    expect(error).not.toBeNull();
  });
});

describe("account deletion", () => {
  it("removes the profile together with the account", async () => {
    const carol = await createAccount("carol");
    await deleteAccount(carol);
    const { data } = await admin().from("profiles").select("id").eq("id", carol.id);
    expect(data).toEqual([]);
  });
});

describe("data export coverage", () => {
  it("includes every table exposed through the Data API", async () => {
    // PostgREST describes every exposed table in its OpenAPI document.
    const response = await fetch(`${stack().API_URL}/rest/v1/`, {
      headers: { apikey: stack().SECRET_KEY, Authorization: `Bearer ${stack().SECRET_KEY}` },
    });
    const openApi = (await response.json()) as { definitions?: Record<string, unknown> };
    const tables = Object.keys(openApi.definitions ?? {}).sort();
    expect(tables.length).toBeGreaterThan(0);
    expect(tables).toEqual([...EXPORTED_TABLES].sort());
  });
});

describe("mail data", () => {
  let aliceAccountId: string;
  let aliceFolderId: string;

  beforeAll(async () => {
    const { data: account, error } = await alice.client
      .from("mail_accounts")
      .insert({ provider: "imap", email_address: "alice@example.test", imap_host: "imap.example.test", imap_port: 993 })
      .select("id")
      .single();
    if (error || !account) throw error ?? new Error("no account");
    aliceAccountId = account.id;
    const { data: folder } = await alice.client
      .from("mail_folders")
      .insert({ account_id: aliceAccountId, path: "INBOX", name: "Inbox", role: "inbox" })
      .select("id")
      .single();
    aliceFolderId = folder!.id;
    await alice.client.from("mail_messages").insert({
      account_id: aliceAccountId,
      folder_id: aliceFolderId,
      uid: 1,
      subject: "Synthetic test message",
      received_at: new Date().toISOString(),
    });
    await alice.client.rpc("mail_credentials_set", { p_account_id: aliceAccountId, p_payload: "v1:encrypted-test" });
  });

  it("hides accounts, folders and messages from other people", async () => {
    for (const table of ["mail_accounts", "mail_folders", "mail_messages"] as const) {
      const { data, error } = await bob.client.from(table).select("id");
      expect(error, table).toBeNull();
      expect(data, table).toEqual([]);
    }
  });

  it("prevents attaching data to another person's account or folder", async () => {
    const folder = await bob.client
      .from("mail_folders")
      .insert({ account_id: aliceAccountId, path: "Evil", name: "Evil" });
    expect(folder.error?.code).toBe("23503");
    const message = await bob.client.from("mail_messages").insert({
      account_id: aliceAccountId,
      folder_id: aliceFolderId,
      uid: 99,
      received_at: new Date().toISOString(),
    });
    expect(message.error?.code).toBe("23503");
  });

  it("prevents changing or deleting another person's mail", async () => {
    const { data: updated } = await bob.client
      .from("mail_messages")
      .update({ is_seen: true })
      .eq("account_id", aliceAccountId)
      .select();
    expect(updated ?? []).toEqual([]);
    const { data: deleted } = await bob.client.from("mail_accounts").delete().eq("id", aliceAccountId).select();
    expect(deleted ?? []).toEqual([]);
    const { data: still } = await admin().from("mail_accounts").select("id").eq("id", aliceAccountId);
    expect(still).toHaveLength(1);
  });

  it("runs the sync helpers only on the caller's own rows", async () => {
    const flags = await bob.client.rpc("mail_apply_flags", {
      p_folder_id: aliceFolderId,
      p_flags: [{ uid: 1, seen: true, flagged: true, answered: false, draft: false }],
    });
    expect(flags.data).toBe(0);
    const prune = await bob.client.rpc("mail_prune_folder", {
      p_folder_id: aliceFolderId,
      p_min_uid: 1,
      p_max_uid: 100,
      p_existing: [],
    });
    expect(prune.data).toBe(0);
    const { data: counts } = await bob.client.rpc("mail_folder_counts");
    expect(counts).toEqual([]);
    const { data: still } = await admin().from("mail_messages").select("is_seen").eq("folder_id", aliceFolderId);
    expect(still).toEqual([{ is_seen: false }]);

    const { data: own } = await alice.client.rpc("mail_folder_counts");
    expect(own).toEqual([{ folder_id: aliceFolderId, unread: 1, total: 1 }]);
    const anon = await anonymous().rpc("mail_folder_counts");
    expect(anon.error).not.toBeNull();
  });

  it("keeps provider-API accounts (OAuth) to their own rows and to one message identity", async () => {
    const { data: account, error } = await alice.client
      .from("mail_accounts")
      .insert({ provider: "gmail", auth_method: "oauth", email_address: "alice.oauth@example.test", saves_sent: true })
      .select("id")
      .single();
    expect(error).toBeNull();
    // OAuth sign-in exists only for Gmail and Outlook.
    const imapOauth = await alice.client
      .from("mail_accounts")
      .insert({ provider: "imap", auth_method: "oauth", email_address: "alice.other@example.test" });
    expect(imapOauth.error?.code).toBe("23514");

    const { data: folder } = await alice.client
      .from("mail_folders")
      .insert({ account_id: account!.id, path: "INBOX", name: "Inbox", role: "inbox", remote_id: "INBOX" })
      .select("id")
      .single();
    const message = (fields: { uid?: number; remote_id?: string }) =>
      alice.client.from("mail_messages").insert({
        account_id: account!.id,
        folder_id: folder!.id,
        received_at: new Date().toISOString(),
        ...fields,
      });
    expect((await message({ remote_id: "m-1" })).error).toBeNull();
    expect((await message({ remote_id: "m-1" })).error?.code).toBe("23505");
    expect((await message({})).error?.code).toBe("23514");
    expect((await message({ uid: 7, remote_id: "m-2" })).error?.code).toBe("23514");

    const flags = await bob.client.rpc("mail_apply_remote_flags", {
      p_folder_id: folder!.id,
      p_flags: [{ remoteId: "m-1", seen: true, flagged: true, draft: false }],
    });
    expect(flags.data).toBe(0);
    const prune = await bob.client.rpc("mail_prune_remote", {
      p_folder_id: folder!.id,
      p_since: "2000-01-01T00:00:00Z",
      p_existing: [],
    });
    expect(prune.data).toBe(0);
    const { data: still } = await admin().from("mail_messages").select("is_seen").eq("folder_id", folder!.id);
    expect(still).toEqual([{ is_seen: false }]);

    const own = await alice.client.rpc("mail_apply_remote_flags", {
      p_folder_id: folder!.id,
      p_flags: [{ remoteId: "m-1", seen: true, flagged: false, draft: false }],
    });
    expect(own.data).toBe(1);
    const pruned = await alice.client.rpc("mail_prune_remote", {
      p_folder_id: folder!.id,
      p_since: "2000-01-01T00:00:00Z",
      p_existing: [],
    });
    expect(pruned.data).toBe(1);
    const anon = await anonymous().rpc("mail_prune_remote", {
      p_folder_id: folder!.id,
      p_since: "2000-01-01T00:00:00Z",
      p_existing: [],
    });
    expect(anon.error).not.toBeNull();
    await alice.client.from("mail_accounts").delete().eq("id", account!.id);
  });

  it("keeps owners from rewriting ownership or ids", async () => {
    const owner = await alice.client
      .from("mail_accounts")
      .update({ user_id: bob.id } as never)
      .eq("id", aliceAccountId);
    expect(owner.error?.code).toBe("42501");
  });

  it("gives credentials only to the owner, and only encrypted", async () => {
    const { data: own } = await alice.client.rpc("mail_credentials_get", { p_account_id: aliceAccountId });
    expect(own).toBe("v1:encrypted-test");
    const { data: foreign } = await bob.client.rpc("mail_credentials_get", { p_account_id: aliceAccountId });
    expect(foreign).toBeNull();
    const overwrite = await bob.client.rpc("mail_credentials_set", { p_account_id: aliceAccountId, p_payload: "v1:x" });
    expect(overwrite.error?.code).toBe("42501");
    const { data: unchanged } = await alice.client.rpc("mail_credentials_get", { p_account_id: aliceAccountId });
    expect(unchanged).toBe("v1:encrypted-test");
  });

  it("is invisible to signed-out visitors, and credentials are not reachable through the Data API", async () => {
    const { data } = await anonymous().from("mail_messages").select("id");
    expect(data ?? []).toEqual([]);
    const rpc = await anonymous().rpc("mail_credentials_get", { p_account_id: aliceAccountId });
    expect(rpc.error).not.toBeNull();
    const direct = await alice.client
      .schema("private" as never)
      .from("mail_credentials")
      .select("*");
    expect(direct.error).not.toBeNull();
  });

  it("removes folders, messages and credentials together with the account", async () => {
    await alice.client.from("mail_accounts").delete().eq("id", aliceAccountId);
    const { data: messages } = await admin().from("mail_messages").select("id").eq("account_id", aliceAccountId);
    const { data: folders } = await admin().from("mail_folders").select("id").eq("account_id", aliceAccountId);
    expect(messages).toEqual([]);
    expect(folders).toEqual([]);
    const { data: credentials } = await alice.client.rpc("mail_credentials_get", { p_account_id: aliceAccountId });
    expect(credentials).toBeNull();
  });
});
