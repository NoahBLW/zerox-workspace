"use client";

import { createShortcutMatcher, detectPlatform } from "@repo/core/shortcuts";
import { useVirtualizer } from "@tanstack/react-virtual";
import { CornerUpLeft, Flag, Paperclip } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@repo/ui/cn";
import type { MessageListItem } from "@/lib/mail/types";
import { displayName, formatListDate } from "./format";

const ROW_HEIGHT = 92;

/**
 * The message list: virtualized, so long mailboxes stay fast, and a single
 * listbox for assistive technology. Arrow keys, Home and End move the
 * highlight (on wide windows that also shows the message, as in Mail), Enter
 * or a click opens it, Delete moves it to Trash.
 */
export function MessageList({
  items,
  selectedId,
  showRecipients,
  label,
  onHighlight,
  onOpen,
  onDelete,
  onEndReached,
  footer,
}: {
  items: MessageListItem[];
  selectedId: string | null;
  /** Sent and Drafts show who a message went to instead of who sent it. */
  showRecipients: (item: MessageListItem) => boolean;
  label: string;
  /** Keyboard highlight moved to this message. */
  onHighlight: (item: MessageListItem) => void;
  /** Clicked or Enter pressed. */
  onOpen: (item: MessageListItem) => void;
  onDelete: (item: MessageListItem) => void;
  onEndReached: () => void;
  footer?: ReactNode;
}) {
  const t = useTranslations("Mail.list");
  const locale = useLocale();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [matcher] = useState(() =>
    typeof navigator === "undefined" ? null : createShortcutMatcher(detectPlatform(navigator)),
  );

  // TanStack Virtual returns fresh functions on every render; the React Compiler leaves this component as is.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: items.length + (footer ? 1 : 0),
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
  });
  const virtualItems = virtualizer.getVirtualItems();
  // The keyboard highlight follows the selection when it changes from outside (a click, Back, a deep link).
  const [activeId, setActiveId] = useState(selectedId);
  const [lastSelected, setLastSelected] = useState(selectedId);
  if (selectedId !== lastSelected) {
    setLastSelected(selectedId);
    setActiveId(selectedId);
  }
  const selectedIndex = items.findIndex((item) => item.id === activeId);

  const last = virtualItems.at(-1);
  useEffect(() => {
    if (last && last.index >= items.length - 10) onEndReached();
  }, [last, items.length, onEndReached]);

  const moveTo = (index: number) => {
    const item = items[Math.max(0, Math.min(items.length - 1, index))];
    if (!item) return;
    setActiveId(item.id);
    onHighlight(item);
    virtualizer.scrollToIndex(items.indexOf(item), { align: "auto" });
  };

  return (
    <div
      ref={scrollRef}
      role="listbox"
      aria-label={label}
      tabIndex={0}
      aria-activedescendant={selectedIndex >= 0 ? `message-${items[selectedIndex]!.id}` : undefined}
      className="min-h-0 flex-1 overflow-y-auto outline-none focus-visible:outline-3 focus-visible:-outline-offset-3"
      onKeyDown={(event) => {
        const current = selectedIndex;
        if (event.key === "ArrowDown") moveTo(current + 1);
        else if (event.key === "ArrowUp") moveTo(current < 0 ? 0 : current - 1);
        else if (event.key === "Home") moveTo(0);
        else if (event.key === "End") moveTo(items.length - 1);
        else if (event.key === "Enter" && items[current]) onOpen(items[current]);
        else if (items[current] && matcher?.handle(event.nativeEvent, { typing: false }) === "deleteMessage")
          onDelete(items[current]);
        else return;
        event.preventDefault();
      }}
    >
      <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
        {virtualItems.map((row) => {
          const item = items[row.index];
          if (!item) {
            return (
              <div
                key="footer"
                role="presentation"
                className="absolute inset-x-0"
                style={{ top: row.start, height: row.size }}
              >
                {footer}
              </div>
            );
          }
          const selected = item.id === activeId;
          const recipients = showRecipients(item);
          const who = recipients
            ? t("to", { names: item.to.map((a) => displayName(a)).join(", ") || "—" })
            : displayName({ name: item.fromName, address: item.fromAddress }) || t("unknownSender");
          return (
            // Listbox with aria-activedescendant (WAI-ARIA APG): focus stays on the list, which handles the keys.
            // eslint-disable-next-line jsx-a11y-x/click-events-have-key-events, jsx-a11y-x/interactive-supports-focus
            <div
              key={item.id}
              id={`message-${item.id}`}
              role="option"
              aria-selected={selected}
              aria-posinset={row.index + 1}
              aria-setsize={items.length}
              onClick={() => {
                setActiveId(item.id);
                onOpen(item);
              }}
              className={cn(
                "absolute inset-x-0 flex cursor-default gap-2 px-2 select-none",
                "before:absolute before:inset-x-3 before:bottom-0 before:h-px before:bg-separator",
              )}
              style={{ top: row.start, height: row.size }}
            >
              <div
                className={cn(
                  "flex min-w-0 flex-1 gap-2 rounded-md py-2.5 pr-3 pl-1.5",
                  selected ? "bg-selected" : "hover:bg-hover",
                )}
              >
                <div className="flex w-3 shrink-0 justify-center pt-1.5">
                  {!item.seen && <span aria-hidden className="size-2 rounded-full bg-accent-text" />}
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <div className="flex items-baseline gap-2">
                    <span className={cn("min-w-0 flex-1 truncate text-body text-label", !item.seen && "font-semibold")}>
                      {!item.seen && <span className="sr-only">{t("unread")}, </span>}
                      {item.draft && <span className="text-danger-text">{t("draft")} </span>}
                      {who}
                    </span>
                    <span className="shrink-0 text-callout text-label-secondary tabular-nums">
                      {formatListDate(item.receivedAt, locale, t("yesterday"))}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="min-w-0 flex-1 truncate text-body text-label">
                      {item.subject?.trim() || t("noSubject")}
                    </span>
                    {item.answered && (
                      <CornerUpLeft aria-label={t("replied")} className="size-3.5 shrink-0 text-label-secondary" />
                    )}
                    {item.hasAttachments && (
                      <Paperclip aria-label={t("attachment")} className="size-3.5 shrink-0 text-label-secondary" />
                    )}
                    {item.flagged && (
                      <Flag aria-label={t("flagged")} className="size-3.5 shrink-0 fill-current text-flag" />
                    )}
                  </div>
                  <p className="line-clamp-2 text-callout text-label-secondary">{item.snippet}</p>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
