"use client";

import { Button } from "@repo/ui/button";
import { InlineMessage } from "@repo/ui/inline-message";
import { TextField } from "@repo/ui/text-field";
import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { signUpAction } from "@/app/[locale]/(auth)/actions";
import { IDLE } from "@/lib/form-state";
import { FormError, useFieldError } from "./form-feedback";

export function SignUpForm() {
  const t = useTranslations("Auth");
  const [state, action, pending] = useActionState(signUpAction, IDLE);
  const fieldError = useFieldError(state);

  if (state.status === "success") {
    return (
      <InlineMessage tone="success" title={t("signUp.sentTitle")}>
        {t("signUp.sentBody", { email: state.values?.email ?? "" })}
      </InlineMessage>
    );
  }

  return (
    <form action={action} noValidate className="flex flex-col gap-4">
      <FormError state={state} />
      <TextField
        label={t("fields.email")}
        name="email"
        type="email"
        autoComplete="email"
        placeholder="name@example.com"
        required
        defaultValue={state.status === "error" ? state.values?.email : undefined}
        error={fieldError("email")}
      />
      <TextField
        label={t("fields.password")}
        name="password"
        type="password"
        autoComplete="new-password"
        required
        minLength={8}
        maxLength={72}
        hint={t("fields.passwordHint")}
        error={fieldError("password")}
      />
      <Button type="submit" variant="primary" size="lg" disabled={pending} className="w-full">
        {pending ? t("signUp.pending") : t("signUp.submit")}
      </Button>
    </form>
  );
}
