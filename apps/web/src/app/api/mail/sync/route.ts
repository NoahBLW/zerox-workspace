import type { NextRequest } from "next/server";
import { z } from "zod";
import type { SyncResponse } from "@/lib/mail/types";
import { apiContext, apiError, apiJson, mailErrorCode, parseJson } from "@/lib/server/api";
import { markAccount, openAccount } from "@/lib/server/mail/accounts";
import { syncAccount } from "@/lib/server/mail/sync";

export const maxDuration = 60;

const body = z.object({ accountId: z.uuid().optional(), folderId: z.uuid().optional() });

/** Fetches what changed on the mail servers since the last sync. Bounded per call; `more` asks for another call. */
export async function POST(request: NextRequest) {
  const context = await apiContext(request, { rateLimit: { action: "mail:sync", limit: 60, windowSeconds: 600 } });
  if (context instanceof Response) return context;
  const input = await parseJson(request, body);
  if (!input) return apiError("invalid_request", 400);
  const { supabase } = context;

  let accounts = supabase.from("mail_accounts").select("id");
  if (input.accountId) accounts = accounts.eq("id", input.accountId);
  if (input.folderId) {
    const { data: folder } = await supabase
      .from("mail_folders")
      .select("account_id")
      .eq("id", input.folderId)
      .maybeSingle();
    if (!folder) return apiError("not_found", 404);
    accounts = accounts.eq("id", folder.account_id);
  }
  const { data: ids } = await accounts;

  const response: SyncResponse = { changed: false, more: false, errors: [] };
  // Accounts sync in parallel; one failing account does not stop the others.
  await Promise.all(
    (ids ?? []).map(async ({ id }) => {
      try {
        const account = await openAccount(supabase, id);
        if (!account) return;
        const result = await syncAccount(supabase, account, { folderId: input.folderId });
        response.changed ||= result.changed;
        response.more ||= result.more;
        await markAccount(supabase, id, null);
      } catch (error) {
        const code = mailErrorCode(error);
        response.errors.push({ accountId: id, code });
        await markAccount(supabase, id, code);
      }
    }),
  );
  return apiJson(response);
}
