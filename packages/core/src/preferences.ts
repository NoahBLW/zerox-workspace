/**
 * Personal preferences and their validation.
 *
 * Every value read from a trust boundary (browser storage, cookies) is parsed
 * here. Invalid input never throws in the UI; it falls back to the documented
 * default. These guards are hand-written on purpose: they run in the browser on
 * every page, and pulling a schema library into the client bundle for three
 * enums would cost ~30 KiB. Server-side input validation uses Zod (phase 2).
 */

export const LOCALES = ["en", "de"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "en";

/** "system" follows the operating system and is the default (HIG › Dark Mode). */
export const THEME_PREFERENCES = ["system", "light", "dark"] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];
export const DEFAULT_THEME: ThemePreference = "system";

/**
 * Accent colors people can choose, like the macOS accent color setting.
 * Yellow is intentionally absent: it cannot carry white text at 4.5:1.
 * The color values live in packages/ui/src/styles/theme.css and are contrast-tested.
 */
export const ACCENT_COLORS = ["blue", "purple", "pink", "red", "orange", "green", "graphite"] as const;
export type AccentColor = (typeof ACCENT_COLORS)[number];
export const DEFAULT_ACCENT: AccentColor = "blue";

export const SIDEBAR_WIDTH = { min: 200, max: 320, default: 240 } as const;

export interface SidebarState {
  width: number;
  collapsed: boolean;
}
export const DEFAULT_SIDEBAR_STATE: SidebarState = { width: SIDEBAR_WIDTH.default, collapsed: false };

function oneOf<T extends string>(options: readonly T[], value: unknown): value is T {
  return typeof value === "string" && (options as readonly string[]).includes(value);
}

export function clampSidebarWidth(width: number): number {
  if (!Number.isFinite(width)) return SIDEBAR_WIDTH.default;
  return Math.round(Math.min(SIDEBAR_WIDTH.max, Math.max(SIDEBAR_WIDTH.min, width)));
}

export function parseThemePreference(value: unknown): ThemePreference {
  return oneOf(THEME_PREFERENCES, value) ? value : DEFAULT_THEME;
}

export function parseAccentColor(value: unknown): AccentColor {
  return oneOf(ACCENT_COLORS, value) ? value : DEFAULT_ACCENT;
}

export function parseLocale(value: unknown): Locale | null {
  return oneOf(LOCALES, value) ? value : null;
}

/** Accepts the raw JSON string from storage; anything malformed yields the default. */
export function parseSidebarState(raw: string | null): SidebarState {
  if (!raw) return DEFAULT_SIDEBAR_STATE;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return DEFAULT_SIDEBAR_STATE;
    const { width, collapsed } = value as Record<string, unknown>;
    if (typeof width !== "number" || typeof collapsed !== "boolean") return DEFAULT_SIDEBAR_STATE;
    return { width: clampSidebarWidth(width), collapsed };
  } catch {
    return DEFAULT_SIDEBAR_STATE;
  }
}
