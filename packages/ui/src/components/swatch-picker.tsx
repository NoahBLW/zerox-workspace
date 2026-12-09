"use client";

import { RadioGroup } from "radix-ui";
import { cn } from "../lib/cn";

export interface Swatch<T extends string> {
  value: T;
  label: string;
  /** Any CSS color, typically a token such as `var(--zx-swatch-blue)`. */
  color: string;
}

/**
 * Color choice like the macOS accent color setting. Each swatch has a name for
 * screen readers and the selected name is shown as text, so the choice never
 * depends on color perception alone (HIG › Color › Inclusive color).
 */
export function SwatchPicker<T extends string>({
  value,
  onValueChange,
  swatches,
  label,
}: {
  value: T;
  onValueChange: (value: T) => void;
  swatches: readonly Swatch<T>[];
  label: string;
}) {
  const selected = swatches.find((s) => s.value === value);
  return (
    <div className="flex items-center gap-3">
      <RadioGroup.Root
        value={value}
        onValueChange={(next) => onValueChange(next as T)}
        orientation="horizontal"
        aria-label={label}
        className="flex items-center gap-2"
      >
        {swatches.map((swatch) => (
          <RadioGroup.Item
            key={swatch.value}
            value={swatch.value}
            aria-label={swatch.label}
            title={swatch.label}
            style={{ backgroundColor: swatch.color }}
            className={cn(
              "relative size-5 cursor-default rounded-full shadow-[inset_0_0_0_0.5px_rgb(0_0_0/0.25)]",
              // The selection ring is a shadow so the keyboard focus outline stays visible on top of it.
              "data-[state=checked]:shadow-[0_0_0_2px_var(--zx-content),0_0_0_3.5px_var(--zx-label-secondary)]",
            )}
          >
            <RadioGroup.Indicator className="absolute inset-0 m-auto size-1.5 rounded-full bg-white" />
          </RadioGroup.Item>
        ))}
      </RadioGroup.Root>
      {selected && <span className="min-w-14 text-callout text-label-secondary">{selected.label}</span>}
    </div>
  );
}
