import type { ReactNode } from "react";
import { cn } from "../lib/cn";

/** A titled, inset group of settings rows in the style of macOS System Settings. */
export function FormGroup({
  title,
  footer,
  children,
  className,
}: {
  title?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("flex flex-col gap-2", className)}>
      {title && <h2 className="px-1 text-headline text-label">{title}</h2>}
      <div className="divide-y divide-separator rounded-lg border border-separator bg-content">{children}</div>
      {footer && <p className="px-1 text-callout text-label-secondary">{footer}</p>}
    </section>
  );
}

export function FormRow({
  label,
  description,
  htmlFor,
  labelId,
  children,
}: {
  label: ReactNode;
  description?: ReactNode;
  /** Associates the visible label with its control when the control is a single input. */
  htmlFor?: string;
  /** Id for the label, for controls that reference it with aria-labelledby. */
  labelId?: string;
  children: ReactNode;
}) {
  const Label = htmlFor ? "label" : "div";
  return (
    <div className="flex min-h-12 flex-col gap-x-6 gap-y-2 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 flex-1">
        <Label id={labelId} htmlFor={htmlFor} className="block text-body text-label">
          {label}
        </Label>
        {description && <p className="mt-0.5 text-callout text-label-secondary">{description}</p>}
      </div>
      <div className="flex shrink-0 items-center">{children}</div>
    </div>
  );
}
