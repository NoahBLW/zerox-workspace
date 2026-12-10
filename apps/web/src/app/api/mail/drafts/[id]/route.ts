import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiContext, apiError, apiJson, mailErrorResponse } from "@/lib/server/api";
import { openAccount } from "@/lib/server/mail/accounts";
import { removeDraft } from "@/lib/server/mail/drafts";

type Params = { params: Promise<{ id: string }> };

/** Deletes a draft for good. Only after the person chose Delete Draft; other messages cannot be deleted here. */
export async function DELETE(request: NextRequest, { params }: Params) {
  const context = await apiContext(request, { rateLimit: { action: "mail:draft", limit: 120, windowSeconds: 3600 } });
  if (context instanceof Response) return context;
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) return apiError("invalid_request", 400);
  const { data: row } = await context.supabase
    .from("mail_messages")
    .select("account_id")
    .eq("id", id.data)
    .maybeSingle();
  if (!row) return apiError("not_found", 404);
  try {
    const account = await openAccount(context.supabase, row.account_id);
    if (!account) return apiError("not_found", 404);
    return (await removeDraft(context.supabase, account, id.data)) ? apiJson({ ok: true }) : apiError("not_found", 404);
  } catch (error) {
    return mailErrorResponse(error);
  }
}
