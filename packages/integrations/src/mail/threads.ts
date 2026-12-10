/**
 * Conversation threading from standard headers (RFC 5322 Message-ID,
 * In-Reply-To, References). All messages that share a root Message-ID belong
 * to one thread; messages without any reference fall back to their own id.
 */

export function normalizeMessageId(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = /<([^<>\s]+)>/.exec(value) ?? /^\s*([^<>\s]+)\s*$/.exec(value);
  return match?.[1]?.toLowerCase() ?? null;
}

export function parseReferences(value: string | string[] | null | undefined): string[] {
  const raw = Array.isArray(value) ? value.join(" ") : (value ?? "");
  return [...raw.matchAll(/<([^<>\s]+)>/g)].map((m) => m[1]!.toLowerCase());
}

const PREFIX = /^\s*((re|aw|fw|fwd|wg|sv|antw|tr|rv)(\[\d+\])?\s*:\s*)+/i;

/** "Re: AW: Fwd: Hello" → "hello", for display grouping and search. */
export function normalizeSubject(subject: string | null | undefined): string {
  return (subject ?? "").replace(PREFIX, "").replace(/\s+/g, " ").trim().toLowerCase();
}

export function threadKey(input: {
  messageId?: string | null;
  inReplyTo?: string | null;
  references?: string | string[] | null;
}): string | null {
  const references = parseReferences(input.references);
  return references[0] ?? normalizeMessageId(input.inReplyTo) ?? normalizeMessageId(input.messageId);
}
