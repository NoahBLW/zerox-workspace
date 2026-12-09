import { expect, test } from "@playwright/test";
import { expectNoA11yViolations } from "./axe";

/** Read-only checks that are safe to run against any deployment, including production. */
test.describe("access control @public", () => {
  test("sends signed-out visitors from the app to sign-in", async ({ page }) => {
    await page.goto("/app/settings");
    await expect(page).toHaveURL(/\/sign-in\?next=%2Fapp%2Fsettings$/);
    await expect(page.getByRole("heading", { level: 1, name: "Sign In" })).toBeVisible();
  });

  test("refuses the data export without a session", async ({ request }) => {
    const response = await request.get("/api/account/export");
    expect(response.status()).toBe(401);
    expect(response.headers()["content-security-policy"]).toBe("default-src 'none'; frame-ancestors 'none'");
  });

  test("renders the sign-in page accessibly", async ({ page }) => {
    await page.goto("/sign-in");
    await expect(page.getByLabel("Email")).toBeVisible();
    await expectNoA11yViolations(page);
  });
});
