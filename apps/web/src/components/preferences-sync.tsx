"use client";

import { useEffect } from "react";
import { startPreferencesSync } from "@/lib/client-preferences";

/** Follows OS appearance changes and preference changes from other tabs. Renders nothing. */
export function PreferencesSync() {
  useEffect(() => startPreferencesSync(), []);
  return null;
}
