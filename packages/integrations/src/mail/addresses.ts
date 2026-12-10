import addressparser from "nodemailer/lib/addressparser";
import type { Address } from "./imap";

/**
 * Parses an address field as people type it ("Avery <avery@example.com>, b@example.org").
 * Returns null when any entry is not a plausible address, so nothing is sent
 * to a recipient the person did not mean.
 */
const ADDRESS = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;

export function parseAddressList(input: string, max = 50): Address[] | null {
  if (/[\r\n]/.test(input)) return null;
  if (!input.trim()) return [];
  const parsed = addressparser(input, { flatten: true });
  const result: Address[] = [];
  for (const entry of parsed) {
    const address = entry.address.trim().toLowerCase();
    if (!ADDRESS.test(address) || address.length > 254) return null;
    result.push({ name: entry.name.trim().slice(0, 256) || null, address });
  }
  return result.length <= max ? result : null;
}
