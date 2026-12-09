import type { Locale } from "@repo/core/preferences";
import { notFound } from "next/navigation";
import { hasLocale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { routing } from "./routing";

/**
 * Reads the [locale] route param, rejects unknown locales with a 404 and
 * enables static rendering for the request (next-intl's setRequestLocale).
 */
export async function resolveLocale(params: Promise<{ locale: string }>): Promise<Locale> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  return locale;
}
