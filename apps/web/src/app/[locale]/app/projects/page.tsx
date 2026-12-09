import type { Metadata } from "next";
import { FolderKanban } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { resolveLocale } from "@/i18n/locale";
import { ModulePage } from "@/components/shell/module-page";
import { ModuleUnavailable } from "@/components/shell/module-unavailable";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await resolveLocale(params);
  const t = await getTranslations({ locale, namespace: "Nav" });
  return { title: t("projects") };
}

export default async function ProjectsPage({ params }: Props) {
  await resolveLocale(params);
  const t = await getTranslations("Nav");
  return (
    <ModulePage title={t("projects")}>
      <ModuleUnavailable module="projects" icon={FolderKanban} />
    </ModulePage>
  );
}
