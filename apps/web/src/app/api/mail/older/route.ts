import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiContext, apiError, apiJson, mailErrorResponse, parseJson } from "@/lib/server/api";
import { openAccount } from "@/lib/server/mail/accounts";
import { syncOlder } from "@/lib/server/mail/sync";

export const maxDuration = 60;

/** Loads the next batch of older messages of one folder, when the person scrolls to the end of the list. */
export async function POST(request: NextRequest) {
  const context = await apiContext(request, { rateLimit: { action: "mail:older", limit: 60, windowSeconds: 600 } });
  if (context instanceof Response) return context;
  const input = await parseJson(request, z.object({ folderId: z.uuid() }));
  if (!input) return apiError("invalid_request", 400);
  const { data: folder } = await context.supabase
    .from("mail_folders")
    .select("*")
    .eq("id", input.folderId)
    .maybeSingle();
  if (!folder) return apiError("not_found", 404);
  try {
    const account = await openAccount(context.supabase, folder.account_id);
    if (!account) return apiError("not_found", 404);
    return apiJson(await syncOlder(context.supabase, account, folder));
  } catch (error) {
    return mailErrorResponse(error);
  }
}
