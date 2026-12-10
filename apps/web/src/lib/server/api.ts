import "server-only";
import { MailConnectionError } from "@repo/integrations/mail/imap";
import { NetworkGuardError } from "@repo/integrations/mail/network-guard";
import { SecretError } from "@repo/integrations/mail/secrets";
import { NextResponse, type NextRequest } from "next/server";
import type { z } from "zod";
import type { MailErrorCode } from "@/lib/mail/types";
import { MailConfigError, type Supabase } from "./mail/accounts";
import { isMailConfigured } from "./mail/config";
import { createSupabaseServerClient } from "./supabase";

/**
 * Shared plumbing for the app's JSON route handlers: session check, a
 * same-origin check for state-changing requests, rate limits, input validation
 * and error codes (never free text, never server responses that could contain
 * personal data).
 */

const NO_STORE = { "Cache-Control": "private, no-store" };

export function apiError(code: MailErrorCode, status: number, headers: Record<string, string> = {}) {
  return NextResponse.json({ error: code }, { status, headers: { ...NO_STORE, ...headers } });
}

export function apiJson<T>(data: T, status = 200) {
  return NextResponse.json(data, { status, headers: NO_STORE });
}

/** Browsers mark cross-site requests; those never change data here. */
function crossSite(request: NextRequest): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return true;
  const origin = request.headers.get("origin");
  return Boolean(origin && origin !== request.nextUrl.origin);
}

export interface ApiContext {
  supabase: Supabase;
  userId: string;
}

export async function apiContext(
  request: NextRequest,
  options: { rateLimit?: { action: string; limit: number; windowSeconds: number }; mail?: boolean } = {},
): Promise<ApiContext | NextResponse> {
  // Only this app's own pages may read or change mail; other sites can neither trigger nor embed these requests.
  if (crossSite(request)) return apiError("cross_site_request", 403);
  if (options.mail !== false && !isMailConfigured()) return apiError("mail_not_configured", 503);

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getClaims();
  const userId = data?.claims.sub;
  if (error || !userId) return apiError("not_signed_in", 401);

  if (options.rateLimit) {
    const { data: allowed, error: limitError } = await supabase.rpc("consume_rate_limit", {
      p_action: options.rateLimit.action,
      p_limit: options.rateLimit.limit,
      p_window_seconds: options.rateLimit.windowSeconds,
    });
    if (limitError?.code === "23503") return apiError("not_signed_in", 401);
    if (limitError) return apiError("failed", 503);
    if (!allowed) return apiError("rate_limited", 429, { "Retry-After": String(options.rateLimit.windowSeconds) });
  }
  return { supabase, userId };
}

export async function parseJson<T extends z.ZodType>(request: NextRequest, schema: T): Promise<z.infer<T> | null> {
  const body: unknown = await request.json().catch(() => null);
  const parsed = schema.safeParse(body);
  return parsed.success ? parsed.data : null;
}

/** Maps errors from the mail layer to codes the UI can explain. */
export function mailErrorResponse(error: unknown) {
  if (error instanceof MailConnectionError) return apiError(error.code, 502);
  if (error instanceof NetworkGuardError) return apiError(error.code, 400);
  if (error instanceof MailConfigError) return apiError("mail_not_configured", 503);
  // Undecryptable credentials (key changed): the account must be reconnected.
  if (error instanceof SecretError) return apiError("auth_failed", 409);
  console.error("mail request failed", error instanceof Error ? error.name : "unknown");
  return apiError("failed", 500);
}

export function mailErrorCode(error: unknown): MailErrorCode {
  if (error instanceof MailConnectionError) return error.code;
  if (error instanceof NetworkGuardError) return error.code;
  if (error instanceof SecretError) return "auth_failed";
  return "failed";
}
