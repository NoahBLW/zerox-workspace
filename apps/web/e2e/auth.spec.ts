import { expect, test, type Page } from "@playwright/test";
import { expectNoA11yViolations } from "./axe";
import {
  createAccount,
  emailLink,
  removeAccount,
  removeAccountByEmail,
  signIn,
  syntheticEmail,
} from "./support/accounts";

/**
 * Account lifecycle end to end against the local Supabase stack: real sign-up
 * with the confirmation e-mail (captured by Mailpit), setup, sign-in, password
 * reset, data export and deletion. All addresses are synthetic.
 */

async function fillSignIn(page: Page, email: string, password: string) {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign In" }).click();
}

test.describe("sign-up and setup", () => {
  test("creates an account, confirms the address and walks through setup", async ({ page }) => {
    const email = syntheticEmail("signup");
    try {
      await page.goto("/sign-up");
      await page.getByLabel("Email").fill(email);
      await page.getByLabel("Password").fill("a long synthetic passphrase");
      await page.getByRole("button", { name: "Create Account" }).click();
      await expect(page.getByText("Confirm your email address")).toBeVisible();

      // The link from the e-mail, opened in the same browser.
      await page.goto(await emailLink(email));
      await expect(page).toHaveURL(/\/setup$/);
      await expect(page.getByRole("heading", { level: 1, name: "Welcome" })).toBeVisible();
      await expectNoA11yViolations(page);

      await page.getByLabel("Name", { exact: true }).fill("Avery Example");
      await page.getByLabel("Workspace name").fill("Example Lab");
      await page.getByRole("button", { name: "Continue" }).click();

      await expect(page.getByRole("heading", { level: 1, name: "Appearance and Language" })).toBeVisible();
      await page.getByRole("radio", { name: "Dark" }).click();
      await expect(page.locator("html")).toHaveClass(/\bdark\b/);
      await page.getByRole("radio", { name: "Green" }).click();
      await page.getByRole("combobox", { name: /Language/ }).click();
      await page.getByRole("option", { name: "Deutsch" }).click();
      await page.getByRole("button", { name: "Continue" }).click();

      // Step 3 already speaks German; mail can be connected later.
      await expect(page.getByRole("heading", { level: 1, name: "E-Mails verbinden" })).toBeVisible();
      await page.getByRole("link", { name: "Nicht jetzt" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Deine Daten, deine Wahl" })).toBeVisible();
      await expect(page.getByText("Phase 4 von 8").first()).toBeVisible();
      await page.getByRole("button", { name: "Loslegen" }).click();

      await expect(page).toHaveURL(/\/app\/inbox$/);
      await expect(page.locator("html")).toHaveAttribute("lang", "de");
      await expect(page.locator("html")).toHaveClass(/\bdark\b/);
      await expect(page.locator("html")).toHaveAttribute("data-accent", "green");
      await expect(page.getByRole("button", { name: /Example Lab/ })).toBeVisible();

      // Setup is shown once only.
      await page.goto("/setup");
      await expect(page).toHaveURL(/\/app\/inbox$/);
    } finally {
      await removeAccountByEmail(email);
    }
  });

  test("lets people skip setup entirely", async ({ page }) => {
    const account = await createAccount("skip", { onboarded: false });
    try {
      await page.goto("/sign-in");
      await fillSignIn(page, account.email, account.password);
      await expect(page).toHaveURL(/\/setup$/);
      await page.getByRole("button", { name: "Skip Setup" }).click();
      await expect(page).toHaveURL(/\/app\/inbox$/);
    } finally {
      await removeAccount(account);
    }
  });
});

test.describe("sign-in", () => {
  test("explains a wrong password and how to recover", async ({ page }) => {
    const account = await createAccount("wrongpw");
    try {
      await page.goto("/sign-in");
      await fillSignIn(page, account.email, "not the password");
      await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toContainText("Email or password is incorrect");
      await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toContainText("reset your password");
      // The password field is never refilled (HIG › Entering data).
      await expect(page.getByLabel("Password", { exact: true })).toHaveValue("");
      await expect(page.getByLabel("Email")).toHaveValue(account.email);
    } finally {
      await removeAccount(account);
    }
  });

  test("validates fields next to the field", async ({ page }) => {
    await page.goto("/sign-in");
    await page.getByRole("button", { name: "Sign In" }).click();
    await expect(page.getByText("Enter your email address.")).toBeVisible();
    await expect(page.getByLabel("Email")).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByText("Enter your password.")).toBeVisible();
  });

  test("returns to the requested page after sign-in", async ({ page }) => {
    const account = await createAccount("next");
    try {
      await page.goto("/app/settings");
      await expect(page).toHaveURL(/\/sign-in\?next=%2Fapp%2Fsettings$/);
      await fillSignIn(page, account.email, account.password);
      await expect(page).toHaveURL(/\/app\/settings$/);
    } finally {
      await removeAccount(account);
    }
  });

  test("ignores off-site return addresses", async ({ page }) => {
    const account = await createAccount("redirect");
    try {
      await page.goto(`/sign-in?next=${encodeURIComponent("https://attacker.example/phish")}`);
      await fillSignIn(page, account.email, account.password);
      await expect(page).toHaveURL(/\/app\/inbox$/);
    } finally {
      await removeAccount(account);
    }
  });

  test("signs out and protects the app again", async ({ page }) => {
    const account = await createAccount("signout");
    try {
      await signIn(page, account);
      await page.goto("/app/settings");
      await page.getByRole("button", { name: "Sign Out" }).click();
      await expect(page).toHaveURL(/\/sign-in\?notice=signedOut$/);
      await expect(page.getByText("Signed out")).toBeVisible();
      await page.goto("/app/inbox");
      await expect(page).toHaveURL(/\/sign-in/);
    } finally {
      await removeAccount(account);
    }
  });

  for (const path of ["/sign-in", "/sign-up", "/forgot-password"]) {
    test(`has no accessibility violations on ${path}`, async ({ page }) => {
      await page.goto(path);
      await expectNoA11yViolations(page);
    });
  }
});

test.describe("password reset", () => {
  test("resets the password through the e-mailed link", async ({ page }) => {
    const account = await createAccount("reset");
    try {
      await page.goto("/forgot-password");
      await page.getByLabel("Email").fill(account.email);
      await page.getByRole("button", { name: "Send Reset Link" }).click();
      await expect(page.getByText("Check your email")).toBeVisible();

      await page.goto(await emailLink(account.email));
      await expect(page).toHaveURL(/\/reset-password$/);
      await page.getByLabel("New password", { exact: true }).fill("a brand new passphrase");
      await page.getByLabel("Repeat new password").fill("a brand new passphrase");
      await page.getByRole("button", { name: "Save Password" }).click();
      await expect(page).toHaveURL(/\/app\/settings\?notice=passwordUpdated$/);
      await expect(page.getByText("Password updated.")).toBeVisible();

      await page.getByRole("button", { name: "Sign Out" }).click();
      await expect(page).toHaveURL(/\/sign-in\?notice=signedOut$/);
      await signIn(page, { email: account.email, password: "a brand new passphrase" });
    } finally {
      await removeAccount(account);
    }
  });
});

test.describe("data rights", () => {
  test("exports only the signed-in account's data", async ({ page }) => {
    const account = await createAccount("export");
    const other = await createAccount("other");
    try {
      await signIn(page, account);
      await page.goto("/app/settings");
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("link", { name: "Download" }).click(),
      ]);
      const content = JSON.parse(
        await (await download.createReadStream()).toArray().then((c) => Buffer.concat(c).toString("utf8")),
      ) as {
        account: { email: string };
        profile: { id: string; workspace_name: string };
      };
      expect(content.account.email).toBe(account.email);
      expect(content.profile.id).toBe(account.id);
      expect(JSON.stringify(content)).not.toContain(other.email);
      expect(JSON.stringify(content)).not.toContain(other.id);
    } finally {
      await removeAccount(account);
      await removeAccount(other);
    }
  });

  test("deletes the account after confirming the password", async ({ page }) => {
    const account = await createAccount("delete");
    try {
      await signIn(page, account);
      await page.goto("/app/settings");
      await page.getByRole("button", { name: "Delete Account…" }).click();
      const dialog = page.getByRole("dialog", { name: "Delete this account?" });
      await expect(dialog).toBeVisible();
      await expectNoA11yViolations(page);

      await dialog.getByLabel("Password").fill("wrong password");
      await dialog.getByRole("button", { name: "Delete Account" }).click();
      await expect(dialog.getByText("The password is incorrect.")).toBeVisible();

      await dialog.getByLabel("Password").fill(account.password);
      await dialog.getByRole("button", { name: "Delete Account" }).click();
      await expect(page).toHaveURL(/\/account-deleted$/);
      await expect(page.getByRole("heading", { name: "Your account has been deleted" })).toBeVisible();

      await page.goto("/sign-in");
      await fillSignIn(page, account.email, account.password);
      await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toContainText("Email or password is incorrect");
    } finally {
      await removeAccount(account).catch(() => undefined);
    }
  });
});

test.describe("security headers", () => {
  test("app pages run only nonce-approved scripts", async ({ page }) => {
    const account = await createAccount("csp");
    const violations: string[] = [];
    page.on("console", (message) => {
      if (/Content Security Policy|Refused to/i.test(message.text())) violations.push(message.text());
    });
    try {
      await signIn(page, account);
      const response = await page.goto("/app/settings");
      const policy = response?.headers()["content-security-policy"] ?? "";
      const nonce = /'nonce-([^']+)'/.exec(policy)?.[1];
      expect(nonce).toBeTruthy();
      expect(policy).toContain("'strict-dynamic'");
      // Next.js stamped the same nonce onto its scripts.
      expect(await page.locator(`script[nonce]`).count()).toBeGreaterThan(0);
      await page.getByRole("radio", { name: "Dark" }).click();
      expect(violations).toEqual([]);
    } finally {
      await removeAccount(account);
    }
  });
});
