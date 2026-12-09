import { expect, test } from "./support/fixtures";

test.describe("settings", () => {
  test("follows the system appearance by default", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/app/settings");
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await expect(page.getByRole("radio", { name: "System" })).toBeChecked();
    await page.emulateMedia({ colorScheme: "light" });
    await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
  });

  test("overrides the appearance and keeps it after a reload", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/app/settings");
    await page.getByRole("radio", { name: "Dark" }).click();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await page.reload();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await expect(page.getByRole("radio", { name: "Dark" })).toBeChecked();
  });

  test("changes the accent color", async ({ page }) => {
    await page.goto("/app/settings");
    const accent = page.getByRole("radiogroup", { name: "Accent color" });
    await accent.getByRole("radio", { name: "Green" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-accent", "green");
    await expect(page.getByText("Green", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-accent", "green");
    await accent.getByRole("radio", { name: "Blue" }).click();
    await expect(page.locator("html")).not.toHaveAttribute("data-accent", /.+/);
  });

  test("switches the language and back to automatic", async ({ page, context }) => {
    await page.goto("/app/settings");
    await page.getByRole("combobox", { name: "Language" }).click();
    await page.getByRole("option", { name: "Deutsch" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Einstellungen" })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "de");
    expect((await context.cookies()).find((c) => c.name === "NEXT_LOCALE")?.value).toBe("de");

    await page.getByRole("combobox", { name: "Sprache" }).click();
    await page.getByRole("option", { name: "Automatisch" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
    expect((await context.cookies()).find((c) => c.name === "NEXT_LOCALE")).toBeUndefined();
  });

  test("changes the appearance from the command palette", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/app/inbox");
    await page.keyboard.press("ControlOrMeta+k");
    await page.keyboard.type("dark appearance");
    await page.keyboard.press("Enter");
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  });
});
