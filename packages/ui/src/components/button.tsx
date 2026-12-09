import { Slot } from "radix-ui";
import type { ComponentPropsWithRef } from "react";
import { cn } from "../lib/cn";

export type ButtonVariant = "primary" | "secondary" | "plain" | "destructive";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends ComponentPropsWithRef<"button"> {
  /** `primary` is the prominent style: use it for one key action per view (HIG › Toolbars). */
  variant?: ButtonVariant;
  /** Heights 24/28/32 px; 28 px matches the macOS default control size. */
  size?: ButtonSize;
  asChild?: boolean;
}

// Hover/press feedback is an overlay (see `press-darken` / `press-tint` in theme.css):
// filled buttons only get darker, so white text contrast never drops below 4.5:1.
const variants: Record<ButtonVariant, string> = {
  primary: "bg-accent text-on-accent shadow-control press-darken",
  secondary: "bg-control text-label shadow-control press-tint",
  plain: "text-label hover:bg-hover active:bg-pressed",
  destructive: "bg-danger text-on-accent shadow-control press-darken",
};

const sizes: Record<ButtonSize, string> = {
  sm: "h-6 gap-1 rounded-sm px-2 text-callout",
  md: "h-7 gap-1.5 rounded-sm px-3 text-body",
  lg: "h-8 gap-2 rounded-md px-3.5 text-body",
};

export function buttonClassName({
  variant = "secondary",
  size = "md",
  className,
}: { variant?: ButtonVariant; size?: ButtonSize; className?: string | undefined } = {}) {
  return cn(
    "inline-flex shrink-0 cursor-default items-center justify-center font-medium whitespace-nowrap select-none",
    "transition-[background-color,box-shadow,opacity] duration-100",
    "disabled:pointer-events-none disabled:opacity-45",
    "[&_svg]:size-4 [&_svg]:shrink-0",
    variants[variant],
    sizes[size],
    className,
  );
}

export function Button({ variant, size, asChild = false, className, type, ...props }: ButtonProps) {
  const Comp = asChild ? Slot.Root : "button";
  return (
    <Comp
      type={asChild ? undefined : (type ?? "button")}
      className={buttonClassName({ variant, size, className })}
      {...props}
    />
  );
}
