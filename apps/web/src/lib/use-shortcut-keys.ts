"use client";

import { SHORTCUTS, describeBinding, formatBinding, type ShortcutId } from "@repo/core/shortcuts";
import type { ShortcutKeys } from "@repo/ui/kbd";
import { useTranslations } from "next-intl";

/** Returns a function that turns a shortcut id into localized key caps and spoken labels for both platforms. */
export function useShortcutKeys(): (id: ShortcutId) => ShortcutKeys {
  const t = useTranslations("Common.keyNames");
  const names = {
    command: t("command"),
    control: t("control"),
    option: t("option"),
    shift: t("shift"),
    then: t("then"),
  };
  return (id) => {
    const { mac, other } = SHORTCUTS[id];
    return {
      mac: formatBinding(mac, "mac"),
      other: formatBinding(other, "other"),
      label: { mac: describeBinding(mac, "mac", names), other: describeBinding(other, "other", names) },
    };
  };
}
