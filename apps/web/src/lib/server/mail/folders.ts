import "server-only";
import type { FolderRole } from "@/lib/mail/types";
import type { Supabase } from "./accounts";

export async function folderByRole(supabase: Supabase, accountId: string, role: FolderRole) {
  const { data } = await supabase
    .from("mail_folders")
    .select("*")
    .eq("account_id", accountId)
    .eq("role", role)
    .maybeSingle();
  return data;
}
