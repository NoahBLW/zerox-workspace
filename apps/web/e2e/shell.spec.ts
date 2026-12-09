import { expect, test } from "./support/fixtures";
import { expectNoA11yViolations } from "./axe";

test.describe("app shell", () => {
  test("opens on the inbox and is honest about what is not built yet", async ({ page }) => {
    await page.goto("/app");
    await expect(page).toHaveURL(/\/app\/inbox$/);
    await expect(page.getByRole("heading", { level: 1, name: "Inbox" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Mail isn't available yet" })).toBeVisible();
    await expect(page.getByText("Planned · Phase 3")).toBeVisible();
    await expect(page.getByText(/connects to no mail account and reads no mail/)).toBeVisible();
  });

  test("navigates with the sidebar and marks the current page", async ({ page }) => {
    await page.goto("/app/inbox");
    const nav = page.getByRole("navigation", { name: "Main navigation" });
    await nav.getByRole("link", { name: "Settings" }).click();
    await expect(page).toHaveURL(/\/app\/settings$/);
    await expect(nav.getByRole("link", { name: "Settings" })).toHaveAttribute("aria-current", "page");
    await expect(nav.getByRole("link", { name: /Inbox/ })).not.toHaveAttribute("aria-current", "page");
  });

  test("runs commands from the command palette", async ({ page }) => {
    await page.goto("/app/inbox");
    await page.keyboard.press("ControlOrMeta+k");
    const palette = page.getByRole("dialog", { name: "Command palette" });
    await expect(palette).toBeVisible();
    await page.keyboard.type("settings");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/app\/settings$/);
    await expect(palette).toBeHidden();
  });

  test("closes the command palette with Escape and toggles it with the same shortcut", async ({ page }) => {
    await page.goto("/app/inbox");
    const palette = page.getByRole("dialog", { name: "Command palette" });
    await page.keyboard.press("ControlOrMeta+k");
    await expect(palette).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(palette).toBeHidden();
    await page.getByRole("button", { name: /^Search…/ }).click();
    await expect(palette).toBeVisible();
    await page.keyboard.press("ControlOrMeta+k");
    await expect(palette).toBeHidden();
  });

  test("supports two-key navigation shortcuts", async ({ page }) => {
    await page.goto("/app/inbox");
    await page.keyboard.press("g");
    await page.keyboard.press("c");
    await expect(page).toHaveURL(/\/app\/chat$/);
    await page.keyboard.press("g");
    await page.keyboard.press("s");
    await expect(page).toHaveURL(/\/app\/settings$/);
  });

  test("shows the keyboard shortcut reference", async ({ page }) => {
    await page.goto("/app/inbox");
    await page.keyboard.press("?");
    const dialog = page.getByRole("dialog", { name: "Keyboard Shortcuts" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("Open command palette")).toBeVisible();
    await expectNoA11yViolations(page);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("hides and shows the sidebar and remembers the choice", async ({ page }) => {
    await page.goto("/app/inbox");
    const html = page.locator("html");
    const nav = page.getByRole("navigation", { name: "Main navigation" });
    await page.getByRole("button", { name: "Hide Sidebar" }).click();
    await expect(html).toHaveAttribute("data-sidebar", "collapsed");
    await expect(nav).toBeHidden();
    await page.reload();
    await expect(html).toHaveAttribute("data-sidebar", "collapsed");
    await expect(nav).toBeHidden();
    // Ctrl+Shift+S on Windows/Linux (⌃⌘S on macOS).
    await page.keyboard.press("Control+Shift+S");
    await expect(html).not.toHaveAttribute("data-sidebar", "collapsed");
    await expect(nav).toBeVisible();
  });

  test("resizes the sidebar from the keyboard", async ({ page }) => {
    await page.goto("/app/inbox");
    const handle = page.getByRole("separator", { name: "Resize sidebar" });
    await handle.focus();
    await expect(handle).toHaveAttribute("aria-valuenow", "240");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(handle).toHaveAttribute("aria-valuenow", "272");
    await page.keyboard.press("End");
    await expect(handle).toHaveAttribute("aria-valuenow", "320");
    await page.reload();
    await expect(page.getByRole("separator", { name: "Resize sidebar" })).toHaveAttribute("aria-valuenow", "320");
  });

  test("shows only the current platform's shortcut glyphs", async ({ page }) => {
    await page.goto("/app/inbox");
    const search = page.getByRole("button", { name: /^Search…/ });
    await expect(search.locator('[data-kbd-platform="other"]')).toBeVisible();
    await expect(search.locator('[data-kbd-platform="mac"]')).toBeHidden();
    await expect(search).toHaveAccessibleName(/Control K/);
  });

  test("shows ⌘ glyphs on Apple platforms", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "userAgentData", { get: () => ({ platform: "macOS" }) });
      Object.defineProperty(navigator, "platform", { get: () => "MacIntel" });
    });
    await page.goto("/app/inbox");
    const search = page.getByRole("button", { name: /^Search…/ });
    await expect(search.locator('[data-kbd-platform="mac"]')).toBeVisible();
    await expect(search.locator('[data-kbd-platform="other"]')).toBeHidden();
    await expect(search).toHaveAccessibleName(/Command K/);
  });

  test("offers a skip link as the first focus stop", async ({ page }) => {
    await page.goto("/app/inbox");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  });

  for (const path of ["/app/inbox", "/app/settings"]) {
    for (const colorScheme of ["light", "dark"] as const) {
      test(`has no accessibility violations on ${path} (${colorScheme})`, async ({ page }) => {
        await page.emulateMedia({ colorScheme });
        await page.goto(path);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expectNoA11yViolations(page);
      });
    }
  }

  test("has no accessibility violations with the command palette open", async ({ page }) => {
    await page.goto("/app/inbox");
    await page.keyboard.press("ControlOrMeta+k");
    await expect(page.getByRole("dialog", { name: "Command palette" })).toBeVisible();
    await expectNoA11yViolations(page);
  });
});
