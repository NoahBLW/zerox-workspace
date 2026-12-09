"use client";

import { Button } from "@repo/ui/button";
import { TextField } from "@repo/ui/text-field";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useActionState } from "react";
import { signInAction } from "@/app/[locale]/(auth)/actions";
import { IDLE } from "@/lib/form-state";
import { FormError, useFieldError } from "./form-feedback";

export function SignInForm({ next }: { next?: string | undefined }) {
  const t = useTranslations("Auth");
  const [state, action, pending] = useActionState(signInAction, IDLE);
  const fieldError = useFieldError(state);
  const email = state.status === "error" ? state.values?.email : undefined;

  return (
    <form action={action} noValidate className="flex flex-col gap-4">
      <FormError state={state} />
      {next && <input type="hidden" name="next" value={next} />}
      <TextField
        label={t("fields.email")}
        name="email"
        type="email"
        autoComplete="email"
        placeholder="name@example.com"
        required
        defaultValue={email}
        error={fieldError("email")}
      />
      <TextField
        label={t("fields.password")}
        name="password"
        type="password"
        autoComplete="current-password"
        required
        error={fieldError("password")}
      />
      <div className="-mt-1 text-callout">
        <Link href="/forgot-password" className="text-accent-text underline underline-offset-2">
          {t("signIn.forgot")}
        </Link>
      </div>
      <Button type="submit" variant="primary" size="lg" disabled={pending} className="w-full">
        {pending ? t("signIn.pending") : t("signIn.submit")}
      </Button>
    </form>
  );
}
