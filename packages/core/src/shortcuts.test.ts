import { describe, expect, it } from "vitest";
import {
  SHORTCUTS,
  SHORTCUT_IDS,
  createShortcutMatcher,
  describeBinding,
  detectPlatform,
  formatBinding,
  matchesChord,
  type KeyEventLike,
} from "./shortcuts";

const key = (k: string, mods: Partial<KeyEventLike> = {}): KeyEventLike => ({
  key: k,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});

describe("matchesChord", () => {
  it("maps mod to Command on macOS and to Control elsewhere", () => {
    const chord = { key: "k", mod: true };
    expect(matchesChord(key("k", { metaKey: true }), chord, "mac")).toBe(true);
    expect(matchesChord(key("k", { ctrlKey: true }), chord, "mac")).toBe(false);
    expect(matchesChord(key("k", { ctrlKey: true }), chord, "other")).toBe(true);
    expect(matchesChord(key("k", { metaKey: true }), chord, "other")).toBe(false);
  });

  it("requires exact modifiers for letters", () => {
    expect(matchesChord(key("K", { metaKey: true, shiftKey: true }), { key: "k", mod: true }, "mac")).toBe(false);
    expect(matchesChord(key("k", { metaKey: true, altKey: true }), { key: "k", mod: true }, "mac")).toBe(false);
  });

  it("ignores Shift for symbols, whose position differs between layouts", () => {
    // "?" is Shift+/ on US layouts and Shift+ß on German layouts.
    expect(matchesChord(key("?", { shiftKey: true }), { key: "?" }, "other")).toBe(true);
    expect(matchesChord(key("?", { shiftKey: true }), { key: "?" }, "mac")).toBe(true);
  });

  it("falls back to the physical key for non-Latin layouts when a modifier is held", () => {
    expect(matchesChord(key("л", { metaKey: true, code: "KeyK" }), { key: "k", mod: true }, "mac")).toBe(true);
    expect(matchesChord(key("л", { code: "KeyK" }), { key: "k" }, "mac")).toBe(false);
  });
});

describe("createShortcutMatcher", () => {
  it("opens the command palette while typing, but ignores single-key shortcuts there", () => {
    const matcher = createShortcutMatcher("mac");
    expect(matcher.handle(key("k", { metaKey: true }), { typing: true })).toBe("commandPalette");
    expect(matcher.handle(key("?", { shiftKey: true }), { typing: true })).toBeNull();
    expect(matcher.handle(key("?", { shiftKey: true }), { typing: false })).toBe("shortcuts");
  });

  it("toggles the sidebar with ⌃⌘S on macOS and Ctrl+Shift+S elsewhere", () => {
    expect(createShortcutMatcher("mac").handle(key("s", { ctrlKey: true, metaKey: true }), { typing: false })).toBe(
      "toggleSidebar",
    );
    expect(createShortcutMatcher("mac").handle(key("s", { metaKey: true }), { typing: false })).toBeNull();
    expect(createShortcutMatcher("other").handle(key("S", { ctrlKey: true, shiftKey: true }), { typing: false })).toBe(
      "toggleSidebar",
    );
  });

  it("completes two-key sequences within the timeout", () => {
    let t = 0;
    const matcher = createShortcutMatcher("other", { now: () => t, sequenceTimeoutMs: 1000 });
    expect(matcher.handle(key("g"), { typing: false })).toBeNull();
    t = 500;
    expect(matcher.handle(key("i"), { typing: false })).toBe("goInbox");
  });

  it("drops a sequence after the timeout", () => {
    let t = 0;
    const matcher = createShortcutMatcher("other", { now: () => t, sequenceTimeoutMs: 1000 });
    matcher.handle(key("g"), { typing: false });
    t = 1500;
    expect(matcher.handle(key("i"), { typing: false })).toBeNull();
  });

  it("resets on a key that does not continue the sequence", () => {
    const matcher = createShortcutMatcher("other");
    matcher.handle(key("g"), { typing: false });
    expect(matcher.handle(key("x"), { typing: false })).toBeNull();
    expect(matcher.handle(key("i"), { typing: false })).toBeNull();
  });

  it("keeps a pending sequence across a bare modifier press", () => {
    const matcher = createShortcutMatcher("other");
    matcher.handle(key("g"), { typing: false });
    expect(matcher.handle(key("Shift", { shiftKey: true }), { typing: false })).toBeNull();
    expect(matcher.handle(key("s"), { typing: false })).toBe("goSettings");
  });

  it("never starts sequences while typing", () => {
    const matcher = createShortcutMatcher("other");
    matcher.handle(key("g"), { typing: true });
    expect(matcher.handle(key("i"), { typing: false })).toBeNull();
  });

  it("ignores auto-repeat and IME composition", () => {
    const matcher = createShortcutMatcher("mac");
    expect(matcher.handle(key("k", { metaKey: true, repeat: true }), { typing: false })).toBeNull();
    expect(matcher.handle(key("k", { metaKey: true, isComposing: true }), { typing: false })).toBeNull();
  });
});

describe("shortcut table", () => {
  it("has no two shortcuts with the same binding on a platform", () => {
    for (const platform of ["mac", "other"] as const) {
      const seen = new Map<string, string>();
      for (const id of SHORTCUT_IDS) {
        const signature = JSON.stringify(SHORTCUTS[id][platform]);
        expect(seen.get(signature), `${id} duplicates ${seen.get(signature)} on ${platform}`).toBeUndefined();
        seen.set(signature, id);
      }
    }
  });

  it("only lets modifier shortcuts fire while typing", () => {
    for (const id of SHORTCUT_IDS) {
      const definition = SHORTCUTS[id] as (typeof SHORTCUTS)[typeof id] & { global?: boolean };
      if (!definition.global) continue;
      for (const chord of [...definition.mac, ...definition.other] as { mod?: boolean; ctrl?: boolean }[]) {
        expect(Boolean(chord.mod || chord.ctrl), `${id} is global without a modifier`).toBe(true);
      }
    }
  });
});

describe("formatting", () => {
  it("lists macOS modifiers in Apple's order", () => {
    expect(formatBinding(SHORTCUTS.toggleSidebar.mac, "mac")).toEqual([["⌃", "⌘", "S"]]);
    expect(formatBinding(SHORTCUTS.commandPalette.mac, "mac")).toEqual([["⌘", "K"]]);
  });

  it("uses words on other platforms", () => {
    expect(formatBinding(SHORTCUTS.toggleSidebar.other, "other")).toEqual([["Ctrl", "Shift", "S"]]);
    expect(formatBinding(SHORTCUTS.settings.other, "other")).toEqual([["Ctrl", ","]]);
  });

  it("formats sequences chord by chord", () => {
    expect(formatBinding(SHORTCUTS.goInbox.mac, "mac")).toEqual([["G"], ["I"]]);
  });

  it("describes shortcuts for screen readers", () => {
    expect(describeBinding(SHORTCUTS.toggleSidebar.mac, "mac")).toBe("Control Command S");
    expect(describeBinding(SHORTCUTS.goInbox.other, "other")).toBe("G then I");
    expect(
      describeBinding(SHORTCUTS.commandPalette.mac, "mac", {
        command: "Befehl",
        control: "Control",
        option: "Wahl",
        shift: "Umschalt",
        then: "dann",
      }),
    ).toBe("Befehl K");
  });
});

describe("detectPlatform", () => {
  it("recognises Apple platforms", () => {
    expect(detectPlatform({ userAgentData: { platform: "macOS" } })).toBe("mac");
    expect(detectPlatform({ platform: "MacIntel" })).toBe("mac");
    expect(detectPlatform({ platform: "iPad" })).toBe("mac");
  });

  it("treats everything else as other", () => {
    expect(detectPlatform({ platform: "Win32" })).toBe("other");
    expect(detectPlatform({ platform: "Linux x86_64" })).toBe("other");
    expect(detectPlatform(undefined)).toBe("other");
  });
});
