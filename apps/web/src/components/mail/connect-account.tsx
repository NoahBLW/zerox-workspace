"use client";

import { product } from "@repo/core/product";
import { Button } from "@repo/ui/button";
import { Dialog, DialogContent, DialogHeader } from "@repo/ui/dialog";
import { InlineMessage } from "@repo/ui/inline-message";
import { TextField } from "@repo/ui/text-field";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronRight, ExternalLink, KeyRound, LogIn, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { mailKeys } from "@/lib/mail/client";
import {
  connectMailAccountAction,
  detectMailProviderAction,
  type ConnectError,
  type DetectedProvider,
} from "@/lib/server/mail/actions";
import { useOptionalMail } from "./mail-provider";

/** Opens the account assistant in a sheet-like dialog. */
export function ConnectAccountButton({ variant = "primary" }: { variant?: "primary" | "secondary" }) {
  const t = useTranslations("Mail.connect");
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button variant={variant} onClick={() => setOpen(true)}>
        <Plus aria-hidden className="size-4" />
        {t("title")}
      </Button>
      <DialogContent closeLabel={t("title")} className="w-[min(34rem,calc(100vw-2rem))]">
        <DialogHeader title={t("title")} description={t("description")} />
        <div className="overflow-y-auto px-5 py-4">
          <ConnectAccountForm onDone={() => setOpen(false)} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

const SIGN_IN_NAMES = { google: "Google", microsoft: "Microsoft" } as const;
type SignIn = keyof typeof SIGN_IN_NAMES;

/** The link that starts signing in with Google or Microsoft; the server redirects to the provider. */
export function signInHref(provider: SignIn, returnTo: string, options: { hint?: string; accountId?: string } = {}) {
  const params = new URLSearchParams({ return: returnTo });
  if (options.hint) params.set("hint", options.hint);
  if (options.accountId) params.set("account", options.accountId);
  return `/api/mail/oauth/${provider}/start?${params}`;
}

/**
 * Connecting a mail account in two steps: the address (settings are detected
 * on the server), then either signing in with Google or Microsoft (Gmail API,
 * Microsoft Graph) or the app-specific password with instructions for the
 * provider. Password connections are tested with the real servers before
 * anything is stored; errors say what went wrong and how to fix it.
 */
export function ConnectAccountForm({ onDone }: { onDone?: (accountId: string) => void }) {
  const t = useTranslations("Mail");
  const id = useId();
  const mail = useOptionalMail();
  const queryClient = useQueryClient();
  const pathname = usePathname();
  const signIn = mail?.mailboxes.signIn ?? { google: false, microsoft: false };

  const [email, setEmail] = useState("");
  const [provider, setProvider] = useState<DetectedProvider | null>(null);
  const [password, setPassword] = useState("");
  const [senderName, setSenderName] = useState("");
  const [username, setUsername] = useState("");
  const [imapHost, setImapHost] = useState("");
  const [imapPort, setImapPort] = useState("993");
  const [smtpHost, setSmtpHost] = useState("");
  const [smtpPort, setSmtpPort] = useState("587");
  const [showServers, setShowServers] = useState(false);
  const [pending, setPending] = useState<"detect" | "connect" | null>(null);
  const [error, setError] = useState<ConnectError | null>(null);
  const [usePassword, setUsePassword] = useState(false);
  const passwordField = useRef<HTMLInputElement>(null);
  const signInLink = useRef<HTMLAnchorElement>(null);
  const signInWith = provider?.signIn && !usePassword ? provider.signIn : null;

  // Step two: move focus to the next thing to do — the sign-in, or the password field.
  useEffect(() => {
    if (!provider) return;
    if (signInWith) signInLink.current?.focus();
    else passwordField.current?.focus();
  }, [provider, signInWith]);

  const message = (code: ConnectError) => t(`errors.${code}` as "errors.failed");

  const detect = async () => {
    setPending("detect");
    setError(null);
    const result = await detectMailProviderAction(email).catch(() => ({
      ok: false as const,
      error: "network" as const,
    }));
    setPending(null);
    if (!result.ok) return setError(result.error);
    const found = result.provider;
    setProvider(found);
    setUsername(found.username);
    setImapHost(found.imapHost);
    setImapPort(String(found.imapPort));
    setSmtpHost(found.smtpHost);
    setSmtpPort(String(found.smtpPort));
    setShowServers(found.source === "guess" || !found.imapHost);
    setUsePassword(false);
    if (found.auth === "oauth" && found.id === "outlook" && !found.signIn) setError("oauth_required");
    if (found.auth === "unsupported") setError("unsupported_provider");
  };

  const connect = async () => {
    if (!provider) return;
    if (!password) return setError("password_required");
    setPending("connect");
    setError(null);
    const result = await connectMailAccountAction({
      email,
      password,
      username,
      senderName,
      imapHost,
      imapPort: Number(imapPort),
      smtpHost,
      smtpPort: Number(smtpPort),
    }).catch(() => ({ ok: false as const, error: "network" as const }));
    setPending(null);
    if (!result.ok) return setError(result.error);
    setPassword("");
    await queryClient.invalidateQueries({ queryKey: mailKeys.mailboxes });
    mail?.notify({ message: t("connect.connected", { email }) });
    void mail?.syncNow();
    onDone?.(result.accountId);
  };

  const blocked = error === "oauth_required" || error === "unsupported_provider";
  const appSpecific = provider?.auth === "appPassword";

  const offered = (Object.keys(SIGN_IN_NAMES) as SignIn[]).filter((key) => signIn[key]);

  if (!provider) {
    return (
      <div className="flex flex-col gap-4">
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void detect();
          }}
        >
          <TextField
            label={t("connect.email")}
            type="email"
            autoComplete="email"
            placeholder={t("connect.emailPlaceholder")}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            error={error ? message(error) : undefined}
            required
          />
          <div className="flex justify-end">
            <Button type="submit" variant="primary" disabled={pending !== null || !email.trim()}>
              {pending === "detect" ? t("connect.detecting") : t("connect.continue")}
            </Button>
          </div>
        </form>
        {offered.length > 0 && (
          <>
            <div className="flex items-center gap-3 text-callout text-label-secondary" aria-hidden>
              <span className="h-px flex-1 bg-separator" />
              {t("connect.or")}
              <span className="h-px flex-1 bg-separator" />
            </div>
            <div className="flex flex-col gap-2">
              {offered.map((key) => (
                <Button key={key} asChild variant="secondary">
                  <a href={signInHref(key, pathname)}>
                    <LogIn aria-hidden />
                    {t("connect.continueWith", { provider: SIGN_IN_NAMES[key] })}
                  </a>
                </Button>
              ))}
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void connect();
      }}
    >
      <div className="flex items-center gap-2 rounded-md bg-window px-3 py-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-body font-medium text-label">{email}</p>
          <p className="text-callout text-label-secondary">
            {provider.source === "guess"
              ? t("connect.guessed", { domain: email.split("@")[1] ?? "" })
              : t("connect.detected", { provider: provider.name })}
          </p>
        </div>
        <Button
          type="button"
          variant="plain"
          size="sm"
          onClick={() => {
            setProvider(null);
            setError(null);
            setPassword("");
          }}
        >
          {t("connect.change")}
        </Button>
      </div>

      {error && <InlineMessage tone="error">{message(error)}</InlineMessage>}

      {!blocked && signInWith && (
        <>
          <section aria-labelledby={`${id}-sign-in`} className="rounded-md border border-separator px-4 py-3">
            <h3 id={`${id}-sign-in`} className="flex items-center gap-2 text-headline text-label">
              <LogIn aria-hidden className="size-4 text-accent-text" />
              {t("connect.signIn.title", { provider: SIGN_IN_NAMES[signInWith] })}
            </h3>
            <p className="mt-2 text-body text-label">
              {t("connect.signIn.body", { provider: SIGN_IN_NAMES[signInWith], product: product.name })}
            </p>
            <p className="mt-2 text-callout text-label-secondary">
              {t("connect.signIn.revoke", { provider: SIGN_IN_NAMES[signInWith] })}
            </p>
          </section>
          <p className="text-callout text-label-secondary">{t("connect.privacy")}</p>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {provider.auth !== "oauth" || provider.id === "gmail" ? (
              <Button type="button" variant="plain" onClick={() => setUsePassword(true)}>
                {t("connect.useAppPassword")}
              </Button>
            ) : null}
            <Button asChild variant="primary">
              <a ref={signInLink} href={signInHref(signInWith, pathname, { hint: email.trim() })}>
                {t("connect.continueWith", { provider: SIGN_IN_NAMES[signInWith] })}
              </a>
            </Button>
          </div>
        </>
      )}

      {!blocked && !signInWith && (
        <>
          {appSpecific && (
            <section aria-labelledby={`${id}-app-password`} className="rounded-md border border-separator px-4 py-3">
              <h3 id={`${id}-app-password`} className="flex items-center gap-2 text-headline text-label">
                <KeyRound aria-hidden className="size-4 text-accent-text" />
                {t("connect.appPassword.title")}
              </h3>
              {provider.id === "icloud" ? (
                <>
                  <ol className="mt-2 flex list-decimal flex-col gap-1 pl-5 text-body text-label">
                    {(["step1", "step2", "step3"] as const).map((step) => (
                      <li key={step}>{t(`connect.appPassword.icloudSteps.${step}`, { product: product.name })}</li>
                    ))}
                  </ol>
                  <p className="mt-2 text-callout text-label-secondary">{t("connect.appPassword.icloudNote")}</p>
                </>
              ) : (
                <p className="mt-2 text-body text-label">
                  {provider.id === "gmail"
                    ? t("connect.appPassword.gmailNote")
                    : t("connect.appPassword.genericNote", { provider: provider.name })}
                </p>
              )}
              {provider.appPasswordHelp && (
                <a
                  href={provider.appPasswordHelp}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-flex items-center gap-1 text-body text-accent-text underline"
                >
                  {t("connect.appPassword.help", { provider: provider.name })}
                  <ExternalLink aria-hidden className="size-3.5" />
                </a>
              )}
            </section>
          )}

          <TextField
            label={appSpecific ? t("connect.passwordAppSpecific") : t("connect.password")}
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            hint={t("connect.passwordHint", { host: imapHost || provider.name })}
            required
            ref={passwordField}
          />
          <TextField
            label={t("connect.senderName")}
            autoComplete="name"
            maxLength={80}
            value={senderName}
            onChange={(event) => setSenderName(event.target.value)}
            hint={t("connect.senderNameHint")}
          />

          <div>
            <button
              type="button"
              aria-expanded={showServers}
              aria-controls={`${id}-servers`}
              onClick={() => setShowServers((open) => !open)}
              className="flex items-center gap-1 rounded-sm py-1 text-body font-medium text-label hover:text-label-secondary"
            >
              <ChevronRight
                aria-hidden
                className={`size-4 transition-transform motion-reduce:transition-none ${showServers ? "rotate-90" : ""}`}
              />
              {t("connect.serverSettings")}
            </button>
            {showServers && (
              <div id={`${id}-servers`} className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_7rem]">
                <TextField
                  className="sm:col-span-2"
                  label={t("connect.username")}
                  autoComplete="username"
                  spellCheck={false}
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  hint={t("connect.usernameHint")}
                />
                <TextField
                  label={t("connect.imapHost")}
                  spellCheck={false}
                  value={imapHost}
                  onChange={(event) => setImapHost(event.target.value)}
                />
                <PortField label={t("connect.imapPort")} value={imapPort} onChange={setImapPort} />
                <TextField
                  label={t("connect.smtpHost")}
                  spellCheck={false}
                  value={smtpHost}
                  onChange={(event) => setSmtpHost(event.target.value)}
                />
                <PortField label={t("connect.smtpPort")} value={smtpPort} onChange={setSmtpPort} />
                <p className="text-callout text-label-secondary sm:col-span-2">{t("connect.portHint")}</p>
              </div>
            )}
          </div>

          <p className="text-callout text-label-secondary">{t("connect.privacy")}</p>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {provider.signIn && (
              <Button type="button" variant="plain" onClick={() => setUsePassword(false)}>
                {t("connect.useSignIn", { provider: SIGN_IN_NAMES[provider.signIn] })}
              </Button>
            )}
            <Button type="submit" variant="primary" disabled={pending !== null}>
              {pending === "connect" ? t("connect.connecting") : t("connect.connect")}
            </Button>
          </div>
        </>
      )}
    </form>
  );
}

/** Ports as numbers; the server accepts only encrypted mail ports and says so when another one is entered. */
function PortField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <TextField
      label={label}
      inputMode="numeric"
      pattern="[0-9]*"
      maxLength={5}
      value={value}
      onChange={(event) => onChange(event.target.value.replace(/\D/g, ""))}
    />
  );
}
