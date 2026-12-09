import "server-only";
import { headers } from "next/headers";
import { siteUrl } from "@/lib/site-url";

/**
 * Origin for links in authentication e-mails. Production always uses the
 * configured site URL, so a forged Host header cannot change where e-mail links
 * point. Elsewhere (local, preview) the request's own origin is used; Supabase
 * only accepts redirect targets on its allow list either way.
 */
export async function appOrigin(): Promise<string> {
  if (process.env.VERCEL_ENV === "production") return siteUrl().origin;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  if (!host) return siteUrl().origin;
  const proto = h.get("x-forwarded-proto") ?? (/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) ? "http" : "https");
  return `${proto}://${host}`;
}
