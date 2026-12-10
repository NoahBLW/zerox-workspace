/**
 * Verifies the color tokens instead of trusting them: every text/background
 * pair must meet WCAG 2.2 AA (4.5:1) in every appearance (HIG › Accessibility:
 * "Strive to meet color contrast minimum standards", in light and dark).
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ACCENT_COLORS } from "@repo/core/preferences";

const css = readFileSync(fileURLToPath(new URL("./styles/theme.css", import.meta.url)), "utf8");

type Tokens = Record<string, string>;

function block(source: string, selector: string): Tokens {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`(?:^|\\n|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(source);
  if (!match?.[1]) throw new Error(`Missing block ${selector}`);
  const tokens: Tokens = {};
  for (const [, name, value] of match[1].matchAll(/--(zx-[\w-]+):\s*([^;]+);/g)) {
    if (name && value) tokens[name] = value.trim();
  }
  return tokens;
}

const marker = "@media (prefers-contrast: more)";
const base = css.slice(0, css.lastIndexOf(marker));
const highContrast = css.slice(css.lastIndexOf(marker));

const light = block(base, ":root");
const dark = block(base, ":root.dark");
const appearances: Record<string, Tokens> = {
  light,
  dark,
  "light, increased contrast": { ...light, ...block(highContrast, ":root") },
  "dark, increased contrast": { ...dark, ...block(highContrast, ":root.dark") },
};
for (const accent of ACCENT_COLORS.filter((a) => a !== "blue")) {
  appearances[`light, ${accent}`] = { ...light, ...block(base, `:root[data-accent="${accent}"]`) };
  appearances[`dark, ${accent}`] = { ...dark, ...block(base, `:root.dark[data-accent="${accent}"]`) };
}

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = channels.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [
    number,
    number,
    number,
  ];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT_PAIRS: [foreground: string, backgrounds: string[]][] = [
  ["zx-label", ["zx-content", "zx-sidebar", "zx-window", "zx-elevated", "zx-control", "zx-selected"]],
  // Secondary text also sits on selected rows (sidebar item with a badge, list selection).
  ["zx-label-secondary", ["zx-content", "zx-sidebar", "zx-window", "zx-elevated", "zx-selected"]],
  // Accent text also labels the Undo button on the floating toast.
  ["zx-accent-text", ["zx-content", "zx-sidebar", "zx-window", "zx-elevated"]],
  ["zx-on-accent", ["zx-accent", "zx-danger"]],
  // "Draft" in the message list sits on content and on the selected row.
  ["zx-danger-text", ["zx-content", "zx-elevated", "zx-selected"]],
  ["zx-success-text", ["zx-content", "zx-window"]],
  ["zx-warning-text", ["zx-content", "zx-window"]],
];

describe("color tokens", () => {
  it("defines the same tokens in light and dark", () => {
    expect(Object.keys(dark).sort()).toEqual(
      Object.keys(light)
        .filter((k) => !["zx-focus-ring", "zx-text-selection"].includes(k))
        .sort(),
    );
  });

  for (const [name, tokens] of Object.entries(appearances)) {
    describe(name, () => {
      for (const [fg, backgrounds] of TEXT_PAIRS) {
        for (const bg of backgrounds) {
          it(`${fg} on ${bg} meets 4.5:1`, () => {
            const foreground = tokens[fg];
            const background = tokens[bg];
            expect(foreground, fg).toMatch(/^#[0-9a-f]{6}$/i);
            expect(background, bg).toMatch(/^#[0-9a-f]{6}$/i);
            expect(contrast(foreground!, background!)).toBeGreaterThanOrEqual(4.5);
          });
        }
      }
    });
  }

  it("keeps mail markers visible on lists and selected rows (3:1, WCAG 1.4.11)", () => {
    for (const [name, tokens] of Object.entries(appearances)) {
      for (const background of ["zx-content", "zx-selected"]) {
        expect(
          contrast(tokens["zx-flag"]!, tokens[background]!),
          `${name} flag on ${background}`,
        ).toBeGreaterThanOrEqual(3);
        expect(
          contrast(tokens["zx-accent-text"]!, tokens[background]!),
          `${name} unread dot on ${background}`,
        ).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it("keeps every accent swatch distinguishable from the content background (3:1, WCAG 1.4.11)", () => {
    for (const tokens of [light, dark]) {
      for (const accent of ACCENT_COLORS) {
        expect(contrast(tokens[`zx-swatch-${accent}`]!, tokens["zx-content"]!), accent).toBeGreaterThanOrEqual(3);
      }
    }
  });
});
