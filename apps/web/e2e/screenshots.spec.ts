import { fileURLToPath } from "node:url";
import { expect, test as publicTest, type Page } from "@playwright/test";
import { createAccount, removeAccount } from "./support/accounts";
import { test } from "./support/fixtures";

/**
 * Regenerates the README screenshots. Only the app's own UI is captured —
 * no accounts are connected and no personal data exists in this build.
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
      await page.goto("/app/inbox");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await settle(page);
      await page.screenshot({ path: out(`inbox-${colorScheme}`) });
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
