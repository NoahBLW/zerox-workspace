import { expect, test } from "./support/fixtures";

test.describe("narrow windows", () => {
  test("turns the sidebar into an overlay", async ({ page }) => {
    await page.goto("/app/inbox");
    await expect(page.getByRole("navigation", { name: "Main navigation" })).toBeHidden();

    await page.getByRole("button", { name: "Show Sidebar" }).click();
    const overlay = page.getByRole("dialog", { name: "Main navigation" });
    await expect(overlay).toBeVisible();
    await overlay.getByRole("link", { name: "Settings" }).click();
    await expect(page).toHaveURL(/\/app\/settings$/);
    await expect(overlay).toBeHidden();
  });

  for (const path of ["/", "/app/inbox", "/app/settings"]) {
    test(`does not scroll horizontally on ${path}`, async ({ page }) => {
      await page.goto(path);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }
});
