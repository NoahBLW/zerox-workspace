"use client";

import { RadioGroup } from "radix-ui";
import type { ReactNode } from "react";
import { cn } from "../lib/cn";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
}

/**
 * A segmented control for one choice among a few mutually exclusive options.
 * Built on a radio group, so arrow keys move the selection and screen readers
 * announce "radio button, 1 of 3".
 */
export function SegmentedControl<T extends string>({
  value,
  onValueChange,
  options,
  label,
  className,
}: {
  value: T;
  onValueChange: (value: T) => void;
  options: readonly SegmentedOption<T>[];
  label: string;
  className?: string;
}) {
  return (
    <RadioGroup.Root
      value={value}
      onValueChange={(next) => onValueChange(next as T)}
      orientation="horizontal"
      aria-label={label}
      className={cn("inline-flex gap-0.5 rounded-md bg-hover p-0.5", className)}
    >
      {options.map((option) => (
        <RadioGroup.Item
          key={option.value}
          value={option.value}
          className={cn(
            "inline-flex h-6 cursor-default items-center gap-1.5 rounded-sm px-3 text-callout font-medium text-label-secondary",
            "transition-[background-color,color,box-shadow] duration-100 hover:text-label",
            "data-[state=checked]:bg-control data-[state=checked]:text-label data-[state=checked]:shadow-control",
            "[&_svg]:size-3.5",
          )}
        >
          {option.icon}
          {option.label}
        </RadioGroup.Item>
      ))}
    </RadioGroup.Root>
  );
}
