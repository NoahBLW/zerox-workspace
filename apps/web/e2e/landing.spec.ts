import { expect, test } from "@playwright/test";
import { expectNoA11yViolations } from "./axe";

test.describe("landing page", () => {
  test("states what the product is and how far it is", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle("ZeroX Workspace");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Mail, AI and your projects, in one calm window.");
    await expect(page.getByText(/In development — \d of 8 phases complete/)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Roadmap" })).toBeVisible();
    await expect(page.locator("#roadmap ol > li")).toHaveCount(8);
  });

  test("links into the app preview", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "Open the App Preview" }).click();
    await expect(page).toHaveURL(/\/app\/inbox$/);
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

test.describe("language detection", () => {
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
