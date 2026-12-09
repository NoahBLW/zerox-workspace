import { buttonClassName } from "@repo/ui/button";
import { InlineMessage } from "@repo/ui/inline-message";
import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { AuthPanel } from "@/components/auth/auth-panel";
import { ResetPasswordForm } from "@/components/auth/password-forms";
import { resolveLocale } from "@/i18n/locale";
import { getSessionUser } from "@/lib/server/auth";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await resolveLocale(params);
  const t = await getTranslations({ locale, namespace: "Auth" });
  return { title: t("reset.title"), robots: { index: false } };
}

/** Reached through the link in the reset e-mail, which signs the person in for this purpose. */
export default async function ResetPasswordPage({ params }: Props) {
  await resolveLocale(params);
  const t = await getTranslations("Auth");
  const user = await getSessionUser();

  return (
    <AuthPanel
      title={t("reset.title")}
      description={user ? t("reset.description", { email: user.email ?? "" }) : undefined}
    >
      {user ? (
        <ResetPasswordForm />
      ) : (
        <>
          <InlineMessage tone="error" title={t("notices.linkExpired.title")}>
            {t("notices.linkExpired.body")}
          </InlineMessage>
          <Link
            href="/forgot-password"
            className={buttonClassName({ variant: "secondary", size: "lg", className: "w-full" })}
          >
            {t("forgot.submit")}
          </Link>
        </>
      )}
    </AuthPanel>
  );
}
