"use client";

import { Check, ChevronsUpDown } from "lucide-react";
import { Select as SelectPrimitive } from "radix-ui";
import { useId } from "react";
import { cn } from "../lib/cn";

export interface SelectOption<T extends string> {
  value: T;
  label: string;
}

/**
 * A pop-up button: shows the current choice and opens a menu of alternatives (HIG › Pop-up buttons).
 * Pass `labelledBy` (the id of the visible label) so the accessible name is "<label> <value>", which
 * contains the visible text (WCAG 2.5.3 Label in Name). `label` is the fallback without a visible label.
 */
export function Select<T extends string>({
  value,
  onValueChange,
  options,
  label,
  labelledBy,
  className,
}: {
  value: T;
  onValueChange: (value: T) => void;
  options: readonly SelectOption<T>[];
  label: string;
  labelledBy?: string;
  className?: string;
}) {
  const triggerId = useId();
  return (
    <SelectPrimitive.Root value={value} onValueChange={(next) => onValueChange(next as T)}>
      <SelectPrimitive.Trigger
        id={triggerId}
        aria-label={labelledBy ? undefined : label}
        aria-labelledby={labelledBy ? `${labelledBy} ${triggerId}` : undefined}
        className={cn(
          "inline-flex h-7 min-w-[10rem] cursor-default items-center justify-between gap-2 rounded-sm bg-control pr-1.5 pl-2.5",
          "press-tint text-body text-label shadow-control",
          className,
        )}
      >
        <SelectPrimitive.Value />
        <SelectPrimitive.Icon className="text-label-secondary">
          <ChevronsUpDown aria-hidden className="size-3.5" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          position="popper"
          sideOffset={4}
          collisionPadding={8}
          className={cn(
            "material-floating z-50 min-w-(--radix-select-trigger-width) rounded-md p-1 text-body text-label shadow-floating",
            "data-[state=open]:animate-pop-in",
          )}
        >
          <SelectPrimitive.Viewport>
            {options.map((option) => (
              <SelectPrimitive.Item
                key={option.value}
                value={option.value}
                className={cn(
                  "relative flex h-7 cursor-default items-center rounded-xs pr-3 pl-7 outline-none select-none",
                  "data-[highlighted]:bg-accent data-[highlighted]:text-on-accent",
                )}
              >
                <SelectPrimitive.ItemIndicator className="absolute left-2 inline-flex">
                  <Check aria-hidden className="size-4" />
                </SelectPrimitive.ItemIndicator>
                <SelectPrimitive.ItemText>{option.label}</SelectPrimitive.ItemText>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
