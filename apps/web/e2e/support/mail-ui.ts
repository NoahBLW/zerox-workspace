import { expect, type Page } from "@playwright/test";
import type { TestMailbox } from "./mail-server";

/** Connects a GreenMail test mailbox through the real account assistant. */
export async function connectAccount(page: Page, mailbox: TestMailbox, password = mailbox.password) {
  await page.goto("/app/inbox");
  await page.getByRole("button", { name: "Add Mail Account" }).click();
  const dialog = page.getByRole("dialog", { name: "Add Mail Account" });
  await dialog.getByLabel("Email Address").fill(mailbox.email);
  await dialog.getByRole("button", { name: "Continue" }).click();
  await expect(dialog.getByText(/publish its mail settings/)).toBeVisible();
  await dialog.getByLabel("Incoming Mail Server (IMAP)").fill("127.0.0.1");
  await dialog.getByLabel("IMAP Port").fill("3993");
  await dialog.getByLabel("Outgoing Mail Server (SMTP)").fill("127.0.0.1");
  await dialog.getByLabel("SMTP Port").fill("3465");
  await dialog.getByLabel("Password", { exact: true }).fill(password);
  await dialog.getByRole("button", { name: "Connect Account" }).click();
  return dialog;
}
