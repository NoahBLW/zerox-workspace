import { ensureSentCopy, setFlags, withImap } from "@repo/integrations/mail/imap";
import { sendMessage } from "@repo/integrations/mail/smtp";
import type { NextRequest } from "next/server";
import { apiContext, apiError, apiJson, mailErrorResponse } from "@/lib/server/api";
import { openAccount } from "@/lib/server/mail/accounts";
import { parseCompose } from "@/lib/server/mail/compose";
import { removeDraft } from "@/lib/server/mail/drafts";
import { folderByRole } from "@/lib/server/mail/folders";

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

    const { messageId, sentCopy } = await sendMessage(account.smtp, account.login, message);

    // After a successful send, everything else is best effort: the message is already on its way.
    const warnings: string[] = [];
    if (!account.row.saves_sent) {
      const sent = await folderByRole(supabase, account.row.id, "sent");
      if (sent) {
        await withImap(account.imap, account.login, (client) =>
          ensureSentCopy(client, sent.path, messageId, sentCopy),
        ).catch(() => warnings.push("sent_copy_failed"));
      } else warnings.push("no_sent_folder");
    }
    if (compose.replyToId) {
      const { data: original } = await supabase
        .from("mail_messages")
        .select("id, uid, folder_id")
        .eq("id", compose.replyToId)
        .single();
      const { data: folder } = original
        ? await supabase.from("mail_folders").select("path").eq("id", original.folder_id).single()
        : { data: null };
      if (original && folder) {
        await withImap(account.imap, account.login, (client) =>
          setFlags(client, folder.path, [original.uid], { answered: true }),
        )
          .then(() => supabase.from("mail_messages").update({ is_answered: true }).eq("id", original.id))
          .catch(() => undefined);
      }
    }
    if (compose.draftId) await removeDraft(supabase, account, compose.draftId).catch(() => undefined);
    return apiJson({ ok: true, warnings });
  } catch (error) {
    return mailErrorResponse(error);
  }
}
