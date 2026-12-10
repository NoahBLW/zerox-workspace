import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { MailView } from "@/components/mail/mail-view";
import { resolveLocale } from "@/i18n/locale";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await resolveLocale(params);
  const t = await getTranslations({ locale, namespace: "Nav" });
  return { title: t("inbox") };
}

/** Mail: the list and reader are client components; data comes from the mail API routes. */
export default async function InboxPage({ params }: Props) {
  await resolveLocale(params);
  return (
    <Suspense>
      <MailView />
    </Suspense>
  );
}
