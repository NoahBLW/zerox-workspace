import { describe, expect, it } from "vitest";
import {
  DEFAULT_SIDEBAR_STATE,
  SIDEBAR_WIDTH,
  clampSidebarWidth,
  parseAccentColor,
  parseLocale,
  parseSidebarState,
  parseThemePreference,
} from "./preferences";
import { storageKey } from "./product";

describe("preferences parsing", () => {
  it("falls back to safe defaults for untrusted values", () => {
    expect(parseThemePreference("dark")).toBe("dark");
    expect(parseThemePreference("neon")).toBe("system");
    expect(parseThemePreference(null)).toBe("system");
    expect(parseAccentColor("green")).toBe("green");
    expect(parseAccentColor("yellow")).toBe("blue");
    expect(parseLocale("de")).toBe("de");
    expect(parseLocale("fr")).toBeNull();
  });

  it("clamps the sidebar width", () => {
    expect(clampSidebarWidth(10)).toBe(SIDEBAR_WIDTH.min);
    expect(clampSidebarWidth(9999)).toBe(SIDEBAR_WIDTH.max);
    expect(clampSidebarWidth(250.6)).toBe(251);
    expect(clampSidebarWidth(Number.NaN)).toBe(SIDEBAR_WIDTH.default);
  });

  it("parses stored sidebar state defensively", () => {
    expect(parseSidebarState('{"width":280,"collapsed":true}')).toEqual({ width: 280, collapsed: true });
    expect(parseSidebarState('{"width":5000,"collapsed":false}')).toEqual({
      width: SIDEBAR_WIDTH.max,
      collapsed: false,
    });
    expect(parseSidebarState("not json")).toEqual(DEFAULT_SIDEBAR_STATE);
    expect(parseSidebarState('{"width":"wide"}')).toEqual(DEFAULT_SIDEBAR_STATE);
    expect(parseSidebarState(null)).toEqual(DEFAULT_SIDEBAR_STATE);
  });

  it("namespaces storage keys", () => {
    expect(storageKey("theme")).toBe("zx:theme");
  });
});

describe("sidebar state edge cases", () => {
  it("rejects non-object and partial JSON", () => {
    expect(parseSidebarState("42")).toEqual(DEFAULT_SIDEBAR_STATE);
    expect(parseSidebarState("null")).toEqual(DEFAULT_SIDEBAR_STATE);
    expect(parseSidebarState('{"width":260}')).toEqual(DEFAULT_SIDEBAR_STATE);
    expect(parseSidebarState('{"width":260,"collapsed":"yes"}')).toEqual(DEFAULT_SIDEBAR_STATE);
  });
});
