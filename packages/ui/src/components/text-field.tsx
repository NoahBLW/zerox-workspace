import type { ComponentPropsWithRef, ReactNode } from "react";
import { useId } from "react";
import { cn } from "../lib/cn";

export interface TextFieldProps extends Omit<ComponentPropsWithRef<"input">, "id"> {
  /** Visible label above the field (HIG › Text fields: keep a label, placeholders disappear). */
  label: ReactNode;
  /** Short hint below the field, e.g. password rules. */
  hint?: ReactNode;
  /** Error message shown next to the field; marks it invalid for assistive technology. */
  error?: ReactNode;
  id?: string;
}

/**
 * Labeled text input. Hint and error are linked with aria-describedby, the
 * error sets aria-invalid, and the error text replaces the hint so only one
 * message competes for attention.
 */
export function TextField({ label, hint, error, id, className, ...props }: TextFieldProps) {
  const generated = useId();
  const inputId = id ?? generated;
  const messageId = `${inputId}-message`;
  const message = error ?? hint;

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={inputId} className="text-body font-medium text-label">
        {label}
      </label>
      <input
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={message ? messageId : undefined}
        className={cn(
          "h-8 w-full rounded-sm bg-control px-2.5 text-body text-label shadow-control",
          "placeholder:text-label-secondary",
          "focus-visible:outline-3 focus-visible:outline-offset-0",
          "aria-invalid:shadow-[0_0_0_1px_var(--zx-danger)]",
          "disabled:opacity-60",
        )}
        {...props}
      />
      {message && (
        <p id={messageId} className={cn("text-callout", error ? "text-danger-text" : "text-label-secondary")}>
          {message}
        </p>
      )}
    </div>
  );
}
