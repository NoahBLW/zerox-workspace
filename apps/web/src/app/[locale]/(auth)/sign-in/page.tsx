import { InlineMessage } from "@repo/ui/inline-message";
import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { AuthPanel } from "@/components/auth/auth-panel";
import { SignInForm } from "@/components/auth/sign-in-form";
import { resolveLocale } from "@/i18n/locale";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const NOTICES = {
  confirmed: "success",
  signedOut: "info",
  linkExpired: "error",
  linkInvalid: "error",
  resetOtherBrowser: "info",
  sessionEnded: "info",
} as const;
type Notice = keyof typeof NOTICES;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await resolveLocale(params);
  const t = await getTranslations({ locale, namespace: "Auth" });
  return { title: t("signIn.title"), robots: { index: false } };
}

export default async function SignInPage({ params, searchParams }: Props) {
  await resolveLocale(params);
  const t = await getTranslations("Auth");
  const { next, notice } = await searchParams;
  const known = typeof notice === "string" && notice in NOTICES ? (notice as Notice) : null;

  return (
    <AuthPanel
      title={t("signIn.title")}
      description={t("signIn.description")}
      footer={
        <>
          {t("signIn.noAccount")}{" "}
          <Link href="/sign-up" className="text-accent-text underline underline-offset-2">
            {t("signIn.createAccount")}
          </Link>
        </>
      }
    >
      {known && (
        <InlineMessage tone={NOTICES[known]} title={t(`notices.${known}.title`)}>
          {t(`notices.${known}.body`)}
        </InlineMessage>
      )}
      <SignInForm next={typeof next === "string" ? next : undefined} />
    </AuthPanel>
  );
}
