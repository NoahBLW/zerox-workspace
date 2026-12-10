import { snippetFrom } from "@repo/integrations/mail/sanitize";
import type { NextRequest } from "next/server";
import { apiContext, apiError, apiJson, mailErrorResponse } from "@/lib/server/api";
import { openAccount } from "@/lib/server/mail/accounts";
import { TooLargeError, saveDraftRemote } from "@/lib/server/mail/backend";
import { parseCompose } from "@/lib/server/mail/compose";
import { removeDraft } from "@/lib/server/mail/drafts";
import { folderByRole } from "@/lib/server/mail/folders";

export const maxDuration = 60;

/** Saves the composer's content to the account's Drafts folder, replacing the previous version. */
export async function POST(request: NextRequest) {
  const context = await apiContext(request, { rateLimit: { action: "mail:draft", limit: 120, windowSeconds: 3600 } });
  if (context instanceof Response) return context;
  const { supabase } = context;
  const formData = await request.formData().catch(() => null);
  if (!formData) return apiError("invalid_request", 400);

  try {
    const compose = await parseCompose(formData, supabase, (id) => openAccount(supabase, id), {
      requireRecipients: false,
    });
    if (typeof compose === "string") return apiJson({ error: compose }, compose === "not_found" ? 404 : 400);
    const { account, message } = compose;
    const drafts = await folderByRole(supabase, account.row.id, "drafts");
    if (!drafts) return apiError("no_folder", 409);

    let replyToRemoteId: string | null = null;
    if (compose.replyToId) {
      const { data: original } = await supabase
        .from("mail_messages")
        .select("remote_id")
        .eq("id", compose.replyToId)
        .maybeSingle();
      replyToRemoteId = original?.remote_id ?? null;
    }
    const { identity, messageId, size } = await saveDraftRemote(account, drafts, message, replyToRemoteId);

    let draftId: string | null = null;
    if (identity) {
      const { data } = await supabase
        .from("mail_messages")
        .insert({
          account_id: account.row.id,
          folder_id: drafts.id,
          ...identity,
          message_id: messageId,
          thread_key: message.references?.[0] ?? messageId,
          in_reply_to: message.inReplyTo ?? null,
          subject: message.subject || null,
          from_name: message.from.name,
          from_address: message.from.address,
          to_addresses: message.to,
          cc_addresses: message.cc,
          received_at: new Date().toISOString(),
          snippet: snippetFrom(message.text, 280) || null,
          is_seen: true,
          is_draft: true,
          has_attachments: message.attachments.length > 0,
          size_bytes: size,
        })
        .select("id")
        .single();
      draftId = data?.id ?? null;
    }
    if (compose.draftId) await removeDraft(supabase, account, compose.draftId).catch(() => undefined);
    return apiJson({ draftId });
  } catch (error) {
    if (error instanceof TooLargeError) return apiJson({ error: "too_large" }, 400);
    return mailErrorResponse(error);
  }
}
