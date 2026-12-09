/**
 * Who may create an account on this instance.
 *
 *   SIGNUP_MODE=open (default)   anyone can sign up
 *   SIGNUP_MODE=allowlist        only addresses in SIGNUP_ALLOWLIST (comma-separated)
 *
 * The allowlist mode exists because Supabase's built-in mail service only
 * delivers to the project's own team until a custom SMTP server is configured;
 * strangers could sign up but never receive their confirmation e-mail. Both
 * variables are server-only and never reach the browser.
 */
export type SignupMode = "open" | "allowlist";

export function signupMode(env: Record<string, string | undefined> = process.env): SignupMode {
  return env.SIGNUP_MODE === "allowlist" ? "allowlist" : "open";
}

export function isSignupAllowed(email: string, env: Record<string, string | undefined> = process.env): boolean {
  if (signupMode(env) === "open") return true;
  const allowed = (env.SIGNUP_ALLOWLIST ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
  return allowed.includes(email.trim().toLowerCase());
}
