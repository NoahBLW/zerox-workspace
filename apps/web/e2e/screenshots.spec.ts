import { fileURLToPath } from "node:url";
import { expect, test as publicTest, type Page } from "@playwright/test";
import { createAccount, removeAccount } from "./support/accounts";
import { test } from "./support/fixtures";
import { DEMO_COUNT, createMailbox, seedDemo } from "./support/mail-server";
import { connectAccount } from "./support/mail-ui";

/**
 * Regenerates the README screenshots. Only synthetic data appears: invented
 * people at reserved `.test` addresses on the local GreenMail test server.
 */
const out = (name: string) => fileURLToPath(new URL(`../../../docs/screenshots/${name}.png`, import.meta.url));

async function settle(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(250);
}

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`${colorScheme} appearance`, () => {
    test.use({ colorScheme });

    test("inbox", async ({ page }) => {
      const mailbox = await createMailbox("shot");
      await seedDemo(mailbox);
      const dialog = await connectAccount(page, mailbox);
      await expect(dialog).toBeHidden();
      const list = page.getByRole("listbox", { name: "All Inboxes" });
      await expect(list.getByRole("option")).toHaveCount(DEMO_COUNT, { timeout: 20_000 });
      await list.getByRole("option", { name: /Launch checklist/ }).click();
      await expect(page.getByRole("heading", { level: 2, name: "Launch checklist" })).toBeVisible();
      await page.getByRole("button", { name: "Dismiss" }).click();
      await settle(page);
      await page.screenshot({ path: out(`inbox-${colorScheme}`) });

      await page.getByRole("button", { name: "Reply", exact: true }).click();
      const composer = page.getByRole("dialog", { name: "Re: Launch checklist" });
      await composer
        .getByLabel("Message", { exact: true })
        .pressSequentially("Looks complete to me. I'll send the support macros tonight.");
      await settle(page);
      await page.screenshot({ path: out(`compose-${colorScheme}`) });
    });

    test("add account", async ({ page }) => {
      await page.goto("/app/inbox");
      await page.getByRole("button", { name: "Add Mail Account" }).click();
      const dialog = page.getByRole("dialog", { name: "Add Mail Account" });
      await expect(dialog.getByRole("link", { name: "Continue with Google" })).toBeVisible();
      await settle(page);
      await page.screenshot({ path: out(`add-account-${colorScheme}`) });
    });

    test("settings", async ({ page }) => {
      await page.goto("/app/settings");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await settle(page);
      await page.screenshot({ path: out(`settings-${colorScheme}`), fullPage: true });
    });

    test("command palette", async ({ page }) => {
      await page.goto("/app/inbox");
      await page.keyboard.press("ControlOrMeta+k");
      await expect(page.getByRole("dialog", { name: "Command palette" })).toBeVisible();
      await settle(page);
      await page.screenshot({ path: out(`command-palette-${colorScheme}`) });
    });
  });
}

for (const colorScheme of ["light", "dark"] as const) {
  publicTest.describe(`${colorScheme} appearance, signed out`, () => {
    publicTest.use({ colorScheme });

    publicTest("landing", async ({ page }) => {
      await page.goto("/");
      await settle(page);
      await page.screenshot({ path: out(`landing-${colorScheme}`) });
    });

    publicTest("sign in", async ({ page }) => {
      await page.goto("/sign-in");
      await settle(page);
      await page.screenshot({ path: out(`sign-in-${colorScheme}`) });
    });

    publicTest("setup", async ({ page }) => {
      const account = await createAccount("shot", { onboarded: false });
      try {
        await page.goto("/sign-in");
        await page.getByLabel("Email").fill(account.email);
        await page.getByLabel("Password", { exact: true }).fill(account.password);
        await page.getByRole("button", { name: "Sign In" }).click();
        await expect(page).toHaveURL(/\/setup$/);
        await settle(page);
        await page.screenshot({ path: out(`setup-${colorScheme}`) });
      } finally {
        await removeAccount(account);
      }
    });
  });
}
