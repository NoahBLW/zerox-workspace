"use client";

import { ACCENT_COLORS, THEME_PREFERENCES, parseAccentColor, parseThemePreference } from "@repo/core/preferences";
import { Button, buttonClassName } from "@repo/ui/button";
import { SegmentedControl } from "@repo/ui/segmented-control";
import { Select } from "@repo/ui/select";
import { SwatchPicker } from "@repo/ui/swatch-picker";
import { TextField } from "@repo/ui/text-field";
import { InlineMessage } from "@repo/ui/inline-message";
import { CircleCheck, Monitor, Moon, Sun } from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useActionState, useId, useState } from "react";
import { completeSetupAction, saveSetupPreferencesAction, saveSetupProfileAction } from "@/app/[locale]/setup/actions";
import { FormError, useFieldError } from "@/components/auth/form-feedback";
import { ConnectAccountForm } from "@/components/mail/connect-account";
import { MailProvider, useMail } from "@/components/mail/mail-provider";
import type { MailboxesResponse } from "@/lib/mail/types";
import { applyPreview } from "@/lib/client-preferences";
import { IDLE } from "@/lib/form-state";

function Actions({ back, skip, children }: { back?: string; skip?: boolean; children: React.ReactNode }) {
  const t = useTranslations("Setup");
  return (
    <div className="flex items-center justify-between gap-3 border-t border-separator pt-5">
      <div>
        {back && (
          <Link href={back} className={buttonClassName({ variant: "plain" })}>
            {t("back")}
          </Link>
        )}
        {skip && (
          <Button type="submit" variant="plain" formAction={completeSetupAction} formNoValidate>
            {t("skip")}
          </Button>
        )}
      </div>
      {children}
    </div>
  );
}

export function ProfileStep({ displayName, workspaceName }: { displayName: string; workspaceName: string }) {
  const t = useTranslations("Setup");
  const [state, action, pending] = useActionState(saveSetupProfileAction, IDLE);
  const fieldError = useFieldError(state);
  return (
    <form action={action} noValidate className="flex flex-col gap-5">
      <FormError state={state} />
      <TextField
        label={t("profile.displayName")}
        name="displayName"
        autoComplete="name"
        maxLength={80}
        defaultValue={displayName}
        hint={t("profile.displayNameHint")}
        error={fieldError("displayName")}
      />
      <TextField
        label={t("profile.workspaceName")}
        name="workspaceName"
        maxLength={80}
        defaultValue={workspaceName}
        placeholder={t("profile.workspacePlaceholder")}
        hint={t("profile.workspaceHint")}
        error={fieldError("workspaceName")}
      />
      <Actions skip>
        <Button type="submit" variant="primary" disabled={pending}>
          {t("continue")}
        </Button>
      </Actions>
    </form>
  );
}

const THEME_ICONS = { system: <Monitor aria-hidden />, light: <Sun aria-hidden />, dark: <Moon aria-hidden /> };

export function PreferencesStep({ theme, accent, locale }: { theme: string; accent: string; locale: string | null }) {
  const t = useTranslations("Setup");
  const s = useTranslations("Settings");
  const [state, action, pending] = useActionState(saveSetupPreferencesAction, IDLE);
  const [mode, setMode] = useState(parseThemePreference(theme));
  const [color, setColor] = useState(parseAccentColor(accent));
  const [language, setLanguage] = useState<"auto" | "en" | "de">(locale === "en" || locale === "de" ? locale : "auto");
  const languageLabel = useId();

  return (
    <form action={action} className="flex flex-col gap-6">
      <FormError state={state} />
      <input type="hidden" name="theme" value={mode} />
      <input type="hidden" name="accent" value={color} />
      <input type="hidden" name="locale" value={language} />
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-body font-medium text-label">{s("appearance.label")}</legend>
        <SegmentedControl
          label={s("appearance.label")}
          value={mode}
          onValueChange={(value) => {
            setMode(value);
            applyPreview({ theme: value });
          }}
          options={THEME_PREFERENCES.map((value) => ({
            value,
            label: s(`appearance.${value}`),
            icon: THEME_ICONS[value],
          }))}
        />
        <p className="text-callout text-label-secondary">{s("appearance.description")}</p>
      </fieldset>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-body font-medium text-label">{s("accent.label")}</legend>
        <SwatchPicker
          label={s("accent.label")}
          value={color}
          onValueChange={(value) => {
            setColor(value);
            applyPreview({ accent: value });
          }}
          swatches={ACCENT_COLORS.map((value) => ({
            value,
            label: s(`accent.${value}`),
            color: `var(--zx-swatch-${value})`,
          }))}
        />
      </fieldset>
      <div className="flex flex-col gap-2">
        <span id={languageLabel} className="text-body font-medium text-label">
          {s("language.label")}
        </span>
        <Select
          label={s("language.label")}
          labelledBy={languageLabel}
          value={language}
          onValueChange={setLanguage}
          className="w-56"
          options={[
            { value: "auto", label: s("language.auto") },
            { value: "de", label: s("language.de") },
            { value: "en", label: s("language.en") },
          ]}
        />
        <p className="text-callout text-label-secondary">{s("language.description")}</p>
      </div>
      <Actions back="/setup?step=1">
        <Button type="submit" variant="primary" disabled={pending}>
          {t("continue")}
        </Button>
      </Actions>
    </form>
  );
}

export function FinishStep() {
  const t = useTranslations("Setup");
  return (
    <form action={completeSetupAction} className="flex flex-col gap-5">
      <Actions back="/setup?step=3">
        <Button type="submit" variant="primary">
          {t("getStarted")}
        </Button>
      </Actions>
    </form>
  );
}

/** Step 3: connect mail accounts. Optional; Settings › Mail Accounts offers the same later. */
export function MailStep({
  configured,
  initialMailboxes,
}: {
  configured: boolean;
  initialMailboxes: MailboxesResponse;
}) {
  return (
    <MailProvider configured={configured} initialMailboxes={initialMailboxes}>
      <MailStepContent />
    </MailProvider>
  );
}

function MailStepContent() {
  const t = useTranslations("Setup");
  const m = useTranslations("Mail");
  const mail = useMail();
  const accounts = mail.mailboxes.accounts;
  const [adding, setAdding] = useState(accounts.length === 0);

  return (
    <div className="flex flex-col gap-5">
      {!mail.configured ? (
        <InlineMessage tone="info">{m("errors.mail_not_configured")}</InlineMessage>
      ) : (
        <>
          {accounts.length > 0 && (
            <ul className="divide-y divide-separator rounded-lg border border-separator bg-content">
              {accounts.map((account) => (
                <li key={account.id} className="flex items-center gap-3 px-3.5 py-2.5">
                  <CircleCheck aria-hidden className="size-4 shrink-0 text-success-text" />
                  <span className="min-w-0 flex-1 truncate text-body">{account.emailAddress}</span>
                </li>
              ))}
            </ul>
          )}
          {adding ? (
            <div className="rounded-lg border border-separator bg-content p-4">
              <ConnectAccountForm onDone={() => setAdding(false)} />
            </div>
          ) : (
            <div>
              <Button variant="secondary" onClick={() => setAdding(true)}>
                {m("mailboxes.addAccount")}
              </Button>
            </div>
          )}
        </>
      )}
      <Actions back="/setup?step=2">
        <Link href="/setup?step=4" className={buttonClassName({ variant: accounts.length ? "primary" : "secondary" })}>
          {accounts.length ? t("continue") : m("setup.skip")}
        </Link>
      </Actions>
    </div>
  );
}
