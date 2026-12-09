import type { ComponentPropsWithRef } from "react";
import { cn } from "../lib/cn";

/**
 * A quiet status label. Text carries the meaning; color never does it alone.
 * `outline` stands on its own (empty states); `plain` sits in dense lists such as the sidebar.
 */
export function Badge({
  variant = "outline",
  className,
  ...props
}: ComponentPropsWithRef<"span"> & { variant?: "outline" | "plain" }) {
  return (
    <span
      className={cn(
        // No fill, so the label keeps its contrast on hovered and selected rows.
        "inline-flex h-[1.125rem] shrink-0 items-center rounded-xs text-caption font-medium text-label-secondary",
        variant === "outline" && "px-1.5 shadow-[inset_0_0_0_1px_var(--zx-separator-strong)]",
        className,
      )}
      {...props}
    />
  );
}
