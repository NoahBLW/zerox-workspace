import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiContext } from "@/lib/server/api";
import { loadContent, renderHtml } from "@/lib/server/mail/messages";

export const maxDuration = 60;

type Params = { params: Promise<{ id: string }> };

/**
 * The HTML body of a received message as its own document, shown in a
 * sandboxed iframe. Received mail is untrusted: it is sanitized, and the
 * Content-Security-Policy (set in next.config.ts for this path) forbids
 * scripts, forms, frames and every network request except images the person
 * chose to load. The sandbox has no allow-scripts, so even markup that slipped
 * through sanitizing cannot run.
 */
const page = (body: string) => `<!doctype html>
<html><head><meta charset="utf-8"><meta name="color-scheme" content="light"><base target="_blank">
<style>
html{background:#fff}
body{margin:0;padding:20px;color:#1d1d1f;font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;overflow-wrap:anywhere}
img{max-width:100%;height:auto}
img[data-remote-src]{display:none}
table{max-width:100%}
pre{white-space:pre-wrap}
blockquote{margin:0 0 0 8px;padding-left:12px;border-left:2px solid #d2d2d7;color:#515154}
</style></head><body>${body}</body></html>`;

const plain = (status: number) =>
  new Response(page(""), {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store" },
  });

export async function GET(request: NextRequest, { params }: Params) {
  const context = await apiContext(request);
  if (context instanceof Response) return plain(context.status);
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) return plain(400);
  try {
    const loaded = await loadContent(context.supabase, context.userId, id.data);
    if (!loaded?.content.html) return plain(404);
    const { html } = renderHtml(loaded.content, request.nextUrl.searchParams.get("images") === "remote");
    return new Response(page(html), {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "private, no-store",
        "Referrer-Policy": "no-referrer",
      },
    });
  } catch {
    return plain(502);
  }
}
