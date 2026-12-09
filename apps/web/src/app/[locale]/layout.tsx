import "../globals.css";
import { product } from "@repo/core/product";
import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { hasLocale } from "next-intl";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { PreferencesSync } from "@/components/preferences-sync";
import { resolveLocale } from "@/i18n/locale";
import { routing } from "@/i18n/routing";
import { PREFERENCES_SCRIPT } from "@/lib/preferences-script";
import { siteUrl } from "@/lib/site-url";

// Only used where the OS has no good UI font (e.g. Linux). Not preloaded, so
// Apple and Windows devices, which use their system font, never download it.
const inter = Inter({ subsets: ["latin", "latin-ext"], variable: "--font-inter", display: "swap", preload: false });

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({
    locale: hasLocale(routing.locales, locale) ? locale : "en",
    namespace: "Metadata",
  });
  return {
    metadataBase: siteUrl(),
    title: { default: product.name, template: `%s · ${product.name}` },
    description: t("description"),
    applicationName: product.name,
    openGraph: { type: "website", siteName: product.name, title: product.name, description: t("description") },
  };
}

export const viewport: Viewport = {
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#1c1c1e" },
  ],
};

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const locale = await resolveLocale(params);

  return (
    // The preferences script sets class/data attributes on <html> before hydration.
    <html lang={locale} className={inter.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: PREFERENCES_SCRIPT }} />
      </head>
      <body>
        <PreferencesSync />
        {/* No translation provider here: the static marketing pages render on the server only and
            ship no i18n runtime. The app layout adds the provider for its client components. */}
        {children}
      </body>
    </html>
  );
}
