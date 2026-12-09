import { CircleAlert, CircleCheck, Info } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../lib/cn";

const TONES = {
  error: { icon: CircleAlert, className: "text-danger-text" },
  success: { icon: CircleCheck, className: "text-success-text" },
  info: { icon: Info, className: "text-label-secondary" },
} as const;

/**
 * Feedback in the interface instead of an alert (HIG › Feedback, Alerts:
 * avoid alerts that only inform). Errors are announced by screen readers
 * immediately (role="alert"); success and info politely (role="status").
 * The icon doubles the meaning of the color.
 */
export function InlineMessage({
  tone,
  title,
  children,
  className,
}: {
  tone: keyof typeof TONES;
  title?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const { icon: Icon, className: toneClass } = TONES[tone];
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn("flex gap-2.5 rounded-md border border-separator bg-content px-3 py-2.5", className)}
    >
      <Icon aria-hidden className={cn("mt-px size-4 shrink-0", toneClass)} />
      <div className="min-w-0 text-body text-label">
        {title && <p className="font-semibold">{title}</p>}
        <div className={cn(title && "mt-0.5 text-label-secondary")}>{children}</div>
      </div>
    </div>
  );
}
