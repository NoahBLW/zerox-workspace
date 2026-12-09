import { describe, expect, it } from "vitest";
import { PREFERENCES_SCRIPT } from "./preferences-script";

/** Executes the inline script against a minimal fake browser and returns what it did to <html>. */
function run({
  storage = {},
  prefersDark = false,
  platform = "Linux x86_64",
}: {
  storage?: Record<string, string>;
  prefersDark?: boolean;
  platform?: string;
}) {
  const attributes: Record<string, string> = {};
  const classes = new Set<string>();
  const properties: Record<string, string> = {};
  const element = {
    setAttribute: (name: string, value: string) => (attributes[name] = value),
    classList: { toggle: (name: string, on: boolean) => (on ? classes.add(name) : classes.delete(name)) },
    style: { colorScheme: "", setProperty: (name: string, value: string) => (properties[name] = value) },
  };
  const fakeDocument = { documentElement: element };
  const fakeStorage = { getItem: (key: string) => storage[key] ?? null };
  const fakeMatchMedia = () => ({ matches: prefersDark });
  const fakeNavigator = { platform };
  // Executing the exact inlined string is the point of this test.
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const script = new Function("document", "localStorage", "matchMedia", "navigator", PREFERENCES_SCRIPT) as (
    ...globals: unknown[]
  ) => void;
  script(fakeDocument, fakeStorage, fakeMatchMedia, fakeNavigator);
  return { attributes, classes, properties, colorScheme: element.style.colorScheme };
}

describe("preferences script", () => {
  it("follows the system appearance by default", () => {
    expect(run({ prefersDark: true }).classes.has("dark")).toBe(true);
    expect(run({ prefersDark: false }).classes.has("dark")).toBe(false);
  });

  it("applies an explicit theme over the system setting", () => {
    expect(run({ storage: { "zx:theme": "light" }, prefersDark: true }).classes.has("dark")).toBe(false);
    expect(run({ storage: { "zx:theme": "dark" } }).colorScheme).toBe("dark");
  });

  it("ignores invalid stored values", () => {
    const result = run({ storage: { "zx:theme": "neon", "zx:accent": "yellow", "zx:sidebar": "{oops" } });
    expect(result.classes.has("dark")).toBe(false);
    expect(result.attributes["data-accent"]).toBeUndefined();
  });

  it("applies accent and sidebar state, clamping the width", () => {
    const result = run({ storage: { "zx:accent": "green", "zx:sidebar": '{"width":9000,"collapsed":true}' } });
    expect(result.attributes["data-accent"]).toBe("green");
    expect(result.attributes["data-sidebar"]).toBe("collapsed");
    expect(result.properties["--zx-sidebar-width"]).toBe("320px");
  });

  it("marks Apple platforms so shortcut glyphs render as ⌘", () => {
    expect(run({ platform: "MacIntel" }).attributes["data-platform"]).toBe("mac");
    expect(run({ platform: "Win32" }).attributes["data-platform"]).toBe("other");
  });
});
