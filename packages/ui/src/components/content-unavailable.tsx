import type { ReactNode } from "react";
import { cn } from "../lib/cn";

/**
 * An empty or unavailable state that says what is going on and what comes
 * next (HIG › Writing: "Empty screens invite the next action"). Modeled on
 * SwiftUI's ContentUnavailableView.
 */
export function ContentUnavailable({
  icon,
  title,
  description,
  meta,
  actions,
  titleAs: Title = "h2",
  className,
}: {
  icon: ReactNode;
  title: ReactNode;
  description: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  /** Use "h1" when this state is the whole page (e.g. 404). */
  titleAs?: "h1" | "h2";
  className?: string;
}) {
  return (
    <section className={cn("mx-auto flex max-w-md flex-col items-center px-6 text-center", className)}>
      <div aria-hidden className="mb-4 text-label-secondary [&_svg]:size-9 [&_svg]:stroke-[1.5]">
        {icon}
      </div>
      {meta && <div className="mb-2">{meta}</div>}
      <Title className="text-title-2 text-balance text-label">{title}</Title>
      <p className="mt-2 text-body text-pretty text-label-secondary">{description}</p>
      {actions && <div className="mt-5 flex flex-wrap items-center justify-center gap-2">{actions}</div>}
    </section>
  );
}
