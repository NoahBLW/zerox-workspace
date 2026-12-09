"use client";

import { parseLocale, type Locale } from "@repo/core/preferences";
import { useSyncExternalStore } from "react";
import { LOCALE_COOKIE as COOKIE } from "@/i18n/routing";

export type LocaleChoice = Locale | "auto";

let cached: LocaleChoice | undefined;

// Reading document.cookie is synchronous and comparatively slow; the value only changes
// through setLocaleChoice, which reloads the page, so reading it once per page is enough.
function readChoice(): LocaleChoice {
  if (cached === undefined) {
    const match = document.cookie.split("; ").find((part) => part.startsWith(`${COOKIE}=`));
    cached = parseLocale(match?.slice(COOKIE.length + 1)) ?? "auto";
  }
  return cached;
}

/**
 * The explicit language choice, or "auto" when the browser's Accept-Language
 * decides. The choice is a first-party cookie because the server (proxy) needs
 * it to pick the language before rendering.
 */
export function useLocaleChoice(): LocaleChoice {
  return useSyncExternalStore(
    () => () => {},
    readChoice,
    () => "auto",
  );
}

export function setLocaleChoice(choice: LocaleChoice) {
  const attributes = "path=/; samesite=lax";
  document.cookie =
    choice === "auto"
      ? `${COOKIE}=; max-age=0; ${attributes}`
      : `${COOKIE}=${choice}; max-age=${60 * 60 * 24 * 365}; ${attributes}`;
  // A full reload re-renders every server component and <html lang> in the new language.
  window.location.reload();
}
