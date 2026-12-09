import type { ReactNode } from "react";
import { cn } from "../lib/cn";

export interface ShortcutKeys {
  /** Key caps per chord on macOS, e.g. [["⌘", "K"]] or [["G"], ["I"]]. */
  mac: string[][];
  /** Key caps per chord elsewhere, e.g. [["Ctrl", "K"]]. */
  other: string[][];
  /** Spoken descriptions for assistive technology, per platform. */
  label: { mac: string; other: string };
}

function Chords({ chords, then, className }: { chords: string[][]; then: ReactNode; className?: string | undefined }) {
  return chords.map((chord, index) => (
    <span key={index} className="inline-flex items-center gap-1">
      {index > 0 && <span className="text-caption">{then}</span>}
      <span className="inline-flex items-center gap-0.5">
        {chord.map((key) => (
          <kbd
            key={key}
            className={cn(
              "inline-flex h-[1.125rem] min-w-[1.125rem] items-center justify-center rounded-xs px-1",
              "font-sans text-caption font-medium",
              // A hairline instead of a fill: fills stack on hovered/selected rows and would erode contrast.
              "shadow-[inset_0_0_0_1px_var(--zx-separator-strong)]",
              className,
            )}
          >
            {key}
          </kbd>
        ))}
      </span>
    </span>
  ));
}

/**
 * Renders a keyboard shortcut for both platform families. CSS shows only the
 * current platform's variant (`data-platform` on <html>), so server and client
 * render identical markup and nothing flickers after hydration. Screen readers
 * get a spoken description ("Command K") instead of the glyphs.
 */
export function Shortcut({
  keys,
  then = "then",
  className,
  keyClassName,
}: {
  keys: ShortcutKeys;
  then?: ReactNode;
  className?: string;
  keyClassName?: string;
}) {
  return (
    <>
      {(["mac", "other"] as const).map((platform) => (
        <span
          key={platform}
          data-kbd-platform={platform}
          className={cn("inline-flex items-center text-label-secondary", className)}
        >
          <span className="sr-only">{keys.label[platform]}</span>
          <span aria-hidden className="contents">
            <Chords chords={keys[platform]} then={then} className={keyClassName} />
          </span>
        </span>
      ))}
    </>
  );
}
