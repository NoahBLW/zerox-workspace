import { expectNoA11yViolations } from "./axe";
import { expect, test } from "./support/fixtures";
import { createMailbox, seed, subjects } from "./support/mail-server";
import { connectAccount } from "./support/mail-ui";

/**
 * Mail end to end against a real IMAP/SMTP server (GreenMail on 127.0.0.1),
 * with synthetic mailboxes: connect an account, read, reply, archive with
 * Undo, flag and search. Received HTML is checked for the sandbox.
 */
test.describe("mail", () => {
  test("connects an account and works with messages", async ({ page }) => {
    test.slow();
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    const reader = await createMailbox("reader");
    const sender = await createMailbox("sender");
    const blake = { name: "Blake Example", address: sender.email };
    const rootId = `root-${Date.now()}@example.test`;
    await seed(reader, [
      {
        from: blake,
        subject: "Quarterly plan",
        text: "Hello,\nhere is the plan for the quarter.",
        messageId: rootId,
        attachments: [{ filename: "plan.txt", contentType: "text/plain", content: Buffer.from("Step 1\nStep 2\n") }],
        minutesAgo: 120,
      },
      {
        from: { name: "Example News", address: "news@example.test" },
        subject: "Weekly digest",
        text: "",
        html: '<p>Hello <b>reader</b></p><img src="https://tracker.example.com/open.gif" alt=""><script>document.title="x"</script>',
        minutesAgo: 60,
      },
      {
        from: blake,
        subject: "Re: Quarterly plan",
        text: "One more detail.",
        inReplyTo: rootId,
        references: [rootId],
        minutesAgo: 5,
      },
    ]);

    // Connect: a wrong password first, then the right one.
    const dialog = await connectAccount(page, reader, "not-the-password");
    await expect(dialog.getByRole("alert")).toContainText("didn’t accept the user name or password");
    await dialog.getByLabel("Password", { exact: true }).fill(reader.password);
    await dialog.getByRole("button", { name: "Connect Account" }).click();
    await expect(dialog).toBeHidden();

    const list = page.getByRole("listbox", { name: "All Inboxes" });
    await expect(list.getByRole("option")).toHaveCount(3, { timeout: 20_000 });

    // Received HTML: sandboxed, sanitized, remote images held back.
    await list.getByRole("option", { name: /Weekly digest/ }).click();
    const frame = page.locator('iframe[title^="Message from"]');
    await expect(frame).toHaveAttribute("sandbox", "allow-same-origin allow-popups allow-popups-to-escape-sandbox");
    await expect(page.frameLocator('iframe[title^="Message from"]').locator("body")).toContainText("Hello reader");
    expect(await frame.evaluate((el: HTMLIFrameElement) => el.contentDocument?.querySelectorAll("script").length)).toBe(
      0,
    );
    await expect(page.getByText(/1 image from the internet wasn’t loaded/)).toBeVisible();
    // Opening marks the message as read.
    await expect(list.getByRole("option", { name: /Weekly digest/ })).not.toContainText("Unread");
    await expectNoA11yViolations(page);

    // Plain text, attachment and conversation.
    await list.getByRole("option", { name: /^Unread, Blake Example.*Quarterly plan.*here is the plan/ }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Quarterly plan" })).toBeVisible();
    const download = page.getByRole("link", { name: "Download plan.txt" });
    const response = await page.request.get((await download.getAttribute("href"))!);
    expect(await response.text()).toBe("Step 1\nStep 2\n");
    expect(response.headers()["content-disposition"]).toContain("attachment");
    await expect(page.getByRole("heading", { name: /Conversation/ })).toContainText("2 messages");

    // Reply: sent over SMTP, received by the other mailbox, filed in Sent.
    await page.getByRole("button", { name: "Reply", exact: true }).click();
    const composer = page.getByRole("dialog", { name: "Re: Quarterly plan" });
    await composer.getByLabel("Message").press("Control+Home");
    await composer.getByLabel("Message").pressSequentially("Thanks, looks good.");
    await composer.getByRole("button", { name: "Send" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Message sent." })).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => subjects(sender), { timeout: 15_000 }).toContain("Re: Quarterly plan");
    await expect.poll(() => subjects(reader, "Sent"), { timeout: 15_000 }).toContain("Re: Quarterly plan");

    // Flag, archive and undo.
    await list.getByRole("option", { name: /Weekly digest/ }).click();
    await page.getByRole("button", { name: "Flag", exact: true }).click();
    await expect(list.getByRole("option", { name: /Weekly digest/ }).getByLabel("Flagged")).toBeVisible();
    await page.getByRole("button", { name: "Archive" }).click();
    await expect(list.getByRole("option", { name: /Weekly digest/ })).toHaveCount(0);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Moved back." })).toBeVisible({ timeout: 15_000 });
    await expect(list.getByRole("option", { name: /Weekly digest/ })).toHaveCount(1);

    // Search by prefix: all mailboxes by default (including the reply in Sent), then only the current one.
    await page.getByRole("searchbox", { name: "Search Mail" }).fill("quarter");
    await expect(page.getByText("3 results")).toBeVisible({ timeout: 15_000 });
    await page.getByRole("radio", { name: "Current Mailbox" }).click();
    await expect(page.getByText("2 results")).toBeVisible();
    expect(pageErrors).toEqual([]);
  });
});
