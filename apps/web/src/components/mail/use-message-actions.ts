"use client";

import { useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { MailApiError, mailApi } from "@/lib/mail/client";
import type { MessageDetail, MessageListItem, MessageListResponse } from "@/lib/mail/types";
import { useMail } from "./mail-provider";

type ListCache = InfiniteData<MessageListResponse, string | null>;

const UNDO_KEYS = { archive: "archived", trash: "trashed", moved: "moved" } as const;

/**
 * Flag, read-status and move actions with immediate feedback: the lists change
 * at once, the mail server is updated in the background, and a failure puts
 * everything back and says why. Moves can be undone.
 */
export function useMessageActions() {
  const queryClient = useQueryClient();
  const { notify } = useMail();
  const t = useTranslations("Mail");

  const updateLists = (update: (items: MessageListItem[]) => MessageListItem[]) => {
    queryClient.setQueriesData<ListCache>({ queryKey: ["mail", "messages"] }, (data) =>
      data ? { ...data, pages: data.pages.map((page) => ({ ...page, items: update(page.items) })) } : data,
    );
  };

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["mail"] });

  const failed = (error: unknown) => {
    void refresh();
    const code = error instanceof MailApiError ? error.code : "failed";
    notify({ message: t(`errors.${code}` as "errors.failed"), tone: "error" });
  };

  const setFlags = async (items: MessageListItem[], changes: { seen?: boolean; flagged?: boolean }) => {
    if (!items.length) return;
    const ids = new Set(items.map((item) => item.id));
    const apply = <T extends MessageListItem>(item: T): T =>
      ids.has(item.id)
        ? {
            ...item,
            ...(changes.seen === undefined ? {} : { seen: changes.seen }),
            ...(changes.flagged === undefined ? {} : { flagged: changes.flagged }),
          }
        : item;
    updateLists((list) => list.map(apply));
    for (const id of ids)
      queryClient.setQueryData<MessageDetail>(["mail", "message", id], (detail) => (detail ? apply(detail) : detail));
    try {
      await mailApi.setFlags([...ids], changes);
      void queryClient.invalidateQueries({ queryKey: ["mail", "mailboxes"] });
    } catch (error) {
      failed(error);
    }
  };

  const move = async (items: MessageListItem[], target: string, kind: "archive" | "trash" | "moved") => {
    if (!items.length) return;
    const ids = new Set(items.map((item) => item.id));
    updateLists((list) => list.filter((item) => !ids.has(item.id)));
    try {
      const { moved } = await mailApi.move([...ids], target);
      void refresh();
      const canUndo = moved.length > 0 && moved.every((m) => m.id);
      notify({
        message: t(`undo.${UNDO_KEYS[kind]}`, { count: moved.length || items.length }),
        action: canUndo
          ? {
              label: t("undo.undo"),
              run: () => {
                void (async () => {
                  try {
                    const byFolder = new Map<string, string[]>();
                    for (const m of moved) byFolder.set(m.from, [...(byFolder.get(m.from) ?? []), m.id!]);
                    for (const [folderId, folderIds] of byFolder) await mailApi.move(folderIds, folderId);
                    await refresh();
                    notify({ message: t("undo.undone") });
                  } catch (error) {
                    failed(error);
                  }
                })();
              },
            }
          : undefined,
      });
    } catch (error) {
      failed(error);
    }
  };

  return { setFlags, move };
}
