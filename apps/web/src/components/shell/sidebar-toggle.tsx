"use client";

import { IconButton } from "@repo/ui/icon-button";
import { PanelLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { useIsCompact, useSidebarState } from "@/lib/client-preferences";
import { useShortcutKeys } from "@/lib/use-shortcut-keys";
import { useShell } from "./shell-context";

/** Leading toolbar item that shows or hides the sidebar (HIG › Toolbars › Item groupings). */
export function SidebarToggle() {
  const t = useTranslations("Shell");
  const { toggleSidebar } = useShell();
  const { collapsed } = useSidebarState();
  const compact = useIsCompact();
  const keys = useShortcutKeys();
  const hidden = compact || collapsed;

  return (
    <IconButton
      label={hidden ? t("showSidebar") : t("hideSidebar")}
      icon={<PanelLeft aria-hidden />}
      shortcut={keys("toggleSidebar")}
      aria-controls="sidebar"
      aria-expanded={!hidden}
      onClick={toggleSidebar}
    />
  );
}
