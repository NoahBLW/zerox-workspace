import type { ReactNode } from "react";
import { cn } from "../lib/cn";

/**
 * Window toolbar (HIG › Toolbars › Item groupings): sidebar toggle and title on
 * the leading edge, actions on the trailing edge. No tinted background — a
 * hairline separates it from the content.
 */
export function Toolbar({
  leading,
  title,
  trailing,
  className,
}: {
  leading?: ReactNode;
  title?: ReactNode;
  trailing?: ReactNode;
  className?: string;
}) {
  return (
    <header
      className={cn(
        "flex h-13 shrink-0 items-center gap-2 border-b border-separator bg-content px-3 sm:px-4",
        className,
      )}
    >
      {leading && <div className="flex items-center gap-1">{leading}</div>}
      {title && <h1 className="min-w-0 truncate text-title-3 text-label">{title}</h1>}
      <div className="flex-1" />
      {trailing && <div className="flex items-center gap-1">{trailing}</div>}
    </header>
  );
}
