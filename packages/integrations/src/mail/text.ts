import sanitizeHtml from "sanitize-html";

/**
 * Decoding of raw MIME body parts (as fetched for previews): transfer encoding
 * first, then the charset. `partial` input may end anywhere, so incomplete
 * base64 quads and soft line breaks are dropped instead of producing garbage.
 */

function decodeQuotedPrintable(input: string): Buffer {
  const bytes: number[] = [];
  const text = input.replace(/=\r?\n/g, "");
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (char === "=" && /^[0-9a-f]{2}$/i.test(text.slice(i + 1, i + 3))) {
      bytes.push(parseInt(text.slice(i + 1, i + 3), 16));
      i += 2;
    } else if (char === "=" && i >= text.length - 2) {
      break; // cut in the middle of an escape
    } else {
      for (const byte of Buffer.from(char, "utf8")) bytes.push(byte);
    }
  }
  return Buffer.from(bytes);
}

function decodeBase64(input: string, partial: boolean): Buffer {
  let clean = input.replace(/[^a-z0-9+/=]/gi, "");
  if (partial) clean = clean.slice(0, clean.length - (clean.length % 4));
  return Buffer.from(clean, "base64");
}

function decodeCharset(bytes: Buffer, charset: string | undefined): string {
  const label = (charset ?? "utf-8").trim().toLowerCase();
  try {
    // fatal: false replaces invalid sequences (also a multi-byte character cut at the end).
    return new TextDecoder(label === "us-ascii" ? "utf-8" : label, { fatal: false }).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

export function decodeTextPart(
  raw: Buffer,
  encoding: string | undefined,
  charset: string | undefined,
  partial = false,
): string {
  const transfer = (encoding ?? "7bit").toLowerCase();
  const bytes =
    transfer === "base64"
      ? decodeBase64(raw.toString("latin1"), partial)
      : transfer === "quoted-printable"
        ? decodeQuotedPrintable(raw.toString("latin1"))
        : raw;
  return decodeCharset(bytes, charset);
}

/** Readable text from (possibly truncated) HTML, for previews only. */
export function htmlToText(html: string): string {
  const withoutHidden = html.replace(/<(style|script|head|title)[^>]*>[\s\S]*?(<\/\1>|$)/gi, " ");
  const text = sanitizeHtml(withoutHidden, { allowedTags: [], allowedAttributes: {} });
  return text
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]*$/, "");
}
