"use client";

import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect } from "react";
import { reapplyStoredPreferences, startPreferencesSync } from "@/lib/client-preferences";

/**
 * Keeps <html> in line with this device's preferences: after every navigation
 * (before paint) and when the OS appearance or another tab changes them.
 * Renders nothing.
 */
export function PreferencesSync() {
  const pathname = usePathname();
  useLayoutEffect(() => reapplyStoredPreferences(), [pathname]);
  useEffect(() => startPreferencesSync(), []);
  return null;
}
