import { expect, test } from "@playwright/test";
import { expectNoA11yViolations } from "./axe";

test.describe("landing page @public", () => {
  test("states what the product is and how far it is", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle("ZeroX Workspace");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Mail, AI and your projects, in one calm window.");
    await expect(page.getByText(/In development — \d of 8 phases complete/)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Roadmap" })).toBeVisible();
    await expect(page.locator("#roadmap ol > li")).toHaveCount(8);
  });

  test("leads to sign-up and sign-in", async ({ page }) => {
    await page.goto("/");
    // Open instances invite sign-up; invitation-only instances (SIGNUP_MODE=allowlist) lead to sign-in.
    const primary = page
      .getByRole("main")
      .getByRole("link", { name: /^(Create an Account|Sign In)$/ })
      .first();
    const inviteOnly = (await primary.textContent())?.includes("Sign In") ?? false;
    await primary.click();
    await expect(page).toHaveURL(inviteOnly ? /\/sign-in$/ : /\/sign-up$/);
    await page.goto("/");
    await page.getByRole("banner").getByRole("link", { name: "Sign In" }).click();
    await expect(page).toHaveURL(/\/sign-in$/);
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`has no accessibility violations (${colorScheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await page.goto("/");
      await expectNoA11yViolations(page);
    });
  }

  test("sends security headers", async ({ request }) => {
    const response = await request.get("/");
    const headers = response.headers();
    expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(headers["content-security-policy"]).toContain("object-src 'none'");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["x-powered-by"]).toBeUndefined();
  });
});

test.describe("language detection @public", () => {
  test.use({ locale: "de-DE" });

  test("serves German to German browsers without setting a cookie", async ({ page, context }) => {
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("lang", "de");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "E-Mail, KI und deine Projekte in einem ruhigen Fenster.",
    );
    const cookies = await context.cookies();
    expect(cookies.find((c) => c.name === "NEXT_LOCALE")).toBeUndefined();
  });
});
