import type { NextRequest } from "next/server";
import { apiContext, apiError, apiJson, mailErrorResponse } from "@/lib/server/api";
import { openAccount } from "@/lib/server/mail/accounts";
import { TooLargeError, sendComposed } from "@/lib/server/mail/backend";
import { parseCompose } from "@/lib/server/mail/compose";
import { removeDraft } from "@/lib/server/mail/drafts";

export const maxDuration = 60;

/**
 * Sends a message. Only ever called by the Send button in the composer: there
 * is no automatic sending, and received mail can never trigger this.
 */
export async function POST(request: NextRequest) {
  const context = await apiContext(request, { rateLimit: { action: "mail:send", limit: 30, windowSeconds: 3600 } });
  if (context instanceof Response) return context;
  const { supabase } = context;
  const formData = await request.formData().catch(() => null);
  if (!formData) return apiError("invalid_request", 400);

  try {
    const compose = await parseCompose(formData, supabase, (id) => openAccount(supabase, id), {
      requireRecipients: true,
    });
    if (typeof compose === "string") return apiJson({ error: compose }, compose === "not_found" ? 404 : 400);
    const { account, message } = compose;

    let replyTo = null;
    if (compose.replyToId) {
      const { data: original } = await supabase
        .from("mail_messages")
        .select("id, uid, remote_id, folder_id")
        .eq("id", compose.replyToId)
        .eq("account_id", account.row.id)
        .maybeSingle();
      const { data: folder } = original
        ? await supabase.from("mail_folders").select("*").eq("id", original.folder_id).single()
        : { data: null };
      if (original && folder) replyTo = { ...original, folder };
    }

    const warnings = await sendComposed(supabase, account, message, replyTo);
    if (compose.draftId) await removeDraft(supabase, account, compose.draftId).catch(() => undefined);
    return apiJson({ ok: true, warnings });
  } catch (error) {
    if (error instanceof TooLargeError) return apiJson({ error: "too_large" }, 400);
    return mailErrorResponse(error);
  }
}
