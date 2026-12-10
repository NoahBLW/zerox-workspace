import "server-only";
import { deleteMessage, withImap } from "@repo/integrations/mail/imap";
import type { OpenAccount, Supabase } from "./accounts";

/** Removes a stored draft (mail server and database). Only drafts can be removed this way. */
export async function removeDraft(supabase: Supabase, account: OpenAccount, draftId: string) {
  const { data: row } = await supabase
    .from("mail_messages")
    .select("id, uid, folder_id, is_draft")
    .eq("id", draftId)
    .eq("account_id", account.row.id)
    .maybeSingle();
  if (!row?.is_draft) return false;
  const { data: folder } = await supabase.from("mail_folders").select("path, role").eq("id", row.folder_id).single();
  if (folder?.role !== "drafts") return false;
  await withImap(account.imap, account.login, (client) => deleteMessage(client, folder.path, row.uid));
  await supabase.from("mail_messages").delete().eq("id", row.id);
  return true;
}
