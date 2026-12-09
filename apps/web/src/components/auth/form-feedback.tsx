"use client";

import { InlineMessage } from "@repo/ui/inline-message";
import { useTranslations } from "next-intl";
import type { FormState } from "@/lib/form-state";

/** Shows the form-level error of a Server Action result: what happened and what to do. */
export function FormError({ state }: { state: FormState }) {
  const t = useTranslations("AuthErrors");
  if (state.status !== "error" || !state.formError) return null;
  const key = state.formError;
  return (
    <InlineMessage tone="error" title={t(`${key}.title`)}>
      {t(`${key}.solution`)}
    </InlineMessage>
  );
}

/** Translates a field's validation key, if any. */
export function useFieldError(state: FormState) {
  const t = useTranslations("Validation");
  return (field: string): string | undefined => {
    if (state.status !== "error") return undefined;
    const key = state.fieldErrors?.[field];
    return key ? t(key as Parameters<typeof t>[0]) : undefined;
  };
}
