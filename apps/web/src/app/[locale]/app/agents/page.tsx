import type { Metadata } from "next";
import { SquareTerminal } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { resolveLocale } from "@/i18n/locale";
import { ModulePage } from "@/components/shell/module-page";
import { ModuleUnavailable } from "@/components/shell/module-unavailable";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await resolveLocale(params);
  const t = await getTranslations({ locale, namespace: "Nav" });
  return { title: t("agents") };
}

export default async function AgentsPage({ params }: Props) {
  await resolveLocale(params);
  const t = await getTranslations("Nav");
  return (
    <ModulePage title={t("agents")}>
      <ModuleUnavailable module="agents" icon={SquareTerminal} />
    </ModulePage>
  );
}
