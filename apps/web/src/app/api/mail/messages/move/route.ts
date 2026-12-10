import { moveMessages, withImap } from "@repo/integrations/mail/imap";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiContext, apiError, apiJson, mailErrorResponse, parseJson } from "@/lib/server/api";
import { openAccount } from "@/lib/server/mail/accounts";
import { folderByRole } from "@/lib/server/mail/folders";

export const maxDuration = 60;

const body = z.object({
  ids: z.array(z.uuid()).min(1).max(100),
  target: z.union([z.enum(["inbox", "archive", "trash", "junk"]), z.uuid()]),
});

/**
 * Moves messages (Archive, Move to Trash, back to Inbox, Undo). Moving to
 * Trash is not deleting: the message stays in the Trash folder, as in every
 * mail app, and can be moved back. Nothing here deletes mail for good.
 */
export async function POST(request: NextRequest) {
  const context = await apiContext(request, { rateLimit: { action: "mail:move", limit: 120, windowSeconds: 60 } });
  if (context instanceof Response) return context;
  const input = await parseJson(request, body);
  if (!input) return apiError("invalid_request", 400);
  const { supabase } = context;

  const { data: rows } = await supabase.from("mail_messages").select("*").in("id", input.ids);
  if (!rows?.length) return apiError("not_found", 404);
  const { data: sources } = await supabase
    .from("mail_folders")
    .select("id, path")
    .in("id", [...new Set(rows.map((r) => r.folder_id))]);
  const pathOf = new Map((sources ?? []).map((f) => [f.id, f.path]));

  const moved: { id: string | null; from: string }[] = [];
  try {
    for (const accountId of new Set(rows.map((r) => r.account_id))) {
      const destination =
        input.target.length === 36
          ? (
              await supabase
                .from("mail_folders")
                .select("*")
                .eq("id", input.target)
                .eq("account_id", accountId)
                .maybeSingle()
            ).data
          : await folderByRole(supabase, accountId, input.target as "inbox");
      if (!destination) return apiError("no_folder", 409);
      const account = await openAccount(supabase, accountId);
      if (!account) return apiError("not_found", 404);
      const own = rows.filter((r) => r.account_id === accountId && r.folder_id !== destination.id);

      for (const folderId of new Set(own.map((r) => r.folder_id))) {
        const group = own.filter((r) => r.folder_id === folderId);
        const uidMap = await withImap(account.imap, account.login, (client) =>
          moveMessages(
            client,
            pathOf.get(folderId) ?? "INBOX",
            group.map((r) => r.uid),
            destination.path,
          ),
        );
        // Show the result right away: copy the stored metadata to the new place when the server reported the new UID.
        const copies = group
          .filter((r) => uidMap[r.uid])
          .map(({ id: _id, user_id: _user, search: _search, folder_id: _folder, uid, ...rest }) => ({
            ...rest,
            folder_id: destination.id,
            uid: uidMap[uid]!,
          }));
        const { data: inserted } = copies.length
          ? await supabase
              .from("mail_messages")
              .upsert(copies, { onConflict: "folder_id,uid", ignoreDuplicates: true })
              .select("id, uid")
          : { data: [] };
        await supabase
          .from("mail_messages")
          .delete()
          .in(
            "id",
            group.map((r) => r.id),
          );
        for (const r of group) {
          const newUid = uidMap[r.uid];
          moved.push({ id: inserted?.find((i) => i.uid === newUid)?.id ?? null, from: folderId });
        }
      }
    }
  } catch (error) {
    return mailErrorResponse(error);
  }
  return apiJson({ moved });
}
