import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { AppShell } from "@/components/shell/app-shell";
import { resolveLocale } from "@/i18n/locale";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const locale = await resolveLocale(params);
  const t = await getTranslations({ locale, namespace: "Metadata" });
  // The app is not a marketing page: keep it out of search results.
  return { title: t("appTitle"), robots: { index: false, follow: false } };
}

export default async function AppLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  await resolveLocale(params);
  // Client components in the app need translations; the marketing page ships none.
  return (
    <NextIntlClientProvider>
      <AppShell>{children}</AppShell>
    </NextIntlClientProvider>
  );
}
