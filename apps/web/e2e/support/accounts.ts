import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { admin } from "../../../../tests/db/local-stack";

/**
 * Synthetic test accounts in the LOCAL Supabase stack. Addresses use the
 * reserved `.test` domain; everything is deleted after each test.
 */
export interface Account {
  id: string;
  email: string;
  password: string;
}

export function syntheticEmail(label: string): string {
  return `e2e-${label}-${randomUUID().slice(0, 8)}@example.test`;
}

export async function createAccount(label: string, { onboarded = true } = {}): Promise<Account> {
  const email = syntheticEmail(label);
  const password = `pw-${randomUUID()}`;
  const { data, error } = await admin().auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) throw error ?? new Error("createUser returned no user");
  if (onboarded) {
    await admin()
      .from("profiles")
      .update({ onboarding_completed_at: new Date().toISOString(), workspace_name: "Example Lab" })
      .eq("id", data.user.id);
  }
  return { id: data.user.id, email, password };
}

export async function removeAccount(account: Pick<Account, "id"> | undefined) {
  if (account) await admin().auth.admin.deleteUser(account.id);
}

export async function removeAccountByEmail(email: string) {
  const { data } = await admin().auth.admin.listUsers({ perPage: 1000 });
  const user = data.users.find((u) => u.email === email);
  if (user) await admin().auth.admin.deleteUser(user.id);
}

export async function signIn(page: Page, account: Pick<Account, "email" | "password">, path = "/sign-in") {
  await page.goto(path);
  await page.getByLabel("Email").fill(account.email);
  await page.getByLabel("Password", { exact: true }).fill(account.password);
  await page.getByRole("button", { name: "Sign In" }).click();
  await expect(page).toHaveURL(/\/app\//);
}

/** Waits for an e-mail to the address in the local Mailpit inbox and returns the first link to Supabase Auth. */
export async function emailLink(to: string): Promise<string> {
  const mailpit = "http://127.0.0.1:54324/api/v1";
  for (let attempt = 0; attempt < 40; attempt++) {
    const search = (await (await fetch(`${mailpit}/search?query=${encodeURIComponent(`to:"${to}"`)}`)).json()) as {
      messages: { ID: string }[];
    };
    const latest = search.messages[0];
    if (latest) {
      const message = (await (await fetch(`${mailpit}/message/${latest.ID}`)).json()) as { HTML: string; Text: string };
      const link = /https?:\/\/[^\s"'<>]+\/auth\/v1\/verify[^\s"'<>]+/.exec(message.HTML || message.Text)?.[0];
      if (link) return link.replaceAll("&amp;", "&");
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`No e-mail with a confirmation link arrived for ${to}`);
}
