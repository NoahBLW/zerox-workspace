import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AppearanceSettings } from "@/components/settings/appearance-settings";
import { LanguageSettings } from "@/components/settings/language-settings";
import { resolveLocale } from "@/i18n/locale";
import { ModulePage } from "@/components/shell/module-page";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await resolveLocale(params);
  const t = await getTranslations({ locale, namespace: "Settings" });
  return { title: t("title") };
}

export default async function SettingsPage({ params }: Props) {
  await resolveLocale(params);
  const t = await getTranslations("Settings");
  return (
    <ModulePage title={t("title")}>
      <div className="min-h-full bg-window">
        <div className="mx-auto flex max-w-2xl flex-col gap-8 px-4 py-8 sm:px-6">
          <AppearanceSettings />
          <LanguageSettings />
          <p className="px-1 text-callout text-label-secondary">{t("storageNote")}</p>
        </div>
      </div>
    </ModulePage>
  );
}
