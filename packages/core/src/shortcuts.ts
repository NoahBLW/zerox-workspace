/**
 * Keyboard shortcuts: definitions, matching and display.
 *
 * Pure logic with no DOM dependency, so it is unit-tested in Node and can be
 * reused by the desktop companion. Conventions follow HIG › Keyboards:
 * standard shortcuts keep their meaning (⌘, opens Settings), custom ones are
 * few, Command is the primary modifier, and modifiers are listed in the order
 * Control, Option, Shift, Command.
 */

export type Platform = "mac" | "other";

/** One key press. `mod` means ⌘ on macOS and Ctrl everywhere else; `ctrl` is a literal Control key. */
export interface Chord {
  readonly key: string;
  readonly mod?: boolean;
  readonly ctrl?: boolean;
  readonly alt?: boolean;
  readonly shift?: boolean;
}

/** One chord, or a sequence of chords pressed one after another (e.g. G then I). */
export type Binding = readonly Chord[];

export type ShortcutGroup = "general" | "navigation" | "view" | "mail";

export interface ShortcutDefinition {
  readonly group: ShortcutGroup;
  readonly mac: Binding;
  readonly other: Binding;
  /** Also fires while the focus is in a text field. Only for shortcuts with a modifier. */
  readonly global?: boolean;
}

const sequence = (first: string, second: string) => {
  const binding: Binding = [{ key: first }, { key: second }];
  return { mac: binding, other: binding };
};

export const SHORTCUTS = {
  commandPalette: { group: "general", mac: [{ key: "k", mod: true }], other: [{ key: "k", mod: true }], global: true },
  settings: { group: "general", mac: [{ key: ",", mod: true }], other: [{ key: ",", mod: true }], global: true },
  shortcuts: { group: "general", mac: [{ key: "?" }], other: [{ key: "?" }] },
  // macOS Mail and Finder use ⌃⌘S for Show/Hide Sidebar; Ctrl+Shift+S is the closest free equivalent elsewhere.
  toggleSidebar: {
    group: "view",
    mac: [{ key: "s", ctrl: true, mod: true }],
    other: [{ key: "s", ctrl: true, shift: true }],
    global: true,
  },
  goInbox: { group: "navigation", ...sequence("g", "i") },
  goChat: { group: "navigation", ...sequence("g", "c") },
  goProjects: { group: "navigation", ...sequence("g", "p") },
  goAgents: { group: "navigation", ...sequence("g", "a") },
  goSettings: { group: "navigation", ...sequence("g", "s") },
  // While composing. Web browsers reserve ⌘N and ⌘W, so mail shortcuts stay few and conflict-free.
  sendMessage: {
    group: "mail",
    mac: [{ key: "Enter", mod: true }],
    other: [{ key: "Enter", mod: true }],
    global: true,
  },
  // In the message list, as the Delete key in Mail.
  deleteMessage: { group: "mail", mac: [{ key: "Backspace" }], other: [{ key: "Delete" }] },
} as const satisfies Record<string, ShortcutDefinition>;

export type ShortcutId = keyof typeof SHORTCUTS;
export const SHORTCUT_IDS = Object.keys(SHORTCUTS) as ShortcutId[];

/** The subset of KeyboardEvent the matcher needs; plain objects work in tests. */
export interface KeyEventLike {
  key: string;
  code?: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  repeat?: boolean;
  isComposing?: boolean;
}

const MODIFIER_KEYS = new Set(["Shift", "Control", "Alt", "Meta", "OS", "AltGraph", "CapsLock"]);
const isLetter = (key: string) => /^[a-z]$/.test(key);

export function detectPlatform(nav?: {
  platform?: string;
  userAgent?: string;
  userAgentData?: { platform?: string };
}): Platform {
  const hint = nav?.userAgentData?.platform || nav?.platform || nav?.userAgent || "";
  return /mac|iphone|ipad|ipod/i.test(hint) ? "mac" : "other";
}

export function matchesChord(event: KeyEventLike, chord: Chord, platform: Platform): boolean {
  const wantMeta = platform === "mac" ? Boolean(chord.mod) : false;
  const wantCtrl = platform === "mac" ? Boolean(chord.ctrl) : Boolean(chord.mod || chord.ctrl);
  if (event.metaKey !== wantMeta || event.ctrlKey !== wantCtrl || event.altKey !== Boolean(chord.alt)) return false;

  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  if (isLetter(chord.key)) {
    if (event.shiftKey !== Boolean(chord.shift)) return false;
    if (key === chord.key) return true;
    // Non-Latin layouts: with ⌘/Ctrl held, fall back to the physical key.
    return (event.metaKey || event.ctrlKey) && event.code === `Key${chord.key.toUpperCase()}`;
  }
  // Symbols such as "?" or "," need Shift on some layouts and not on others, so Shift is not compared.
  return key === chord.key;
}

export interface ShortcutMatcher {
  /** Returns the shortcut completed by this key press, or null. */
  handle(event: KeyEventLike, context: { typing: boolean }): ShortcutId | null;
  reset(): void;
}

export function createShortcutMatcher(
  platform: Platform,
  options: { sequenceTimeoutMs?: number; now?: () => number } = {},
): ShortcutMatcher {
  const timeout = options.sequenceTimeoutMs ?? 1200;
  const now = options.now ?? (() => Date.now());
  let pending: { ids: ShortcutId[]; step: number; at: number } | null = null;

  const bindingOf = (id: ShortcutId): Binding => SHORTCUTS[id][platform];

  return {
    reset() {
      pending = null;
    },
    handle(event, context) {
      if (event.isComposing || event.repeat || MODIFIER_KEYS.has(event.key)) return null;

      if (pending && now() - pending.at <= timeout) {
        const { step } = pending;
        const next = pending.ids.filter((id) => {
          const chord = bindingOf(id)[step];
          return chord !== undefined && matchesChord(event, chord, platform);
        });
        pending = null;
        const done = next.find((id) => bindingOf(id).length === step + 1);
        if (done) return done;
        if (next.length > 0) {
          pending = { ids: next, step: step + 1, at: now() };
          return null;
        }
      }
      pending = null;

      const starts: ShortcutId[] = [];
      for (const id of SHORTCUT_IDS) {
        const definition: ShortcutDefinition = SHORTCUTS[id];
        if (context.typing && !definition.global) continue;
        const [first] = bindingOf(id);
        if (!first || !matchesChord(event, first, platform)) continue;
        if (bindingOf(id).length === 1) return id;
        starts.push(id);
      }
      if (starts.length > 0) pending = { ids: starts, step: 1, at: now() };
      return null;
    },
  };
}

const MAC_SYMBOL_KEYS: Record<string, string> = {
  Enter: "↩",
  Escape: "⎋",
  Backspace: "⌫",
  Delete: "⌦",
  Tab: "⇥",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
};
const OTHER_NAMED_KEYS: Record<string, string> = {
  Escape: "Esc",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
};

function keyLabel(key: string, platform: Platform): string {
  const named = platform === "mac" ? MAC_SYMBOL_KEYS[key] : OTHER_NAMED_KEYS[key];
  return named ?? (key.length === 1 ? key.toUpperCase() : key);
}

/** Visual key caps for one chord, modifiers first in Apple's order (⌃ ⌥ ⇧ ⌘). */
export function formatChord(chord: Chord, platform: Platform): string[] {
  const keys: string[] = [];
  if (platform === "mac") {
    if (chord.ctrl) keys.push("⌃");
    if (chord.alt) keys.push("⌥");
    if (chord.shift) keys.push("⇧");
    if (chord.mod) keys.push("⌘");
  } else {
    if (chord.mod || chord.ctrl) keys.push("Ctrl");
    if (chord.alt) keys.push("Alt");
    if (chord.shift) keys.push("Shift");
  }
  keys.push(keyLabel(chord.key, platform));
  return keys;
}

export function formatBinding(binding: Binding, platform: Platform): string[][] {
  return binding.map((chord) => formatChord(chord, platform));
}

export interface SpokenNames {
  command: string;
  control: string;
  option: string;
  shift: string;
  then: string;
}

const ENGLISH_NAMES: SpokenNames = {
  command: "Command",
  control: "Control",
  option: "Option",
  shift: "Shift",
  then: "then",
};

/** A screen-reader friendly description, e.g. "Control Command S" or "G then I". */
export function describeBinding(binding: Binding, platform: Platform, names: SpokenNames = ENGLISH_NAMES): string {
  const spoken: Record<string, string> = {
    "⌘": names.command,
    "⌃": names.control,
    "⌥": names.option,
    "⇧": names.shift,
    Ctrl: names.control,
    Alt: platform === "mac" ? names.option : "Alt",
    Shift: names.shift,
  };
  return formatBinding(binding, platform)
    .map((chord) => chord.map((key) => spoken[key] ?? key).join(" "))
    .join(` ${names.then} `);
}
