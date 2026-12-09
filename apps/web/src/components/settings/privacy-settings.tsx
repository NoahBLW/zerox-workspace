"use client";

import { Button, buttonClassName } from "@repo/ui/button";
import { Dialog, DialogClose, DialogContent, DialogHeader } from "@repo/ui/dialog";
import { FormGroup, FormRow } from "@repo/ui/form-group";
import { TextField } from "@repo/ui/text-field";
import { useTranslations } from "next-intl";
import { useActionState, useState } from "react";
import { deleteAccountAction } from "@/app/[locale]/app/settings/actions";
import { FormError, useFieldError } from "@/components/auth/form-feedback";
import { IDLE } from "@/lib/form-state";

/**
 * Export and deletion are features, not support requests (HIG › Managing
 * accounts: "Provide a clear way to initiate account deletion").
 */
export function PrivacySettings() {
  const t = useTranslations("Settings.privacy");
  const [open, setOpen] = useState(false);

  return (
    <FormGroup title={t("heading")} footer={t("footer")}>
      <FormRow label={t("export.label")} description={t("export.description")}>
        {/* A plain download link to an API route: next/link would try to prefetch and route it. */}
        <a href="/api/account/export" download className={buttonClassName({ variant: "secondary" })}>
          {t("export.action")}
        </a>
      </FormRow>
      <FormRow label={t("delete.label")} description={t("delete.description")}>
        <Button variant="destructive" onClick={() => setOpen(true)}>
          {t("delete.action")}
        </Button>
      </FormRow>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent closeLabel={t("delete.cancel")}>
          <DialogHeader title={t("delete.confirmTitle")} description={t("delete.confirmBody")} />
          <DeleteAccountForm />
        </DialogContent>
      </Dialog>
    </FormGroup>
  );
}

function DeleteAccountForm() {
  const t = useTranslations("Settings.privacy.delete");
  const [state, action, pending] = useActionState(deleteAccountAction, IDLE);
  const fieldError = useFieldError(state);

  return (
    <form action={action} noValidate className="flex flex-col gap-4 px-5 py-4">
      <FormError state={state} />
      <TextField
        label={t("password")}
        name="password"
        type="password"
        autoComplete="current-password"
        required
        hint={t("passwordHint")}
        error={fieldError("password")}
      />
      {/* Cancel first (leading), the deliberate destructive action last; neither is the default (HIG › Alerts). */}
      <div className="flex justify-end gap-2">
        <DialogClose asChild>
          <Button type="button" variant="secondary">
            {t("cancel")}
          </Button>
        </DialogClose>
        <Button type="submit" variant="destructive" disabled={pending}>
          {pending ? t("pending") : t("confirm")}
        </Button>
      </div>
    </form>
  );
}
