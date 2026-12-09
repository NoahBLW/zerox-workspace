import "server-only";
import type { Database } from "@repo/types/database";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { requireSecretKey, serverEnv } from "./env";

/**
 * Supabase client for Server Components, Server Actions and Route Handlers,
 * acting as the signed-in user: every query runs under Row Level Security
 * with that user's identity.
 */
export async function createSupabaseServerClient() {
  // Cookies first: reading them marks the page as dynamic, so a build without
  // Supabase configuration (CI, fresh forks) never tries to pre-render it.
  const cookieStore = await cookies();
  const { supabaseUrl, supabasePublishableKey } = serverEnv();
  return createServerClient<Database>(supabaseUrl, supabasePublishableKey, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (toSet) => {
        try {
          for (const { name, value, options } of toSet) cookieStore.set(name, value, options);
        } catch {
          // Server Components cannot write cookies; the proxy refreshes the session instead.
        }
      },
    },
  });
}

/**
 * Admin client with the secret key. It bypasses Row Level Security, so it is
 * used for exactly one thing: deleting the current user's account after their
 * identity has been re-verified.
 */
export function createSupabaseAdminClient() {
  return createClient<Database>(serverEnv().supabaseUrl, requireSecretKey(), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

/**
 * A throwaway client that never touches cookies — for verifying a password
 * without replacing the current session.
 */
export function createSupabaseStatelessClient() {
  const { supabaseUrl, supabasePublishableKey } = serverEnv();
  return createClient<Database>(supabaseUrl, supabasePublishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
