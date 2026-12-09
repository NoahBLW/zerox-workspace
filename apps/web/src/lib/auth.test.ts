import { describe, expect, it } from "vitest";
import { authErrorKey } from "./auth-errors";
import { DEFAULT_APP_PATH, isAuthPage, isProtectedPath, needsSession, safeNextPath } from "./auth-paths";
import { createNonce, nonceCsp, sha256Source, staticCsp } from "./csp";
import { PREFERENCES_SCRIPT } from "./preferences-script";
import { isSignupAllowed, signupMode } from "./signup-policy";
import { parseForm, preferencesSchema, profileSchema, signUpSchema, updatePasswordSchema } from "./validation";

describe("safeNextPath (open-redirect protection)", () => {
  it("accepts paths inside the app", () => {
    expect(safeNextPath("/app/settings")).toBe("/app/settings");
    expect(safeNextPath("/app/inbox?view=unread")).toBe("/app/inbox?view=unread");
    expect(safeNextPath("%2Fapp%2Fsettings")).toBe("/app/settings");
    expect(safeNextPath("/reset-password")).toBe("/reset-password");
  });

  it.each([
    "https://attacker.example/app",
    "//attacker.example/app",
    "/\\attacker.example",
    "\\\\attacker.example",
    "javascript:alert(1)",
    "/app\u0000",
    "%2F%2Fattacker.example",
    "/sign-in",
    "/",
    "",
    null,
    42,
    "/app/../../etc",
  ])("rejects %s", (value) => {
    const result = safeNextPath(value);
    expect(result === DEFAULT_APP_PATH || result.startsWith("/app/")).toBe(true);
    expect(result).not.toContain("attacker");
  });
});

describe("route classification", () => {
  it("protects the app and setup, not the marketing site", () => {
    expect(isProtectedPath("/app")).toBe(true);
    expect(isProtectedPath("/app/inbox")).toBe(true);
    expect(isProtectedPath("/setup")).toBe(true);
    expect(isProtectedPath("/application")).toBe(false);
    expect(isProtectedPath("/")).toBe(false);
  });

  it("knows the auth pages and which routes need a session", () => {
    expect(isAuthPage("/sign-in")).toBe(true);
    expect(isAuthPage("/sign-up")).toBe(true);
    expect(needsSession("/reset-password")).toBe(true);
    expect(needsSession("/")).toBe(false);
    expect(needsSession("/account-deleted")).toBe(false);
  });
});

describe("authErrorKey", () => {
  it("maps Supabase error codes to actionable messages", () => {
    expect(authErrorKey({ code: "invalid_credentials", status: 400 })).toBe("invalidCredentials");
    expect(authErrorKey({ code: "email_not_confirmed", status: 400 })).toBe("emailNotConfirmed");
    expect(authErrorKey({ code: "weak_password", status: 422 })).toBe("weakPassword");
    expect(authErrorKey({ status: 429 })).toBe("rateLimited");
    expect(authErrorKey({ status: 0 })).toBe("network");
    expect(authErrorKey({ code: "something_new", status: 500 })).toBe("unknown");
    expect(authErrorKey(null)).toBe("unknown");
  });
});

describe("signup policy", () => {
  it("is open by default", () => {
    expect(signupMode({})).toBe("open");
    expect(isSignupAllowed("anyone@example.com", {})).toBe(true);
  });

  it("restricts sign-up to the allowlist when configured", () => {
    const env = { SIGNUP_MODE: "allowlist", SIGNUP_ALLOWLIST: " Owner@Example.com , friend@example.org" };
    expect(isSignupAllowed("owner@example.com", env)).toBe(true);
    expect(isSignupAllowed("FRIEND@example.org", env)).toBe(true);
    expect(isSignupAllowed("stranger@example.net", env)).toBe(false);
    expect(isSignupAllowed("owner@example.com", { SIGNUP_MODE: "allowlist" })).toBe(false);
  });
});

describe("validation", () => {
  const form = (entries: Record<string, string>) => {
    const data = new FormData();
    for (const [key, value] of Object.entries(entries)) data.set(key, value);
    return data;
  };

  it("normalizes e-mail addresses and enforces password length", () => {
    const ok = parseForm(signUpSchema, form({ email: "  Name@Example.COM ", password: "long enough" }), [
      "email",
      "password",
    ]);
    expect(ok).toEqual({ ok: true, data: { email: "name@example.com", password: "long enough" } });

    const bad = parseForm(signUpSchema, form({ email: "not-an-email", password: "short" }), ["email", "password"]);
    expect(bad).toEqual({ ok: false, fieldErrors: { email: "emailInvalid", password: "passwordTooShort" } });
  });

  it("rejects whitespace-only and over-long passwords", () => {
    expect(signUpSchema.safeParse({ email: "a@example.com", password: "        " }).success).toBe(false);
    expect(signUpSchema.safeParse({ email: "a@example.com", password: "x".repeat(73) }).success).toBe(false);
  });

  it("requires matching passwords when resetting", () => {
    const result = updatePasswordSchema.safeParse({ password: "a good password", confirm: "another password" });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["confirm"]);
  });

  it("stores empty names as null and caps their length", () => {
    expect(profileSchema.parse({ displayName: "  ", workspaceName: " Lab " })).toEqual({
      displayName: null,
      workspaceName: "Lab",
    });
    expect(profileSchema.safeParse({ displayName: "x".repeat(81), workspaceName: "" }).success).toBe(false);
  });

  it("only accepts known preference values", () => {
    expect(preferencesSchema.parse({ theme: "dark", locale: "auto" })).toEqual({ theme: "dark", locale: null });
    expect(preferencesSchema.safeParse({ accent: "yellow" }).success).toBe(false);
    expect(preferencesSchema.safeParse({ theme: "neon" }).success).toBe(false);
  });
});

describe("content security policy", () => {
  it("uses a fresh nonce and strict-dynamic for app pages", async () => {
    const hash = await sha256Source(PREFERENCES_SCRIPT);
    const a = createNonce();
    const b = createNonce();
    expect(a).not.toBe(b);
    const policy = nonceCsp(a, [hash], false);
    expect(policy).toContain(`'nonce-${a}'`);
    expect(policy).toContain("'strict-dynamic'");
    expect(policy).toContain(`'${hash}'`);
    expect(policy).not.toContain("unsafe-inline' 'nonce");
    expect(policy).not.toContain("unsafe-eval");
    expect(policy).toContain("frame-ancestors 'none'");
  });

  it("never allows eval or foreign scripts in production", () => {
    expect(staticCsp(false)).not.toContain("unsafe-eval");
    expect(staticCsp(false)).toContain("script-src 'self' 'unsafe-inline'");
    expect(staticCsp(true)).toContain("unsafe-eval");
  });
});
