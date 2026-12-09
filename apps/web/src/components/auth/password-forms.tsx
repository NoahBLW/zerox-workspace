"use client";

import { Button } from "@repo/ui/button";
import { InlineMessage } from "@repo/ui/inline-message";
import { TextField } from "@repo/ui/text-field";
import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { requestPasswordResetAction, updatePasswordAction } from "@/app/[locale]/(auth)/actions";
import { IDLE } from "@/lib/form-state";
import { FormError, useFieldError } from "./form-feedback";

export function ForgotPasswordForm() {
  const t = useTranslations("Auth");
  const [state, action, pending] = useActionState(requestPasswordResetAction, IDLE);
  const fieldError = useFieldError(state);

  if (state.status === "success") {
    return (
      <InlineMessage tone="success" title={t("forgot.sentTitle")}>
        {t("forgot.sentBody", { email: state.values?.email ?? "" })}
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
      <Button type="submit" variant="primary" size="lg" disabled={pending} className="w-full">
        {pending ? t("forgot.pending") : t("forgot.submit")}
      </Button>
    </form>
  );
}

export function ResetPasswordForm() {
  const t = useTranslations("Auth");
  const [state, action, pending] = useActionState(updatePasswordAction, IDLE);
  const fieldError = useFieldError(state);

  return (
    <form action={action} noValidate className="flex flex-col gap-4">
      <FormError state={state} />
      <TextField
        label={t("fields.newPassword")}
        name="password"
        type="password"
        autoComplete="new-password"
        required
        minLength={8}
        maxLength={72}
        hint={t("fields.passwordHint")}
        error={fieldError("password")}
      />
      <TextField
        label={t("fields.confirmPassword")}
        name="confirm"
        type="password"
        autoComplete="new-password"
        required
        error={fieldError("confirm")}
      />
      <Button type="submit" variant="primary" size="lg" disabled={pending} className="w-full">
        {pending ? t("reset.pending") : t("reset.submit")}
      </Button>
    </form>
  );
}
