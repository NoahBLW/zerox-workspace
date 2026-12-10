import type { NextRequest } from "next/server";
import { z } from "zod";
import type { MessageListResponse } from "@/lib/mail/types";
import { apiContext, apiError, apiJson, mailErrorResponse, parseJson } from "@/lib/server/api";
import { openAccount } from "@/lib/server/mail/accounts";
import { changeFlags } from "@/lib/server/mail/backend";
import { searchQuery } from "@/lib/mail/search";
import { LIST_COLUMNS, toListItem, uniqueMessages } from "@/lib/server/mail/messages";

const PAGE = 60;

const listQuery = z.object({
  mailbox: z.union([z.literal("inbox"), z.literal("flagged"), z.string().regex(/^folder:[0-9a-f-]{36}$/)]),
  scope: z.enum(["mailbox", "all"]).default("mailbox"),
  q: z.string().max(200).optional(),
  cursor: z
    .string()
    .regex(/^[0-9T:.+-]{10,40}Z?\|[0-9a-f-]{36}$/i)
    .optional(),
});

export async function GET(request: NextRequest) {
  const context = await apiContext(request);
  if (context instanceof Response) return context;
  const parsed = listQuery.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!parsed.success) return apiError("invalid_request", 400);
  const { mailbox, scope, q, cursor } = parsed.data;
  const { supabase } = context;

  let query = supabase.from("mail_messages").select(LIST_COLUMNS);
  const search = q ? searchQuery(q) : null;
  if (!(search && scope === "all")) {
    if (mailbox === "inbox") {
      const { data: inboxes } = await supabase.from("mail_folders").select("id").eq("role", "inbox");
      query = query.in(
        "folder_id",
        (inboxes ?? []).map((f) => f.id),
      );
    } else if (mailbox === "flagged") {
      const { data: excluded } = await supabase.from("mail_folders").select("id").in("role", ["trash", "junk"]);
      query = query.eq("is_flagged", true);
      if (excluded?.length) query = query.not("folder_id", "in", `(${excluded.map((f) => f.id).join(",")})`);
    } else {
      query = query.eq("folder_id", mailbox.slice("folder:".length));
    }
  }
  if (search) query = query.textSearch("search", search, { config: "simple" });
  if (cursor) {
    const [receivedAt, id] = cursor.split("|") as [string, string];
    query = query.or(`received_at.lt.${receivedAt},and(received_at.eq.${receivedAt},id.lt.${id})`);
  }
  const { data, error } = await query
    .order("received_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(PAGE);
  if (error) return apiError("failed", 500);
  const rows = data ?? [];
  const last = rows.at(-1);
  const body: MessageListResponse = {
    // Views across folders (Flagged, search in all mailboxes) would otherwise show Gmail messages twice.
    items: uniqueMessages(rows).map(toListItem),
    next: rows.length === PAGE && last ? `${last.received_at}|${last.id}` : null,
  };
  return apiJson(body);
}

const flagsBody = z
  .object({
    ids: z.array(z.uuid()).min(1).max(100),
    seen: z.boolean().optional(),
    flagged: z.boolean().optional(),
  })
  .refine((body) => body.seen !== undefined || body.flagged !== undefined);

/** Read status and flags: changed on the mail server first, then stored. */
export async function PATCH(request: NextRequest) {
  const context = await apiContext(request, { rateLimit: { action: "mail:flags", limit: 240, windowSeconds: 60 } });
  if (context instanceof Response) return context;
  const body = await parseJson(request, flagsBody);
  if (!body) return apiError("invalid_request", 400);
  const { supabase } = context;

  const { data: rows } = await supabase
    .from("mail_messages")
    .select("id, uid, remote_id, account_id, folder_id")
    .in("id", body.ids);
  if (!rows?.length) return apiError("not_found", 404);
  const { data: folders } = await supabase
    .from("mail_folders")
    .select("*")
    .in("id", [...new Set(rows.map((r) => r.folder_id))]);
  const folderOf = new Map((folders ?? []).map((f) => [f.id, f]));

  try {
    for (const accountId of new Set(rows.map((r) => r.account_id))) {
      const account = await openAccount(supabase, accountId);
      if (!account) return apiError("not_found", 404);
      const own = rows.filter((r) => r.account_id === accountId);
      const groups = [...new Set(own.map((r) => r.folder_id))].flatMap((folderId) => {
        const folder = folderOf.get(folderId);
        return folder ? [{ folder, rows: own.filter((r) => r.folder_id === folderId) }] : [];
      });
      await changeFlags(account, groups, { seen: body.seen, flagged: body.flagged });
    }
  } catch (error) {
    return mailErrorResponse(error);
  }
  await supabase
    .from("mail_messages")
    .update({
      ...(body.seen === undefined ? {} : { is_seen: body.seen }),
      ...(body.flagged === undefined ? {} : { is_flagged: body.flagged }),
    })
    .in(
      "id",
      rows.map((r) => r.id),
    );
  return apiJson({ ok: true });
}
