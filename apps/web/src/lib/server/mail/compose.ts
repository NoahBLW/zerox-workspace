import "server-only";
import { parseAddressList } from "@repo/integrations/mail/addresses";
import type { OutgoingAttachment, OutgoingMessage } from "@repo/integrations/mail/smtp";
import { z } from "zod";
import type { OpenAccount, Supabase } from "./accounts";

/**
 * Validation of the compose form (send and save draft). Requests to serverless
 * functions are limited to 4.5 MB in total, so attachments are capped at 4 MB.
 */
export const ATTACHMENT_LIMIT_BYTES = 4 * 1024 * 1024;
const MAX_ATTACHMENTS = 10;
const MESSAGE_ID = /^[^\s<>]+@[^\s<>]+$/;

const fields = z.object({
  accountId: z.uuid(),
  to: z.string().max(10_000),
  cc: z.string().max(10_000),
  bcc: z.string().max(10_000),
  subject: z.string().max(998),
  text: z.string().max(500_000),
  replyToId: z.union([z.uuid(), z.literal("")]),
  draftId: z.union([z.uuid(), z.literal("")]),
});

export type ComposeError = "invalid_request" | "invalid_recipients" | "no_recipients" | "too_large" | "not_found";

export interface ParsedCompose {
  account: OpenAccount;
  message: OutgoingMessage;
  replyToId: string | null;
  draftId: string | null;
}

const text = (formData: FormData, name: string) => {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
};

export async function parseCompose(
  formData: FormData,
  supabase: Supabase,
  open: (accountId: string) => Promise<OpenAccount | null>,
  options: { requireRecipients: boolean },
): Promise<ParsedCompose | ComposeError> {
  const parsed = fields.safeParse({
    accountId: text(formData, "accountId"),
    to: text(formData, "to"),
    cc: text(formData, "cc"),
    bcc: text(formData, "bcc"),
    subject: text(formData, "subject").replace(/[\r\n]+/g, " "),
    text: text(formData, "text"),
    replyToId: text(formData, "replyToId"),
    draftId: text(formData, "draftId"),
  });
  if (!parsed.success) return "invalid_request";
  const data = parsed.data;

  const to = parseAddressList(data.to);
  const cc = parseAddressList(data.cc);
  const bcc = parseAddressList(data.bcc);
  if (!to || !cc || !bcc) return "invalid_recipients";
  if (options.requireRecipients && to.length + cc.length + bcc.length === 0) return "no_recipients";
  if (to.length + cc.length + bcc.length > 50) return "invalid_recipients";

  const files = formData
    .getAll("attachments")
    .filter((value): value is File => value instanceof File && value.size > 0);
  if (files.length > MAX_ATTACHMENTS) return "too_large";
  if (files.reduce((sum, file) => sum + file.size, 0) > ATTACHMENT_LIMIT_BYTES) return "too_large";
  const attachments: OutgoingAttachment[] = await Promise.all(
    files.map(async (file) => ({
      filename: file.name.replace(/[\r\n"\\/]/g, "_").slice(0, 255) || "attachment",
      contentType: /^[\w.+-]+\/[\w.+-]+$/.test(file.type) ? file.type : "application/octet-stream",
      content: Buffer.from(await file.arrayBuffer()),
    })),
  );

  const account = await open(data.accountId);
  if (!account) return "not_found";

  // Threading headers come from the stored original, never from the client.
  let inReplyTo: string | null = null;
  let references: string[] = [];
  if (data.replyToId) {
    const { data: original } = await supabase
      .from("mail_messages")
      .select("message_id, thread_key, in_reply_to")
      .eq("id", data.replyToId)
      .maybeSingle();
    if (!original) return "not_found";
    if (original.message_id) {
      inReplyTo = original.message_id;
      // Outlook accounts group by conversation id, which is not a Message-ID and never goes into a header.
      references = [
        ...new Set(
          [original.thread_key, original.in_reply_to, original.message_id].filter(
            (v): v is string => typeof v === "string" && MESSAGE_ID.test(v),
          ),
        ),
      ];
    }
  }

  return {
    account,
    replyToId: data.replyToId || null,
    draftId: data.draftId || null,
    message: {
      from: { name: account.row.sender_name ?? account.row.display_name, address: account.row.email_address },
      to,
      cc,
      bcc,
      subject: data.subject,
      text: data.text,
      inReplyTo,
      references,
      attachments,
    },
  };
}
