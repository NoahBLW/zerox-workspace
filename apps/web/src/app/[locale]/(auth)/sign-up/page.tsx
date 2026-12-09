import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { AuthPanel } from "@/components/auth/auth-panel";
import { SignUpForm } from "@/components/auth/sign-up-form";
import { resolveLocale } from "@/i18n/locale";
import { signupMode } from "@/lib/signup-policy";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await resolveLocale(params);
  const t = await getTranslations({ locale, namespace: "Auth" });
  return { title: t("signUp.title"), robots: { index: false } };
}

export default async function SignUpPage({ params }: Props) {
  await resolveLocale(params);
  const t = await getTranslations("Auth");
  const inviteOnly = signupMode() === "allowlist";

  return (
    <AuthPanel
      title={t("signUp.title")}
      description={inviteOnly ? t("signUp.descriptionInviteOnly") : t("signUp.description")}
      footer={
        <>
          {t("signUp.haveAccount")}{" "}
          <Link href="/sign-in" className="text-accent-text underline underline-offset-2">
            {t("signUp.signIn")}
          </Link>
        </>
      }
    >
      <SignUpForm />
    </AuthPanel>
  );
}
