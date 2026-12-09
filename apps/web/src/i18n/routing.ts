import { DEFAULT_LOCALE, LOCALES } from "@repo/core/preferences";
import { defineRouting } from "next-intl/routing";

/**
 * URLs carry no locale prefix (`/app/inbox`, not `/de/app/inbox`). The proxy
 * picks the locale from the NEXT_LOCALE cookie, or from the browser's
 * Accept-Language header when no explicit choice was made, and rewrites the
 * request internally to `/[locale]/…`. Pages therefore stay statically
 * renderable per locale.
 */
export const LOCALE_COOKIE = "NEXT_LOCALE";

export const routing = defineRouting({
  locales: LOCALES,
  defaultLocale: DEFAULT_LOCALE,
  localePrefix: "never",
  localeCookie: {
    name: LOCALE_COOKIE,
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
  },
});
