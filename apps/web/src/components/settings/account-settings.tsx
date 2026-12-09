"use client";

import { Button } from "@repo/ui/button";
import { FormGroup } from "@repo/ui/form-group";
import { InlineMessage } from "@repo/ui/inline-message";
import { TextField } from "@repo/ui/text-field";
import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { signOutAction } from "@/app/[locale]/(auth)/actions";
import { updateProfileAction } from "@/app/[locale]/app/settings/actions";
import { FormError, useFieldError } from "@/components/auth/form-feedback";
import { IDLE } from "@/lib/form-state";

export function AccountSettings({
  email,
  displayName,
  workspaceName,
}: {
  email: string;
  displayName: string;
  workspaceName: string;
}) {
  const t = useTranslations("Settings.account");
  const [state, action, pending] = useActionState(updateProfileAction, IDLE);
  const fieldError = useFieldError(state);

  return (
    <FormGroup title={t("heading")}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="min-w-0">
          <p className="text-body text-label">{t("email")}</p>
          <p className="truncate text-callout text-label-secondary">{email}</p>
        </div>
        <form action={signOutAction}>
          <Button type="submit" variant="secondary">
            {t("signOut")}
          </Button>
        </form>
      </div>
      <form action={action} noValidate className="flex flex-col gap-4 px-4 py-4">
        <FormError state={state} />
        {state.status === "success" && <InlineMessage tone="success">{t("saved")}</InlineMessage>}
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label={t("displayName")}
            name="displayName"
            autoComplete="name"
            maxLength={80}
            defaultValue={displayName}
            error={fieldError("displayName")}
          />
          <TextField
            label={t("workspaceName")}
            name="workspaceName"
            maxLength={80}
            defaultValue={workspaceName}
            error={fieldError("workspaceName")}
          />
        </div>
        <div className="flex justify-end">
          <Button type="submit" variant="primary" disabled={pending}>
            {t("save")}
          </Button>
        </div>
      </form>
    </FormGroup>
  );
}
