import { streamAttachment } from "@repo/integrations/mail/imap";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiContext, apiError, mailErrorResponse } from "@/lib/server/api";
import { openAccount } from "@/lib/server/mail/accounts";
import { loadMessage } from "@/lib/server/mail/messages";

export const maxDuration = 60;

type Params = { params: Promise<{ id: string; part: string }> };

const MAX_BYTES = 50 * 1024 * 1024;

/** ASCII fallback plus the RFC 5987 UTF-8 name, so any file name survives. */
function disposition(filename: string) {
  const ascii = filename.replace(/[^\x20-\x7e]|["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

/**
 * Downloads one attachment, streamed from the mail server. Always served as a
 * download (never rendered in the app's origin) and as an opaque type.
 */
export async function GET(request: NextRequest, { params }: Params) {
  const context = await apiContext(request, {
    rateLimit: { action: "mail:attachment", limit: 120, windowSeconds: 600 },
  });
  if (context instanceof Response) return context;
  const raw = await params;
  const id = z.uuid().safeParse(raw.id);
  const part = z
    .string()
    .regex(/^\d+(\.\d+){0,9}$/)
    .safeParse(raw.part);
  if (!id.success || !part.success) return apiError("invalid_request", 400);

  const loaded = await loadMessage(context.supabase, context.userId, id.data);
  if (!loaded) return apiError("not_found", 404);
  try {
    const account = await openAccount(context.supabase, loaded.row.account_id);
    if (!account) return apiError("not_found", 404);
    const file = await streamAttachment(
      account.imap,
      account.login,
      loaded.folder.path,
      loaded.row.uid,
      part.data,
      MAX_BYTES,
    );
    if (!file) return apiError("not_found", 404);
    return new Response(file.stream, {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": disposition(file.meta.filename ?? `attachment-${part.data}`),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return mailErrorResponse(error);
  }
}
