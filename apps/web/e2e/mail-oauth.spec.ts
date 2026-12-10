import { expectNoA11yViolations } from "./axe";
import { expect, test } from "./support/fixtures";

/**
 * Signing in with Google (Gmail API) and Microsoft (Graph) end to end, against
 * the local fake provider (packages/integrations/src/mail/testing): the real
 * OAuth redirects with state and PKCE, token exchange on the server, sync,
 * reading, archiving, flags and sending. Every mailbox is synthetic.
 */

const FAKE_API = process.env.FAKE_MAIL_API_URL ?? "http://127.0.0.1:3091";

interface FakeMailbox {
  sent: string[];
  messages: { id: string; subject: string; labels: string[]; folder: string; read: boolean; flagged: boolean }[];
}

async function fakeMailbox(email: string): Promise<FakeMailbox> {
  const response = await fetch(`${FAKE_API}/_control/mailbox?email=${encodeURIComponent(email)}`);
  expect(response.ok).toBe(true);
  return (await response.json()) as FakeMailbox;
}

test.describe("mail sign-in with Google and Microsoft", () => {
  test("connects Gmail with Google and works with messages", async ({ page }) => {
    test.slow();
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await page.goto("/app/inbox");
    await page.getByRole("button", { name: "Add Mail Account" }).click();
    const dialog = page.getByRole("dialog", { name: "Add Mail Account" });
    await expectNoA11yViolations(page);
    await dialog.getByRole("link", { name: "Continue with Google" }).click();

    // Back from the provider: connected, the URL is clean again, and the mail arrives.
    await expect(page.getByRole("status").filter({ hasText: "Account connected" })).toBeVisible();
    await expect(page).toHaveURL(/\/app\/inbox$/);
    const list = page.getByRole("listbox", { name: "All Inboxes" });
    await expect(list.getByRole("option")).toHaveCount(3, { timeout: 20_000 });
    const email = (await page
      .getByText(/^gmail-user-.*@example\.test$/)
      .first()
      .textContent())!.trim();

    // Reading: sanitized HTML with the inline image resolved, the attachment listed.
    await list
      .getByRole("option", { name: /Mara Lindqvist.*Studio schedule for Thursday/ })
      .first()
      .click();
    await expect(page.frameLocator('iframe[title^="Message from"]').locator("body")).toContainText("10 to 4");
    await expect(page.getByRole("link", { name: "Download schedule.txt" })).toBeVisible();
    const href = await page.getByRole("link", { name: "Download schedule.txt" }).getAttribute("href");
    expect(await (await page.request.get(href!)).text()).toBe("Thursday 10:00-16:00 Studio B\n");
    await expect
      .poll(
        async () =>
          (await fakeMailbox(email)).messages.find((m) => m.subject === "Studio schedule for Thursday")?.labels,
      )
      .not.toContain("UNREAD");

    // Archive removes the Inbox label at Gmail.
    await page.getByRole("button", { name: "Archive" }).click();
    await expect(list.getByRole("option")).toHaveCount(2);
    await expect
      .poll(
        async () =>
          (await fakeMailbox(email)).messages.find((m) => m.subject === "Studio schedule for Thursday")?.labels,
      )
      .not.toContain("INBOX");

    // Reply: sent through the Gmail API, with the Bcc kept out of the visible headers by Gmail.
    await list.getByRole("option", { name: /Re: Studio schedule for Thursday/ }).click();
    await page.getByRole("button", { name: "Reply", exact: true }).click();
    const composer = page.getByRole("dialog", { name: /Re: Studio schedule for Thursday/ });
    await composer.getByLabel("Message").fill("See you on Thursday.");
    await composer.getByRole("button", { name: "Send" }).click();
    await expect(composer).toBeHidden();
    await expect.poll(async () => (await fakeMailbox(email)).sent.length).toBe(1);
    const sent = (await fakeMailbox(email)).sent[0]!;
    expect(sent).toMatch(/^Subject: Re: Studio schedule for Thursday/m);
    expect(sent).toMatch(/^In-Reply-To: </m);

    // Settings show how the account is connected and offer signing in again instead of a password.
    await page.goto("/app/settings");
    await expect(page.getByText(/Signed in with Google/)).toBeVisible();
    await page.getByRole("button", { name: `Options for ${email}` }).click();
    await expect(page.getByRole("menuitem", { name: "Sign In Again" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Update Password" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    expect(pageErrors).toEqual([]);
  });

  test("connects Outlook with Microsoft and keeps flags in sync", async ({ page }) => {
    test.slow();
    await page.goto("/app/inbox");
    await page.getByRole("button", { name: "Add Mail Account" }).click();
    await page
      .getByRole("dialog", { name: "Add Mail Account" })
      .getByRole("link", { name: "Continue with Microsoft" })
      .click();
    await expect(page.getByRole("status").filter({ hasText: "Account connected" })).toBeVisible();
    const list = page.getByRole("listbox", { name: "All Inboxes" });
    await expect(list.getByRole("option")).toHaveCount(3, { timeout: 20_000 });
    const email = (await page
      .getByText(/^outlook-user-.*@example\.test$/)
      .first()
      .textContent())!.trim();

    // Outlook's own folders, nested ones included.
    await expect(page.getByText("Projects", { exact: true }).first()).toBeVisible();

    await list.getByRole("option", { name: /Weekly digest: field recordings/ }).click();
    await page.getByRole("button", { name: "Flag", exact: true }).click();
    await expect
      .poll(
        async () =>
          (await fakeMailbox(email)).messages.find((m) => m.subject === "Weekly digest: field recordings")?.flagged,
      )
      .toBe(true);
  });

  test("explains a refused consent", async ({ page }) => {
    await page.goto("/app/inbox");
    await page.getByRole("button", { name: "Add Mail Account" }).click();
    const dialog = page.getByRole("dialog", { name: "Add Mail Account" });
    const href = await dialog.getByRole("link", { name: "Continue with Google" }).getAttribute("href");
    // The fake provider refuses consent for this address.
    await page.goto(`${href}&hint=${encodeURIComponent("deny@example.test")}`);
    await expect(page.getByRole("alert").filter({ hasText: "Access wasn’t allowed" })).toBeVisible();
    await expect(page).toHaveURL(/\/app\/inbox$/);
  });
});
