# Design system

The visual language follows Apple's Human Interface Guidelines as principles, translated to the web: system fonts, semantic colors, restrained materials, keyboard-first interaction. Reference quality bar: macOS, Apple Mail, Linear, Raycast. Source: [`packages/ui`](../packages/ui).

## Design thesis

_One calm window for everything that asks for your attention._ The app is a quiet utility: content first, chrome recedes. Personality lives in a few places only — the accent color people choose, the command palette, and precise typography — not in decoration.

## Color

Colors are named by **role**, never by appearance, mirroring macOS dynamic system colors. One name means one thing.

| Token                    | Role                         | Light     | Dark                  |
| ------------------------ | ---------------------------- | --------- | --------------------- |
| `content`                | Primary content background   | `#ffffff` | `#1c1c1e`             |
| `sidebar`                | Sidebar background           | `#f4f4f6` | `#202022`             |
| `window`                 | Window / grouped background  | `#f4f4f6` | `#161618`             |
| `elevated`               | Menus, dialogs, palette      | `#ffffff` | `#2c2c2e`             |
| `selected`               | Unemphasized selection       | `#e8e8ed` | `#3a3a3c`             |
| `label`                  | Primary text                 | `#1d1d1f` | `#ebebf0`             |
| `label-secondary`        | Secondary text               | `#5f5f64` | `#aeaeb3`             |
| `label-tertiary`         | Disabled and decorative only | `#8e8e93` | `#6e6e73`             |
| `accent` / `accent-text` | Accent fill / accent as text | `#0a64d8` | `#1068d6` / `#5aa9ff` |

Rules, enforced by [`tokens.test.ts`](../packages/ui/src/tokens.test.ts):

- Every text/background pair meets **WCAG 2.2 AA (4.5:1)** in light, dark, light + increased contrast and dark + increased contrast, for all seven accent colors (≈ 330 assertions).
- Accent fills carry white text at ≥ 4.5:1 — yellow is therefore not offered.
- Accent swatches stand out from the background at ≥ 3:1 (WCAG 1.4.11).
- `label-tertiary` (≈ 3.3:1) is never used for text people need to read.
- Fills never stack under text: hover and press use overlays that only darken filled controls, and badges and key caps use hairlines instead of fills.

`prefers-contrast: more` switches to stronger labels and separators. The default Tailwind palette is removed, so only semantic colors exist.

## Typography

System font on each platform (SF Pro on Apple devices, Segoe UI on Windows), Inter only where no good system UI font exists. The scale adapts the macOS built-in text styles and is set in `rem`, so it follows the browser's font-size setting.

| Style         | Size / line height | Weight  | Use                                 |
| ------------- | ------------------ | ------- | ----------------------------------- |
| `display`     | 44 / 47.5 px       | 700     | Landing headline only               |
| `large-title` | 26 / 32 px         | 700     | —                                   |
| `title-1`     | 22 / 28 px         | 700     | Section headings (landing)          |
| `title-2`     | 17 / 22 px         | 600     | Empty-state titles                  |
| `title-3`     | 15 / 20 px         | 600     | Toolbar titles, dialog titles       |
| `headline`    | 13 / 18 px         | 600     | Group headings                      |
| `body`        | 13 / 18 px         | 400     | Default UI text (macOS default)     |
| `reading`     | 15 / 24 px         | 400     | Long-form content (mail, chat)      |
| `callout`     | 12 / 16 px         | 400     | Descriptions, notes                 |
| `caption`     | 11 / 14 px         | 400–600 | Group labels, badges (minimum size) |

## Layout and components

- **Window:** sidebar (200–320 px, resizable, collapsible, overlay below 768 px) and content pane with a 52 px toolbar; one-pixel dividers (HIG › Split views).
- **Controls:** 24 / 28 / 32 px heights; 28 px is the default, matching the macOS default control size. Icon buttons are 28 × 28 px and require a text label (enforced by the component's types).
- **Radii:** 4 px (key caps), 6 px (controls), 8 px (menus), 12 px (dialogs).
- **Selection:** the current sidebar item keeps a persistent highlight; menus and the palette highlight with the accent color and white text, as macOS menus do.

| Component                                                                                              | Built on                                                                                                                      |
| ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| `Button`, `IconButton`, `Toolbar`, `Badge`, `ContentUnavailable`, `FormGroup`/`FormRow`, `SidebarItem` | Plain elements                                                                                                                |
| `Tooltip`, `DropdownMenu`, `Dialog`, `Select`, `SegmentedControl`, `SwatchPicker`                      | Radix UI                                                                                                                      |
| `CommandPalette`                                                                                       | cmdk inside a Radix dialog                                                                                                    |
| `Shortcut`                                                                                             | Renders macOS and other-platform key caps; CSS shows the right one without hydration flicker; screen readers hear "Command K" |

## Materials and motion

- Translucency (`material-floating`: blur and saturation) is used **only** on the floating functional layer — command palette, menus, tooltips — never in content (HIG › Materials). It becomes opaque with `prefers-reduced-transparency`.
- Motion is brief (100–220 ms), never required to understand a state, and reduced to near-zero with `prefers-reduced-motion`.

## Writing

English UI uses title-style capitalization for buttons, menu items and titles, sentence case for descriptions. German uses standard German capitalization. Empty states say what is going on, what comes next, and — for unbuilt modules — that nothing is connected.

## Known deviation from the HIG

The HIG advises against an app-specific appearance setting. The app defaults to **System** and offers Light/Dark as an explicit override in Settings, because web apps often share one browser across contexts and the product requirements ask for it.

## Review process

Every UI change is reviewed against the HIG with the `apple-design` skill (accessibility → conventions → craft → interaction → writing). Automated checks back it up: contrast tests, axe-core in E2E for light and dark, and Lighthouse for the landing page ([performance](performance.md)).
