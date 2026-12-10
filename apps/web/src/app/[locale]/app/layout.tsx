import { product } from "@repo/core/product";
import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { MailProvider } from "@/components/mail/mail-provider";
import { PreferencesBridge } from "@/components/preferences-bridge";
import { AppShell } from "@/components/shell/app-shell";
import { resolveLocale } from "@/i18n/locale";
import { requireOnboardedProfile, requireUser } from "@/lib/server/auth";
import { loadMailboxes } from "@/lib/server/mail/accounts";
import { isMailConfigured } from "@/lib/server/mail/config";
import { createSupabaseServerClient } from "@/lib/server/supabase";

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
  // Second gate after the proxy: every app page verifies the session on the server.
  const user = await requireUser();
  const profile = await requireOnboardedProfile();

  const account = {
    email: user.email ?? "",
    displayName: profile.display_name,
    workspaceName: profile.workspace_name ?? profile.display_name ?? product.name,
  };

  // Mailboxes come from the database only (no mail server round trip), so every page renders fast.
  const mailConfigured = isMailConfigured();
  const mailboxes = mailConfigured
    ? await loadMailboxes(await createSupabaseServerClient())
    : { signIn: { google: false, microsoft: false }, accounts: [], folders: [] };

  // Client components in the app need translations; the marketing page ships none.
  return (
    <NextIntlClientProvider>
      <PreferencesBridge
        theme={profile.theme}
        accent={profile.accent}
        locale={profile.locale}
        updatedAt={profile.updated_at}
      />
      <MailProvider configured={mailConfigured} initialMailboxes={mailboxes}>
        <AppShell account={account}>{children}</AppShell>
      </MailProvider>
    </NextIntlClientProvider>
  );
}
