import { NextResponse, type NextRequest } from "next/server";
import { product } from "@repo/core/product";
import { createSupabaseServerClient } from "@/lib/server/supabase";

/**
 * Data export: everything stored about the signed-in account, as JSON.
 * As more data types arrive (mail accounts, chats, projects), they are added
 * here and to EXPORTED_TABLES — the database test fails if a user-owned table
 * is missing from the export.
 */
const PAGE_SIZE = 1000;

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

  const userId = auth.user.id;
  // The Data API returns at most 1000 rows per request (max_rows); large tables are read page by page.
  const allRows = async <T>(
    page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  ): Promise<T[] | null> => {
    const rows: T[] = [];
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data, error } = await page(from, from + PAGE_SIZE - 1);
      if (error || !data) return null;
      rows.push(...data);
      if (data.length < PAGE_SIZE) return rows;
    }
  };

  const [profile, mailAccounts, mailFolders, mailMessages] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", userId).single(),
    // Credentials are not exported: they are encrypted with a server key and useless elsewhere.
    allRows((from, to) => supabase.from("mail_accounts").select("*").eq("user_id", userId).order("id").range(from, to)),
    allRows((from, to) => supabase.from("mail_folders").select("*").eq("user_id", userId).order("id").range(from, to)),
    allRows((from, to) =>
      supabase
        .from("mail_messages")
        .select(
          "id, account_id, folder_id, uid, message_id, thread_key, in_reply_to, subject, from_name, from_address, to_addresses, cc_addresses, sent_at, received_at, snippet, is_seen, is_flagged, is_answered, is_draft, has_attachments, size_bytes",
        )
        .eq("user_id", userId)
        .order("id")
        .range(from, to),
    ),
  ]);
  if (profile.error || !mailAccounts || !mailFolders || !mailMessages) {
    return NextResponse.json({ error: "export_failed" }, { status: 500 });
  }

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
    profile: profile.data,
    mail: {
      accounts: mailAccounts,
      folders: mailFolders,
      messages: mailMessages,
    },
  };

  return new NextResponse(JSON.stringify(body, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${product.slug}-export-${exportedAt.slice(0, 10)}.json"`,
      "Cache-Control": "private, no-store",
    },
  });
}
