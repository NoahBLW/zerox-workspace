import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiContext, apiError, apiJson, mailErrorResponse, parseJson } from "@/lib/server/api";
import { openAccount } from "@/lib/server/mail/accounts";
import { moveRows } from "@/lib/server/mail/backend";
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
    .select("*")
    .in("id", [...new Set(rows.map((r) => r.folder_id))]);
  const folderOf = new Map((sources ?? []).map((f) => [f.id, f]));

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
        const source = folderOf.get(folderId);
        if (!source) continue;
        const group = own.filter((r) => r.folder_id === folderId);
        const result = await moveRows(account, source, group, destination);
        // Show the result right away: copy the stored metadata to the new place when the server reported the new identity.
        const copies = group.flatMap(({ id, user_id: _user, search: _search, folder_id: _folder, ...rest }) => {
          const identity = result.moved.get(id);
          return identity ? [{ ...rest, ...identity, folder_id: destination.id }] : [];
        });
        const byUid = copies.filter((c) => c.uid !== null);
        const byRemote = copies.filter((c) => c.remote_id !== null);
        if (byUid.length)
          await supabase.from("mail_messages").upsert(byUid, { onConflict: "folder_id,uid", ignoreDuplicates: true });
        if (byRemote.length)
          await supabase
            .from("mail_messages")
            .upsert(byRemote, { onConflict: "folder_id,remote_id", ignoreDuplicates: true });
        // Ids of the copies, including ones that were already stored there (Gmail's All Mail).
        const [uids, remoteIds] = [byUid.map((c) => c.uid!), byRemote.map((c) => c.remote_id!)];
        const { data: placed } = await supabase
          .from("mail_messages")
          .select("id, uid, remote_id")
          .eq("folder_id", destination.id)
          .or(
            [
              uids.length ? `uid.in.(${uids.join(",")})` : null,
              remoteIds.length ? `remote_id.in.(${remoteIds.map((id) => `"${id}"`).join(",")})` : null,
            ]
              .filter(Boolean)
              .join(",") || "id.is.null",
          );
        if (!result.sourceKeepsCopy) {
          await supabase
            .from("mail_messages")
            .delete()
            .in(
              "id",
              group.map((r) => r.id),
            );
        }
        for (const r of group) {
          const identity = result.moved.get(r.id);
          const copy = identity
            ? placed?.find((p) => (identity.uid !== null ? p.uid === identity.uid : p.remote_id === identity.remote_id))
            : undefined;
          moved.push({ id: copy?.id ?? null, from: folderId });
        }
      }
    }
  } catch (error) {
    return mailErrorResponse(error);
  }
  return apiJson({ moved });
}
