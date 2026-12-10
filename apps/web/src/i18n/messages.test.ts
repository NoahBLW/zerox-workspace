import { SHORTCUT_IDS } from "@repo/core/shortcuts";
import { PHASE_KEYS } from "@repo/core/roadmap";
import { ACCENT_COLORS } from "@repo/core/preferences";
import { describe, expect, it } from "vitest";
import de from "../../messages/de.json";
import en from "../../messages/en.json";

type Tree = { [key: string]: string | Tree };

function leaves(tree: Tree, prefix = ""): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") out.set(path, value);
    else for (const [k, v] of leaves(value, path)) out.set(k, v);
  }
  return out;
}

// An ICU argument is a name directly followed by "}" or ",": "{count}" or "{count, plural, …}".
// Words inside plural branches ("one {Message sent.}") are text, not arguments.
const placeholders = (text: string) => [...new Set([...text.matchAll(/\{\s*(\w+)\s*[,}]/g)].map((m) => m[1]))].sort();

describe("translations", () => {
  const english = leaves(en);
  const german = leaves(de);

  it("have the same keys in every language", () => {
    expect([...german.keys()].sort()).toEqual([...english.keys()].sort());
  });

  it("use the same placeholders in every language", () => {
    for (const [key, text] of english) expect(placeholders(german.get(key) ?? ""), key).toEqual(placeholders(text));
  });

  it("have no empty strings", () => {
    for (const [key, text] of [...english, ...german]) expect(text.trim(), key).not.toBe("");
  });

  it("cover every shortcut, phase and accent color", () => {
    for (const id of SHORTCUT_IDS) expect(english.has(`Shortcuts.items.${id}`), id).toBe(true);
    for (const key of PHASE_KEYS) expect(english.has(`Roadmap.phases.${key}.title`), key).toBe(true);
    for (const color of ACCENT_COLORS) expect(english.has(`Settings.accent.${color}`), color).toBe(true);
  });
});
