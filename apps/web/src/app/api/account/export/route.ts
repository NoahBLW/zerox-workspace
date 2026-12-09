import { NextResponse, type NextRequest } from "next/server";
import { product } from "@repo/core/product";
import { createSupabaseServerClient } from "@/lib/server/supabase";

/**
 * Data export: everything stored about the signed-in account, as JSON.
 * As more data types arrive (mail accounts, chats, projects), they are added
 * here and to EXPORTED_TABLES — the database test fails if a user-owned table
 * is missing from the export.
 */
export async function GET(request: NextRequest) {
  // Downloads start from this app's own pages; refuse cross-site triggers.
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    return NextResponse.json({ error: "cross_site_request" }, { status: 403 });
  }

  const supabase = await createSupabaseServerClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return NextResponse.json({ error: "not_signed_in" }, { status: 401 });

  const { data: allowed, error: limitError } = await supabase.rpc("consume_rate_limit", {
    p_action: "account:export",
    p_limit: 5,
    p_window_seconds: 60 * 60,
  });
  if (limitError?.code === "23503") return NextResponse.json({ error: "account_deleted" }, { status: 401 });
  if (limitError) return NextResponse.json({ error: "rate_limit_unavailable" }, { status: 503 });
  if (!allowed)
    return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": "3600" } });

  const { data: profile, error } = await supabase.from("profiles").select("*").eq("id", auth.user.id).single();
  if (error) return NextResponse.json({ error: "export_failed" }, { status: 500 });

  const exportedAt = new Date().toISOString();
  const body = {
    format: `${product.slug}-export`,
    version: 1,
    exportedAt,
    account: {
      id: auth.user.id,
      email: auth.user.email ?? null,
      createdAt: auth.user.created_at,
      lastSignInAt: auth.user.last_sign_in_at ?? null,
      emailConfirmedAt: auth.user.email_confirmed_at ?? null,
    },
    profile,
  };

  return new NextResponse(JSON.stringify(body, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${product.slug}-export-${exportedAt.slice(0, 10)}.json"`,
      "Cache-Control": "private, no-store",
    },
  });
}
