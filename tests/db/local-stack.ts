import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../packages/types/src/database";

/**
 * Helpers for tests against the LOCAL Supabase stack (`npm run db:start`).
 * They refuse to run against anything but 127.0.0.1/localhost, so a misplaced
 * environment can never point them at a hosted project.
 */
interface Status {
  API_URL: string;
  PUBLISHABLE_KEY: string;
  SECRET_KEY: string;
}

function localStatus(): Status {
  let raw: string;
  try {
    raw = execFileSync("supabase", ["status", "--output", "json"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    throw new Error("Local Supabase is not running. Start it with `npm run db:start`.");
  }
  const status = JSON.parse(raw) as Status;
  if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(status.API_URL)) {
    throw new Error(`Refusing to run database tests against ${status.API_URL}`);
  }
  return status;
}

const options = { auth: { persistSession: false, autoRefreshToken: false } } as const;

// Resolved on first use, so test files that only import these helpers still load without a stack.
let cache: { status: Status; admin: SupabaseClient<Database>; anonymous: SupabaseClient<Database> } | undefined;

function resolved() {
  if (!cache) {
    const status = localStatus();
    cache = {
      status,
      admin: createClient<Database>(status.API_URL, status.SECRET_KEY, options),
      anonymous: createClient<Database>(status.API_URL, status.PUBLISHABLE_KEY, options),
    };
  }
  return cache;
}

export const stack = (): Status => resolved().status;
/** Bypasses Row Level Security — for arranging test data only, never for assertions about access. */
export const admin = (): SupabaseClient<Database> => resolved().admin;
export const anonymous = (): SupabaseClient<Database> => resolved().anonymous;

export interface TestAccount {
  id: string;
  email: string;
  password: string;
  client: SupabaseClient<Database>;
}

/** Creates a confirmed account with synthetic data and returns a client signed in as it. */
export async function createAccount(label: string): Promise<TestAccount> {
  const email = `${label}-${randomUUID().slice(0, 8)}@example.test`;
  const password = `pw-${randomUUID()}`;
  const { data, error } = await admin().auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) throw error ?? new Error("createUser returned no user");
  const client = createClient<Database>(stack().API_URL, stack().PUBLISHABLE_KEY, options);
  const { error: signInError } = await client.auth.signInWithPassword({ email, password });
  if (signInError) throw signInError;
  return { id: data.user.id, email, password, client };
}

export async function deleteAccount(account: TestAccount | undefined) {
  if (account) await admin().auth.admin.deleteUser(account.id);
}
