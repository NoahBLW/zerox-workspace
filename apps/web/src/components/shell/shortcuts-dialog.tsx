"use client";

import { SHORTCUTS, SHORTCUT_IDS, type ShortcutGroup } from "@repo/core/shortcuts";
import { Dialog, DialogContent, DialogHeader } from "@repo/ui/dialog";
import { Shortcut } from "@repo/ui/kbd";
import { useTranslations } from "next-intl";
import { useShortcutKeys } from "@/lib/use-shortcut-keys";

const GROUPS: ShortcutGroup[] = ["general", "navigation", "view", "mail"];

/** A reference of every shortcut, generated from the same table the key handler uses. */
export function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useTranslations();
  const keys = useShortcutKeys();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t("Common.close")}>
        <DialogHeader title={t("Shortcuts.title")} description={t("Shortcuts.description")} />
        <div className="overflow-y-auto px-5 py-3">
          {GROUPS.map((group) => (
            <section key={group} className="py-2">
              <h3 className="pb-1 text-caption font-semibold text-label-secondary">{t(`Shortcuts.groups.${group}`)}</h3>
              <dl className="divide-y divide-separator">
                {SHORTCUT_IDS.filter((id) => SHORTCUTS[id].group === group).map((id) => (
                  <div key={id} className="flex h-9 items-center justify-between gap-4">
                    <dt className="text-body text-label">{t(`Shortcuts.items.${id}`)}</dt>
                    <dd>
                      <Shortcut keys={keys(id)} then={t("Common.keyNames.then")} />
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
