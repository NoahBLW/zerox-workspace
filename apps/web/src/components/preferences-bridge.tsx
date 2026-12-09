"use client";

import { parseAccentColor, parseThemePreference } from "@repo/core/preferences";
import { useEffect } from "react";
import { savePreferencesAction } from "@/app/[locale]/app/settings/actions";
import {
  applyPreview,
  getAccentColor,
  getThemePreference,
  hasPendingSync,
  isAccountStale,
  setPreferenceSync,
  syncPreferences,
} from "@/lib/client-preferences";
import { getLocaleChoice, writeLocaleCookie } from "@/lib/locale-preference";

/**
 * Connects this device's preferences with the signed-in account.
 *
 * On load, one side wins:
 * - if this device has a change the account has not confirmed yet (saved
 *   while offline, or interrupted by a reload), the device wins and the save
 *   is retried;
 * - if the account values on this page are older than the last change this
 *   device saved (the page was rendered while that save was in flight), the
 *   device keeps its values;
 * - otherwise the account wins, so a new device looks like the others.
 * Afterwards, every change made here is saved to the account.
 *
 * Values are read from storage and cookies directly, never from React state:
 * during hydration React reports server defaults, not this device's values.
 */
export function PreferencesBridge({
  theme,
  accent,
  locale,
  updatedAt,
}: {
  theme: string;
  accent: string;
  locale: string | null;
  updatedAt: string;
}) {
  useEffect(() => {
    setPreferenceSync(savePreferencesAction);

    if (hasPendingSync()) {
      void syncPreferences({ theme: getThemePreference(), accent: getAccentColor(), locale: getLocaleChoice() });
    } else if (!isAccountStale(updatedAt)) {
      applyPreview({ theme: parseThemePreference(theme), accent: parseAccentColor(accent) });
      const accountLocale = locale === "en" || locale === "de" ? locale : "auto";
      if (accountLocale !== getLocaleChoice()) {
        writeLocaleCookie(accountLocale);
        window.location.reload();
      }
    }

    return () => setPreferenceSync(null);
    // Runs once per page load with the server's values; later changes flow the other way.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
