"use client";

import {
  DEFAULT_ACCENT,
  DEFAULT_SIDEBAR_STATE,
  DEFAULT_THEME,
  clampSidebarWidth,
  parseAccentColor,
  parseSidebarState,
  parseThemePreference,
  type AccentColor,
  type SidebarState,
  type ThemePreference,
} from "@repo/core/preferences";
import { product, storageKey } from "@repo/core/product";
import { useSyncExternalStore } from "react";

/**
 * Browser-local preferences (theme, accent, sidebar).
 *
 * Until accounts exist (phase 2) these live in localStorage. The store applies
 * changes to <html> immediately and notifies React through
 * useSyncExternalStore, so every component reads one consistent value and
 * server rendering uses the documented defaults.
 */

const KEYS = {
  theme: storageKey("theme"),
  accent: storageKey("accent"),
  sidebar: storageKey("sidebar"),
} as const;

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

function readRaw(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeRaw(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Storage can be unavailable (private mode, quota); the in-page state still updates.
  }
}

const root = () => document.documentElement;

// --- Theme --------------------------------------------------------------------------------------

export function getThemePreference(): ThemePreference {
  return parseThemePreference(readRaw(KEYS.theme) ?? DEFAULT_THEME);
}

export function applyTheme(preference: ThemePreference) {
  const dark =
    preference === "dark" || (preference === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  // Suppress color transitions for the frame in which the whole palette flips.
  const freeze = document.createElement("style");
  freeze.textContent = "*,*::before,*::after{transition:none!important}";
  document.head.appendChild(freeze);
  root().classList.toggle("dark", dark);
  root().style.colorScheme = dark ? "dark" : "light";
  void window.getComputedStyle(root()).color;
  window.setTimeout(() => freeze.remove(), 0);
}

export function setThemePreference(preference: ThemePreference) {
  writeRaw(KEYS.theme, preference === DEFAULT_THEME ? null : preference);
  applyTheme(preference);
  notify();
}

// --- Accent -------------------------------------------------------------------------------------

export function getAccentColor(): AccentColor {
  return parseAccentColor(readRaw(KEYS.accent) ?? DEFAULT_ACCENT);
}

function applyAccent(accent: AccentColor) {
  if (accent === DEFAULT_ACCENT) root().removeAttribute("data-accent");
  else root().setAttribute("data-accent", accent);
}

export function setAccentColor(accent: AccentColor) {
  writeRaw(KEYS.accent, accent === DEFAULT_ACCENT ? null : accent);
  applyAccent(accent);
  notify();
}

// --- Sidebar ------------------------------------------------------------------------------------

let sidebarCache: { raw: string | null; state: SidebarState } | null = null;

export function getSidebarState(): SidebarState {
  const raw = readRaw(KEYS.sidebar);
  // useSyncExternalStore needs a stable reference while the stored value is unchanged.
  if (!sidebarCache || sidebarCache.raw !== raw) sidebarCache = { raw, state: parseSidebarState(raw) };
  return sidebarCache.state;
}

function applySidebar(state: SidebarState) {
  root().style.setProperty("--zx-sidebar-width", `${state.width}px`);
  if (state.collapsed) root().setAttribute("data-sidebar", "collapsed");
  else root().removeAttribute("data-sidebar");
}

export function setSidebarState(next: Partial<SidebarState>) {
  const merged = { ...getSidebarState(), ...next };
  const state: SidebarState = { width: clampSidebarWidth(merged.width), collapsed: merged.collapsed };
  writeRaw(KEYS.sidebar, JSON.stringify(state));
  applySidebar(state);
  notify();
}

/** Live width while dragging: updates the CSS variable only, without storing or re-rendering. */
export function previewSidebarWidth(width: number) {
  root().style.setProperty("--zx-sidebar-width", `${clampSidebarWidth(width)}px`);
}

// --- Subscriptions ------------------------------------------------------------------------------

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Keeps <html> in sync with changes made elsewhere: the OS switching between
 * light and dark, and other tabs changing preferences. Mounted once.
 */
export function startPreferencesSync(): () => void {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const onSystemChange = () => {
    if (getThemePreference() === "system") applyTheme("system");
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && !event.key.startsWith(`${product.storagePrefix}:`)) return;
    applyTheme(getThemePreference());
    applyAccent(getAccentColor());
    applySidebar(getSidebarState());
    notify();
  };
  media.addEventListener("change", onSystemChange);
  window.addEventListener("storage", onStorage);
  return () => {
    media.removeEventListener("change", onSystemChange);
    window.removeEventListener("storage", onStorage);
  };
}

export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(subscribe, getThemePreference, () => DEFAULT_THEME);
}

export function useAccentColor(): AccentColor {
  return useSyncExternalStore(subscribe, getAccentColor, () => DEFAULT_ACCENT);
}

export function useSidebarState(): SidebarState {
  return useSyncExternalStore(subscribe, getSidebarState, () => DEFAULT_SIDEBAR_STATE);
}

// --- Viewport -----------------------------------------------------------------------------------

const COMPACT_QUERY = "(max-width: 767px)";

/** True below 768 px, where the sidebar becomes an overlay. */
export function useIsCompact(): boolean {
  return useSyncExternalStore(
    (listener) => {
      const media = window.matchMedia(COMPACT_QUERY);
      media.addEventListener("change", listener);
      return () => media.removeEventListener("change", listener);
    },
    () => window.matchMedia(COMPACT_QUERY).matches,
    () => false,
  );
}
