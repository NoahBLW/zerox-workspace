import { buttonClassName } from "@repo/ui/button";
import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { AuthPanel } from "@/components/auth/auth-panel";
import { resolveLocale } from "@/i18n/locale";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await resolveLocale(params);
  const t = await getTranslations({ locale, namespace: "Auth" });
  return { title: t("deleted.title"), robots: { index: false } };
}

/** Confirms that deletion has finished (HIG › Managing accounts: tell people when deletion completes). */
export default async function AccountDeletedPage({ params }: Props) {
  await resolveLocale(params);
  const t = await getTranslations("Auth");
  return (
    <AuthPanel title={t("deleted.title")} description={t("deleted.description")}>
      <Link href="/" className={buttonClassName({ variant: "secondary", size: "lg", className: "w-full" })}>
        {t("deleted.home")}
      </Link>
    </AuthPanel>
  );
}
