"use client";

import type { ComponentPropsWithRef, ReactNode } from "react";
import { cn } from "../lib/cn";
import { buttonClassName } from "./button";
import { Shortcut, type ShortcutKeys } from "./kbd";
import { Tooltip } from "./tooltip";

export interface IconButtonProps extends Omit<ComponentPropsWithRef<"button">, "children" | "aria-label"> {
  /** Required: icon-only controls need a text label for screen readers and the tooltip (HIG › Accessibility). */
  label: string;
  icon: ReactNode;
  shortcut?: ShortcutKeys;
  pressed?: boolean;
}

/** A borderless 28 × 28 px toolbar button (HIG › Toolbars: prefer symbols without borders). */
export function IconButton({ label, icon, shortcut, pressed, className, type, ...props }: IconButtonProps) {
  return (
    <Tooltip
      content={
        <>
          <span>{label}</span>
          {shortcut && <Shortcut keys={shortcut} />}
        </>
      }
    >
      <button
        type={type ?? "button"}
        aria-label={label}
        aria-pressed={pressed}
        className={cn(
          buttonClassName({ variant: "plain", size: "md" }),
          "size-7 px-0 text-label-secondary hover:text-label [&_svg]:size-[1.125rem]",
          pressed && "bg-pressed text-label",
          className,
        )}
        {...props}
      >
        {icon}
      </button>
    </Tooltip>
  );
}
