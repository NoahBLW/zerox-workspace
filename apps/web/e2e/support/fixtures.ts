import { test as base } from "@playwright/test";
import { createAccount, removeAccount, signIn, type Account } from "./accounts";

/**
 * `test` for pages behind sign-in: every test gets its own fresh, set-up
 * account (so tests can change settings in parallel without affecting each
 * other), is signed in through the real sign-in form, and the account is
 * deleted afterwards.
 */
export const test = base.extend<{ account: Account }>({
  account: [
    async ({ page }, use) => {
      const account = await createAccount("user");
      await signIn(page, account);
      await use(account);
      await removeAccount(account);
    },
    { auto: true },
  ],
});

export { expect } from "@playwright/test";
