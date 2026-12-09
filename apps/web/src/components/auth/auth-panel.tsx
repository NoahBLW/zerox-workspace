import type { ReactNode } from "react";

/** Title, short explanation and content of an authentication page. */
export function AuthPanel({
  title,
  description,
  children,
  footer,
}: {
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <section aria-labelledby="auth-title" className="flex flex-col gap-6">
      <div>
        <h1 id="auth-title" className="text-title-1">
          {title}
        </h1>
        {description && <p className="mt-2 text-body text-pretty text-label-secondary">{description}</p>}
      </div>
      {children}
      {footer && <div className="border-t border-separator pt-4 text-body text-label-secondary">{footer}</div>}
    </section>
  );
}
