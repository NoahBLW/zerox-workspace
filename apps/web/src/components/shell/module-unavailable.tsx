import { MODULES, phase } from "@repo/core/roadmap";
import { Badge } from "@repo/ui/badge";
import { buttonClassName } from "@repo/ui/button";
import { ContentUnavailable } from "@repo/ui/content-unavailable";
import type { LucideIcon } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";

type UnavailableModule = "inbox" | "chat" | "projects" | "agents";

/**
 * Honest state for a module that is not built yet: what it will do, in which
 * phase, and explicitly that nothing is connected now. Never a fake preview.
 */
export async function ModuleUnavailable({ module, icon: Icon }: { module: UnavailableModule; icon: LucideIcon }) {
  const t = await getTranslations();
  const { number } = phase(MODULES[module].phase);

  return (
    <div className="flex min-h-full items-center justify-center py-16">
      <ContentUnavailable
        icon={<Icon />}
        meta={
          <Badge>
            {t("Common.planned")} · {t("Common.phase", { number })}
          </Badge>
        }
        title={t(`Unavailable.${module}.title`)}
        description={t(`Unavailable.${module}.description`)}
        actions={
          <>
            <Link href="/#roadmap" className={buttonClassName({ variant: "secondary" })}>
              {t("Unavailable.roadmap")}
            </Link>
            <Link href="/app/settings" className={buttonClassName({ variant: "plain" })}>
              {t("Unavailable.openSettings")}
            </Link>
          </>
        }
      />
    </div>
  );
}
