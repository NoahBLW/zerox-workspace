import { expect, test } from "./support/fixtures";
import { createMailbox, seed } from "./support/mail-server";
import { connectAccount } from "./support/mail-ui";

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

  test("shows one mail pane at a time and goes back to the list", async ({ page }) => {
    const mailbox = await createMailbox("mobile");
    await seed(mailbox, [
      {
        from: { name: "Mara Lindqvist", address: "mara@example.test" },
        subject: "Launch checklist",
        text: "See you Thursday.",
        minutesAgo: 10,
      },
    ]);
    const dialog = await connectAccount(page, mailbox);
    await expect(dialog).toBeHidden();

    const list = page.getByRole("listbox", { name: "All Inboxes" });
    await list.getByRole("option", { name: /Launch checklist/ }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Launch checklist" })).toBeVisible();
    await expect(list).toBeHidden();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    await page.getByRole("button", { name: "Messages" }).click();
    await expect(list).toBeVisible();
    // Back in the browser also returns to the message.
    await page.goBack();
    await expect(page.getByRole("heading", { level: 2, name: "Launch checklist" })).toBeVisible();
  });
});
