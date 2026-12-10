import sanitizeHtml from "sanitize-html";

/**
 * Received HTML mail is untrusted content. It is sanitized here and then shown
 * in a sandboxed iframe without scripts and with its own strict
 * Content-Security-Policy (see the reader component) — two independent layers.
 *
 * - Scripts, event handlers, forms, frames, objects and `javascript:` URLs are removed.
 * - Links open in a new tab without referrer or opener.
 * - Remote images are blocked by default: loading them tells the sender that
 *   and when the message was read, plus the reader's IP address. They are kept
 *   as `data-remote-src` so the person can choose to load them.
 */

export interface SanitizedHtml {
  html: string;
  blockedImages: number;
}

const ALLOWED_TAGS = [
  ...sanitizeHtml.defaults.allowedTags,
  "img",
  "style",
  "font",
  "center",
  "span",
  "u",
  "s",
  "del",
  "ins",
  "sub",
  "sup",
  "small",
  "big",
  "hr",
  "colgroup",
  "col",
];

export function sanitizeEmailHtml(html: string, options: { allowRemoteImages?: boolean } = {}): SanitizedHtml {
  let blockedImages = 0;
  const clean = sanitizeHtml(html, {
    allowedTags: ALLOWED_TAGS,
    disallowedTagsMode: "discard",
    allowedAttributes: {
      "*": ["style", "align", "valign", "width", "height", "bgcolor", "color", "dir", "lang", "title", "class"],
      a: ["href", "name", "target", "rel"],
      img: ["src", "alt", "width", "height", "data-remote-src", "border"],
      table: ["border", "cellpadding", "cellspacing", "role"],
      td: ["colspan", "rowspan", "nowrap"],
      th: ["colspan", "rowspan", "scope"],
      font: ["face", "size", "color"],
      col: ["span", "width"],
    },
    allowedSchemes: ["http", "https", "mailto", "tel"],
    allowedSchemesByTag: { img: ["data", "cid", "http", "https"] },
    allowProtocolRelative: false,
    // <style> is kept for layout; the iframe's CSP still blocks any remote URL it references.
    allowVulnerableTags: true,
    transformTags: {
      a: (tagName, attribs) => ({
        tagName,
        attribs: { ...attribs, target: "_blank", rel: "noopener noreferrer nofollow" },
      }),
      img: (tagName, attribs) => {
        const src = attribs.src ?? "";
        if (/^https?:/i.test(src) && !options.allowRemoteImages) {
          blockedImages++;
          const { src: _remote, ...rest } = attribs;
          return { tagName, attribs: { ...rest, "data-remote-src": src } };
        }
        return { tagName, attribs };
      },
    },
    exclusiveFilter: (frame) => frame.tag === "style" && /@import/i.test(frame.text),
  });
  return { html: clean, blockedImages };
}

/** Plain text → safe HTML paragraphs, for messages without an HTML part. */
export function textToHtml(text: string): string {
  const escaped = text.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
  const linked = escaped.replace(
    /\bhttps?:\/\/[^\s<]+[^\s<.,;:!?)\]'"]/g,
    (url) => `<a href="${url}" target="_blank" rel="noopener noreferrer nofollow">${url}</a>`,
  );
  return `<div style="white-space: pre-wrap">${linked}</div>`;
}

/** A short, single-line preview for message lists. */
export function snippetFrom(text: string | null | undefined, max = 200): string {
  const line = (text ?? "").replace(/^>.*$/gm, "").replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}
