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
