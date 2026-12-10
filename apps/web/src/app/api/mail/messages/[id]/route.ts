import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiContext, apiError, apiJson, mailErrorResponse } from "@/lib/server/api";
import { messageDetail } from "@/lib/server/mail/messages";

export const maxDuration = 60;

type Params = { params: Promise<{ id: string }> };

/** One message: metadata, plain text, attachment list and its conversation. Fetched from the mail server. */
export async function GET(request: NextRequest, { params }: Params) {
  const context = await apiContext(request, { rateLimit: { action: "mail:read", limit: 300, windowSeconds: 300 } });
  if (context instanceof Response) return context;
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) return apiError("invalid_request", 400);
  try {
    const detail = await messageDetail(context.supabase, context.userId, id.data);
    return detail ? apiJson(detail) : apiError("not_found", 404);
  } catch (error) {
    return mailErrorResponse(error);
  }
}
