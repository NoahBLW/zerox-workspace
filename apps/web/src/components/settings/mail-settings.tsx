"use client";

import { AlertDialog } from "@repo/ui/alert-dialog";
import { Badge } from "@repo/ui/badge";
import { Button } from "@repo/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@repo/ui/dropdown-menu";
import { FormGroup } from "@repo/ui/form-group";
import { IconButton } from "@repo/ui/icon-button";
import { InlineMessage } from "@repo/ui/inline-message";
import { TextField } from "@repo/ui/text-field";
import { useQueryClient } from "@tanstack/react-query";
import { Ellipsis, KeyRound, LogIn, Trash2, UserRound } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ConnectAccountButton, signInHref } from "@/components/mail/connect-account";
import { useMail } from "@/components/mail/mail-provider";
import { mailKeys } from "@/lib/mail/client";
import type { MailAccountView } from "@/lib/mail/types";
import {
  removeMailAccountAction,
  testMailAccountAction,
  updateMailAccountAction,
  updateMailPasswordAction,
  type ConnectError,
} from "@/lib/server/mail/actions";

/** Settings › Mail Accounts: check, fix, rename and remove connections, with errors that say how to fix them. */
export function MailSettings() {
  const t = useTranslations("Mail.settings");
  const te = useTranslations("Mail.errors");
  const mail = useMail();
  const { accounts } = mail.mailboxes;

  return (
    <section id="mail" aria-labelledby="mail-settings-title" className="flex scroll-mt-16 flex-col gap-2">
      <div className="flex items-end justify-between gap-3 px-1">
        <div>
          <h2 id="mail-settings-title" className="text-headline text-label">
            {t("title")}
          </h2>
          <p className="text-callout text-label-secondary">{t("description")}</p>
        </div>
        {mail.configured && accounts.length > 0 && <ConnectAccountButton variant="secondary" />}
      </div>
      {!mail.configured ? (
        <FormGroup>
          <div className="px-4 py-3">
            <InlineMessage tone="info">{te("mail_not_configured")}</InlineMessage>
          </div>
        </FormGroup>
      ) : accounts.length === 0 ? (
        <FormGroup>
          <div className="flex flex-col items-start gap-3 px-4 py-4">
            <p className="text-body text-label-secondary">{t("empty")}</p>
            <ConnectAccountButton />
          </div>
        </FormGroup>
      ) : (
        <FormGroup>
          {accounts.map((account) => (
            <AccountRow key={account.id} account={account} />
          ))}
        </FormGroup>
      )}
    </section>
  );
}

/** Accounts signed in with OAuth renew access by signing in again; they have no password here. */
const SIGN_IN = { gmail: ["google", "Google"], outlook: ["microsoft", "Microsoft"] } as const;

function AccountRow({ account }: { account: MailAccountView }) {
  const t = useTranslations("Mail");
  const locale = useLocale();
  const pathname = usePathname();
  const signIn =
    account.authMethod === "oauth" && (account.provider === "gmail" || account.provider === "outlook")
      ? SIGN_IN[account.provider]
      : null;
  const signInAgain = signIn ? signInHref(signIn[0], pathname, { accountId: account.id }) : null;
  const needsSignIn =
    signIn !== null &&
    account.status === "error" &&
    (account.lastError === "auth_failed" || account.lastError === "oauth_expired");
  const queryClient = useQueryClient();
  const { notify } = useMail();
  const [panel, setPanel] = useState<"password" | "sender" | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [value, setValue] = useState("");
  const panelField = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (panel) panelField.current?.focus();
  }, [panel]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: mailKeys.mailboxes });
  const errorText = (code: string) => t(`errors.${code}` as "errors.failed");

  const run = async (action: () => Promise<{ ok: true } | { ok: false; error: ConnectError }>, success: string) => {
    setBusy(true);
    setResult(null);
    const outcome = await action().catch(() => ({ ok: false as const, error: "network" as const }));
    setBusy(false);
    await refresh();
    if (outcome.ok) {
      setResult({ tone: "success", text: success });
      setPanel(null);
      setValue("");
    } else setResult({ tone: "error", text: errorText(outcome.error) });
  };

  const lastChecked = account.lastSyncedAt
    ? t("settings.lastChecked", {
        time: new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(
          new Date(account.lastSyncedAt),
        ),
      })
    : t("settings.neverChecked");

  return (
    <div className="flex flex-col gap-3 px-4 py-3">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-body font-medium text-label">{account.emailAddress}</p>
          <p className="text-callout text-label-secondary">
            {account.senderName ? `${account.senderName} · ` : ""}
            {signIn ? `${t("settings.signedInWith", { provider: signIn[1] })} · ` : ""}
            {lastChecked}
          </p>
        </div>
        <Badge variant={account.status === "error" ? "outline" : "plain"}>
          {t(`settings.status.${account.status}`)}
        </Badge>
        <Button
          variant="secondary"
          size="sm"
          disabled={busy}
          onClick={() => void run(() => testMailAccountAction(account.id), t("settings.checkOk"))}
        >
          {busy && !panel ? t("settings.checking") : t("settings.check")}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <IconButton
              label={t("settings.options", { email: account.emailAddress })}
              icon={<Ellipsis aria-hidden />}
            />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            {signInAgain ? (
              <DropdownMenuItem icon={<LogIn aria-hidden />} onSelect={() => window.location.assign(signInAgain)}>
                {t("settings.signInAgain")}
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem
                icon={<KeyRound aria-hidden />}
                onSelect={() => (setPanel("password"), setValue(""), setResult(null))}
              >
                {t("settings.updatePassword")}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              icon={<UserRound aria-hidden />}
              onSelect={() => (setPanel("sender"), setValue(account.senderName ?? ""), setResult(null))}
            >
              {t("settings.senderName")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem icon={<Trash2 aria-hidden />} onSelect={() => setConfirmRemove(true)}>
              {t("settings.remove")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {needsSignIn && signInAgain && !result ? (
        <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center">
          <InlineMessage tone="error" className="flex-1">
            {t("settings.signInExpired", { provider: signIn[1] })}
          </InlineMessage>
          <Button asChild variant="primary" size="sm">
            <a href={signInAgain}>{t("settings.signInAgain")}</a>
          </Button>
        </div>
      ) : (
        account.status === "error" &&
        account.lastError &&
        !result && <InlineMessage tone="error">{errorText(account.lastError)}</InlineMessage>
      )}
      {result && <InlineMessage tone={result.tone}>{result.text}</InlineMessage>}

      {panel && (
        <form
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
          onSubmit={(event) => {
            event.preventDefault();
            if (panel === "password")
              void run(() => updateMailPasswordAction(account.id, value), t("settings.passwordUpdated"));
            else void run(() => updateMailAccountAction(account.id, value), t("settings.senderSaved"));
          }}
        >
          <TextField
            className="flex-1"
            label={panel === "password" ? t("settings.newPassword") : t("settings.senderName")}
            type={panel === "password" ? "password" : "text"}
            autoComplete="off"
            maxLength={panel === "password" ? 512 : 80}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            ref={panelField}
          />
          <div className="flex gap-2">
            <Button type="button" variant="secondary" onClick={() => setPanel(null)}>
              {t("settings.cancel")}
            </Button>
            <Button type="submit" variant="primary" disabled={busy || (panel === "password" && !value)}>
              {busy ? t("settings.saving") : t("settings.save")}
            </Button>
          </div>
        </form>
      )}

      <AlertDialog
        open={confirmRemove}
        onOpenChange={setConfirmRemove}
        title={t("settings.removeTitle", { email: account.emailAddress })}
        description={t("settings.removeDescription")}
        cancelLabel={t("settings.cancel")}
        action={{
          label: t("settings.removeConfirm"),
          variant: "destructive",
          onSelect: () =>
            void (async () => {
              const outcome = await removeMailAccountAction(account.id).catch(() => ({
                ok: false as const,
                error: "network" as const,
              }));
              await queryClient.invalidateQueries({ queryKey: ["mail"] });
              notify(
                outcome.ok ? { message: t("settings.removed") } : { message: errorText(outcome.error), tone: "error" },
              );
            })(),
        }}
      />
    </div>
  );
}
