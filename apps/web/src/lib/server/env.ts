// No "server-only" marker: the proxy imports this too. Nothing here is a secret by itself,
// and non-NEXT_PUBLIC variables are never inlined into client bundles.
import { z } from "zod";

/**
 * Server-side configuration, validated once and typed.
 *
 * None of these values use the NEXT_PUBLIC_ prefix: the browser never talks to
 * Supabase directly, so keys never enter the client bundle. Names accepted in
 * order of preference — the Vercel ↔ Supabase integration and older Supabase
 * projects use the legacy names (anon / service_role).
 */
const pick = (...names: string[]) => names.map((name) => process.env[name]).find((value) => value);

const schema = z.object({
  supabaseUrl: z.url({ message: "SUPABASE_URL must be the project URL, e.g. https://xyz.supabase.co" }),
  supabasePublishableKey: z.string().min(20, "SUPABASE_PUBLISHABLE_KEY is missing"),
  supabaseSecretKey: z.string().min(20).optional(),
});

export type ServerEnv = z.infer<typeof schema>;

let cached: ServerEnv | undefined;

export function serverEnv(): ServerEnv {
  if (cached) return cached;
  const parsed = schema.safeParse({
    supabaseUrl: pick("SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL"),
    supabasePublishableKey: pick(
      "SUPABASE_PUBLISHABLE_KEY",
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      "SUPABASE_ANON_KEY",
      "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    ),
    supabaseSecretKey: pick("SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY"),
  });
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) => `- ${issue.message}`).join("\n");
    throw new Error(`Server configuration is incomplete:\n${problems}\nSee docs/self-hosting.md › Environment.`);
  }
  cached = parsed.data;
  return cached;
}

/** The secret key bypasses Row Level Security. Only account deletion uses it. */
export function requireSecretKey(): string {
  const key = serverEnv().supabaseSecretKey;
  if (!key) throw new Error("SUPABASE_SECRET_KEY is required for account deletion. See docs/self-hosting.md.");
  return key;
}
