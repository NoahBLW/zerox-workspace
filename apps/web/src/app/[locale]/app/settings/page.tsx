import { InlineMessage } from "@repo/ui/inline-message";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AccountSettings } from "@/components/settings/account-settings";
import { AppearanceSettings } from "@/components/settings/appearance-settings";
import { LanguageSettings } from "@/components/settings/language-settings";
import { MailSettings } from "@/components/settings/mail-settings";
import { PrivacySettings } from "@/components/settings/privacy-settings";
import { ModulePage } from "@/components/shell/module-page";
import { resolveLocale } from "@/i18n/locale";
import { getProfile, requireUser } from "@/lib/server/auth";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await resolveLocale(params);
  const t = await getTranslations({ locale, namespace: "Settings" });
  return { title: t("title") };
}

export default async function SettingsPage({ params, searchParams }: Props) {
  await resolveLocale(params);
  const user = await requireUser();
  const profile = await getProfile();
  const t = await getTranslations("Settings");
  const { notice } = await searchParams;

  return (
    <ModulePage title={t("title")}>
      <div className="min-h-full bg-window">
        <div className="mx-auto flex max-w-2xl flex-col gap-8 px-4 py-8 sm:px-6">
          {notice === "passwordUpdated" && <InlineMessage tone="success">{t("notices.passwordUpdated")}</InlineMessage>}
          <AccountSettings
            email={user.email ?? ""}
            displayName={profile.display_name ?? ""}
            workspaceName={profile.workspace_name ?? ""}
          />
          <MailSettings />
          <AppearanceSettings />
          <LanguageSettings />
          <PrivacySettings />
        </div>
      </div>
    </ModulePage>
  );
}
