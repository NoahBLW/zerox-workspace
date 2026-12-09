import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";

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

    test("landing", async ({ page }) => {
      await page.goto("/");
      await settle(page);
      await page.screenshot({ path: out(`landing-${colorScheme}`) });
    });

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
      await page.screenshot({ path: out(`settings-${colorScheme}`) });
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
