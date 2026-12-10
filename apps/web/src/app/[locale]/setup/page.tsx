import { product } from "@repo/core/product";
import { PHASES, phase } from "@repo/core/roadmap";
import { Badge } from "@repo/ui/badge";
import { cn } from "@repo/ui/cn";
import { Bot, Download, Lock, Plug, SquareTerminal } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations } from "next-intl/server";
import { ProductMark } from "@/components/product-mark";
import { FinishStep, MailStep, PreferencesStep, ProfileStep } from "@/components/setup/setup-steps";
import { resolveLocale } from "@/i18n/locale";
import { DEFAULT_APP_PATH } from "@/lib/auth-paths";
import { getProfile } from "@/lib/server/auth";
import { loadMailboxes } from "@/lib/server/mail/accounts";
import { isMailConfigured } from "@/lib/server/mail/config";
import { createSupabaseServerClient } from "@/lib/server/supabase";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const STEPS = ["profile", "preferences", "mail", "finish"] as const;
const ASSURANCES = [
  { key: "stored", icon: Lock },
  { key: "control", icon: Download },
] as const;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await resolveLocale(params);
  const t = await getTranslations({ locale, namespace: "Setup" });
  return { title: t("title"), robots: { index: false } };
}

/**
 * Setup assistant shown once after the first sign-in. Four short steps, every
 * one optional; everything can be changed later in Settings. Connections join
 * this flow in the phases that build them (mail since phase 3); the last step
 * lists the ones still planned.
 */
export default async function SetupPage({ params, searchParams }: Props) {
  await resolveLocale(params);
  const profile = await getProfile();
  if (profile.onboarding_completed_at) redirect(DEFAULT_APP_PATH);

  const t = await getTranslations("Setup");
  const { Setup, Settings, Common, Validation, AuthErrors, Mail: MailMessages } = await getMessages();
  const requested = Number((await searchParams).step);
  const index = Number.isInteger(requested) && requested >= 1 && requested <= STEPS.length ? requested - 1 : 0;
  const step = STEPS[index]!;

  const upcoming = [
    { key: "ai", icon: Bot, phase: phase("assistant").number },
    { key: "companion", icon: Plug, phase: phase("connect").number },
    { key: "agents", icon: SquareTerminal, phase: phase("projects").number },
  ] as const;

  return (
    <NextIntlClientProvider messages={{ Setup, Settings, Common, Validation, AuthErrors, Mail: MailMessages }}>
      <div className="flex min-h-dvh flex-col bg-window">
        <header className="flex h-14 items-center gap-2 px-6 text-headline text-label">
          <ProductMark className="size-5 text-accent" />
          {product.name}
        </header>
        <main className="flex flex-1 justify-center px-4 pt-[4vh] pb-16">
          <section aria-labelledby="setup-title" className="w-full max-w-[30rem]">
            <ol className="mb-6 flex gap-1.5" aria-label={t("progress", { current: index + 1, total: STEPS.length })}>
              {STEPS.map((name, i) => (
                <li
                  key={name}
                  aria-current={i === index ? "step" : undefined}
                  className={cn("h-1 flex-1 rounded-full", i <= index ? "bg-accent" : "bg-separator-strong")}
                >
                  <span className="sr-only">{t(`${name}.title`)}</span>
                </li>
              ))}
            </ol>
            <p className="text-callout text-label-secondary">
              {t("progress", { current: index + 1, total: STEPS.length })}
            </p>
            <h1 id="setup-title" className="mt-1 text-title-1">
              {t(`${step}.title`)}
            </h1>
            <p className="mt-2 mb-6 text-body text-pretty text-label-secondary">{t(`${step}.description`)}</p>

            {step === "profile" && (
              <ProfileStep displayName={profile.display_name ?? ""} workspaceName={profile.workspace_name ?? ""} />
            )}
            {step === "preferences" && (
              <PreferencesStep theme={profile.theme} accent={profile.accent} locale={profile.locale} />
            )}
            {step === "mail" && (
              <MailStep
                configured={isMailConfigured()}
                initialMailboxes={
                  isMailConfigured()
                    ? await loadMailboxes(await createSupabaseServerClient())
                    : { signIn: { google: false, microsoft: false }, accounts: [], folders: [] }
                }
              />
            )}
            {step === "finish" && (
              <>
                <ul className="mb-6 flex flex-col gap-3">
                  {ASSURANCES.map(({ key, icon: Icon }) => (
                    <li key={key} className="flex gap-3">
                      <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-accent-text" />
                      <div>
                        <p className="text-headline">{t(`finish.${key}.title`)}</p>
                        <p className="mt-0.5 text-body text-label-secondary">{t(`finish.${key}.body`)}</p>
                      </div>
                    </li>
                  ))}
                </ul>
                <h2 className="mb-2 text-headline">{t("finish.upcomingTitle")}</h2>
                <ul className="mb-6 divide-y divide-separator rounded-lg border border-separator bg-content">
                  {upcoming.map(({ key, icon: Icon, phase: number }) => (
                    <li key={key} className="flex items-center gap-3 px-3.5 py-2.5">
                      <Icon aria-hidden className="size-4 shrink-0 text-label-secondary" />
                      <span className="flex-1 text-body">{t(`finish.upcoming.${key}`)}</span>
                      <Badge>{t("finish.phase", { number, total: PHASES.length })}</Badge>
                    </li>
                  ))}
                </ul>
                <FinishStep />
              </>
            )}
          </section>
        </main>
      </div>
    </NextIntlClientProvider>
  );
}
