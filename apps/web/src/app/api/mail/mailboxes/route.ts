import type { NextRequest } from "next/server";
import { apiContext, apiJson, mailErrorResponse } from "@/lib/server/api";
import { loadMailboxes } from "@/lib/server/mail/accounts";

/** Accounts and folders with unread counts, from the database only (no mail server round trip). */
export async function GET(request: NextRequest) {
  const context = await apiContext(request);
  if (context instanceof Response) return context;
  try {
    return apiJson(await loadMailboxes(context.supabase));
  } catch (error) {
    return mailErrorResponse(error);
  }
}
