import addressparser from "nodemailer/lib/addressparser";
import type { Address } from "./imap";

/** Helpers shared by the Gmail and Graph adapters for turning provider data into the stored shape. */

export const cut = (value: string | null | undefined, max: number) => (value ? value.slice(0, max) : null);

export function toIso(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined || value === "") return null;
  const date = new Date(typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** Parses an address header value ("Avery <avery@example.com>, …"). */
export function parseAddresses(value: string | null | undefined, max = 50): Address[] {
  if (!value) return [];
  return addressparser(value, { flatten: true })
    .filter((entry) => Boolean(entry.address))
    .slice(0, max)
    .map((entry) => ({ name: cut(entry.name.trim(), 256), address: entry.address.slice(0, 254).toLowerCase() }));
}

export function toAddress(entry: { name?: string | null; address?: string | null } | null | undefined): Address | null {
  if (!entry?.address) return null;
  return { name: cut(entry.name?.trim(), 256), address: entry.address.slice(0, 254).toLowerCase() };
}

export const INLINE_IMAGE_LIMIT = 1024 * 1024;
export const INLINE_TOTAL_LIMIT = 4 * 1024 * 1024;
export const INLINE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
export const BODY_LIMIT = 2 * 1024 * 1024;

/** Content-IDs referenced as `cid:` in an HTML body, lower-cased. */
export function referencedCids(html: string | null): Set<string> {
  if (!html) return new Set();
  return new Set([...html.matchAll(/cid:([^"'\s)>]+)/gi)].map((m) => decodeURIComponent(m[1]!).toLowerCase()));
}

export function bufferStream(data: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(data);
      controller.close();
    },
  });
}
