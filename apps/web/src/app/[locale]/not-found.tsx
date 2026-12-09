import { buttonClassName } from "@repo/ui/button";
import { ContentUnavailable } from "@repo/ui/content-unavailable";
import { FileQuestion } from "lucide-react";
// Plain next/link: URLs carry no locale prefix, so the marketing page needs no i18n client code.
import Link from "next/link";
import { getTranslations } from "next-intl/server";

export default async function NotFound() {
  const t = await getTranslations("NotFound");
  return (
    <main className="flex min-h-dvh items-center justify-center">
      <ContentUnavailable
        icon={<FileQuestion />}
        titleAs="h1"
        title={t("title")}
        description={t("description")}
        actions={
          <Link href="/" className={buttonClassName({ variant: "secondary" })}>
            {t("home")}
          </Link>
        }
      />
    </main>
  );
}
