"use client";

import { Button } from "@repo/ui/button";
import { ContentUnavailable } from "@repo/ui/content-unavailable";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@repo/ui/dropdown-menu";
import { IconButton } from "@repo/ui/icon-button";
import { InlineMessage } from "@repo/ui/inline-message";
import { useQuery } from "@tanstack/react-query";
import {
  Archive,
  ChevronLeft,
  CornerUpLeft,
  Download,
  Ellipsis,
  Flag,
  Forward,
  ImageOff,
  Mail,
  MailOpen,
  Paperclip,
  Pencil,
  ReplyAll,
  Trash2,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { MailApiError, mailApi, mailKeys } from "@/lib/mail/client";
import type { MailAddress, MailFolderView, MessageDetail, MessageListItem } from "@/lib/mail/types";
import { BodyFrame } from "./body-frame";
import type { ComposeInit } from "./composer";
import { displayName, formatAddress, formatBytes, formatFullDate, formatListDate } from "./format";
import { folderIcon } from "./mailbox-nav";

export interface ReaderActions {
  setFlags: (items: MessageListItem[], changes: { seen?: boolean; flagged?: boolean }) => void;
  archive: (item: MessageListItem) => void;
  trash: (item: MessageListItem) => void;
  moveTo: (item: MessageListItem, folderId: string) => void;
  compose: (init: ComposeInit) => void;
  select: (id: string) => void;
}

/** Plain text with links and quoted lines, rendered by React (so it is always escaped). */
function PlainText({ text }: { text: string }) {
  return (
    <div className="text-reading break-words whitespace-pre-wrap text-label">
      {text.split("\n").map((line, index) => {
        const quoted = line.startsWith(">");
        const parts = line.split(/(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]])/g);
        return (
          <Fragment key={index}>
            <span className={quoted ? "text-label-secondary" : undefined}>
              {parts.map((part, i) =>
                i % 2 === 1 ? (
                  <a
                    key={i}
                    href={part}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="text-accent-text underline"
                  >
                    {part}
                  </a>
                ) : (
                  part
                ),
              )}
            </span>
            {"\n"}
          </Fragment>
        );
      })}
    </div>
  );
}

function AddressLine({ label, addresses, own }: { label: string; addresses: MailAddress[]; own: string }) {
  const t = useTranslations("Mail.reader");
  if (!addresses.length) return null;
  return (
    <div className="flex gap-1 text-callout text-label-secondary">
      <dt className="shrink-0">{label}:</dt>
      <dd className="min-w-0">
        {addresses.map((a, i) => (
          <Fragment key={`${a.address}-${i}`}>
            {i > 0 && ", "}
            <span title={a.address}>{a.address === own ? t("me") : displayName(a)}</span>
          </Fragment>
        ))}
      </dd>
    </div>
  );
}

const quoteText = (text: string) =>
  text
    .split("\n")
    .map((line) => (line.startsWith(">") ? `>${line}` : `> ${line}`))
    .join("\n");

export function MessageReader({
  messageId,
  ownAddresses,
  folders,
  actions,
  onBack,
  toolbarLeading,
}: {
  messageId: string | null;
  ownAddresses: Map<string, string>;
  folders: MailFolderView[];
  actions: ReaderActions;
  onBack?: () => void;
  toolbarLeading?: ReactNode;
}) {
  const t = useTranslations("Mail");
  const locale = useLocale();
  const [remoteImages, setRemoteImages] = useState(false);
  const query = useQuery({
    queryKey: mailKeys.message(messageId ?? ""),
    queryFn: () => mailApi.message(messageId!),
    enabled: Boolean(messageId),
    staleTime: 60_000,
  });
  const detail = query.data;
  const heading = useRef<HTMLHeadingElement>(null);

  // Opening a message marks it as read, as in Mail.
  const markedRef = useRef<string | null>(null);
  useEffect(() => {
    if (detail && !detail.seen && markedRef.current !== detail.id) {
      markedRef.current = detail.id;
      actions.setFlags([detail], { seen: true });
    }
  }, [detail, actions]);

  // Remote images are allowed per message, never carried over to the next one.
  const [imagesFor, setImagesFor] = useState(messageId);
  if (imagesFor !== messageId) {
    setImagesFor(messageId);
    setRemoteImages(false);
  }

  const own = detail ? (ownAddresses.get(detail.accountId) ?? "") : "";
  const folder = detail ? folders.find((f) => f.id === detail.folderId) : undefined;
  const isDraft = Boolean(detail?.draft && folder?.role === "drafts");

  const replyInit = (all: boolean): ComposeInit | null => {
    if (!detail) return null;
    const sender =
      detail.replyTo[0] ?? (detail.fromAddress ? { name: detail.fromName, address: detail.fromAddress } : null);
    const to = sender ? [sender] : [];
    const cc: MailAddress[] = [];
    if (all) {
      const seen = new Set([own, ...to.map((a) => a.address)]);
      for (const [list, target] of [
        [detail.to, to],
        [detail.cc, cc],
      ] as const) {
        for (const a of list) {
          if (seen.has(a.address)) continue;
          target.push(a);
          seen.add(a.address);
        }
      }
    }
    const prefix = t("composer.replyPrefix");
    const subject = detail.subject ?? "";
    const header = t("composer.quoteHeader", {
      date: formatFullDate(detail.sentAt ?? detail.receivedAt, locale),
      sender: displayName({ name: detail.fromName, address: detail.fromAddress }),
    });
    return {
      mode: "reply",
      accountId: detail.accountId,
      to: to.map(formatAddress).join(", "),
      cc: cc.map(formatAddress).join(", "),
      subject: /^(re|aw):/i.test(subject) ? subject : `${prefix} ${subject}`.trim(),
      text: `\n\n${header}\n${quoteText(detail.text ?? detail.snippet ?? "")}`,
      replyToId: detail.id,
    };
  };

  const forwardInit = (): ComposeInit | null => {
    if (!detail) return null;
    const subject = detail.subject ?? "";
    const lines = [
      "",
      "",
      t("composer.forwardHeader"),
      "",
      t("composer.forwardFrom", { value: formatAddress({ name: detail.fromName, address: detail.fromAddress ?? "" }) }),
      t("composer.forwardSubject", { value: subject }),
      t("composer.forwardDate", { value: formatFullDate(detail.sentAt ?? detail.receivedAt, locale) }),
      t("composer.forwardTo", { value: detail.to.map(formatAddress).join(", ") }),
      "",
      detail.text ?? detail.snippet ?? "",
      ...(detail.attachments.length ? ["", `[${t("composer.forwardAttachmentsNote")}]`] : []),
    ];
    return {
      mode: "forward",
      accountId: detail.accountId,
      subject: /^(fwd|wg):/i.test(subject) ? subject : `${t("composer.forwardPrefix")} ${subject}`.trim(),
      text: lines.join("\n"),
    };
  };

  const moveTargets = detail
    ? folders.filter((f) => f.accountId === detail.accountId && f.id !== detail.folderId && f.role !== "drafts")
    : [];
  const disabled = !detail;

  const toolbar = (
    <div className="flex h-13 shrink-0 items-center gap-1 border-b border-separator bg-content px-3">
      {onBack ? (
        <Button variant="plain" size="sm" onClick={onBack} className="-ml-1 px-1.5 text-accent-text">
          <ChevronLeft aria-hidden className="size-5" />
          {t("toolbar.back")}
        </Button>
      ) : (
        toolbarLeading
      )}
      <div className="flex-1" />
      {isDraft ? (
        <Button
          variant="secondary"
          size="sm"
          onClick={() =>
            detail &&
            actions.compose({
              accountId: detail.accountId,
              to: detail.to.map(formatAddress).join(", "),
              cc: detail.cc.map(formatAddress).join(", "),
              subject: detail.subject ?? "",
              text: detail.text ?? "",
              draftId: detail.id,
            })
          }
        >
          <Pencil aria-hidden className="size-4" />
          {t("reader.editDraft")}
        </Button>
      ) : (
        <>
          <IconButton
            label={t("toolbar.reply")}
            icon={<CornerUpLeft aria-hidden />}
            disabled={disabled}
            onClick={() => actions.compose(replyInit(false)!)}
          />
          <IconButton
            label={t("toolbar.replyAll")}
            icon={<ReplyAll aria-hidden />}
            disabled={disabled}
            onClick={() => actions.compose(replyInit(true)!)}
          />
          <IconButton
            label={t("toolbar.forward")}
            icon={<Forward aria-hidden />}
            disabled={disabled}
            onClick={() => actions.compose(forwardInit()!)}
          />
        </>
      )}
      <span aria-hidden className="mx-1 h-5 w-px bg-separator" />
      <IconButton
        label={t("toolbar.archive")}
        icon={<Archive aria-hidden />}
        disabled={disabled || folder?.role === "archive"}
        onClick={() => detail && actions.archive(detail)}
      />
      <IconButton
        label={t("toolbar.trash")}
        icon={<Trash2 aria-hidden />}
        disabled={disabled || folder?.role === "trash"}
        onClick={() => detail && actions.trash(detail)}
      />
      <IconButton
        label={detail?.flagged ? t("toolbar.unflag") : t("toolbar.flag")}
        icon={<Flag aria-hidden className={detail?.flagged ? "fill-current text-flag" : undefined} />}
        pressed={detail?.flagged}
        disabled={disabled}
        onClick={() => detail && actions.setFlags([detail], { flagged: !detail.flagged })}
      />
      <DropdownMenu>
        <DropdownMenuTrigger asChild disabled={disabled}>
          <IconButton label={t("toolbar.more")} icon={<Ellipsis aria-hidden />} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuItem
            icon={detail?.seen ? <Mail aria-hidden /> : <MailOpen aria-hidden />}
            onSelect={() => {
              if (!detail) return;
              markedRef.current = detail.id;
              actions.setFlags([detail], { seen: !detail.seen });
            }}
          >
            {detail?.seen ? t("toolbar.markUnread") : t("toolbar.markRead")}
          </DropdownMenuItem>
          {moveTargets.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>{t("toolbar.moveTo")}</DropdownMenuLabel>
              {moveTargets.map((target) => {
                const Icon = folderIcon(target);
                return (
                  <DropdownMenuItem
                    key={target.id}
                    icon={<Icon aria-hidden />}
                    onSelect={() => detail && actions.moveTo(detail, target.id)}
                  >
                    {target.role ? t(`mailboxes.roles.${target.role}`) : target.name}
                  </DropdownMenuItem>
                );
              })}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );

  if (!messageId) {
    return (
      <>
        {toolbar}
        <div className="flex flex-1 items-center justify-center">
          <ContentUnavailable
            icon={<Mail />}
            title={t("empty.noSelection")}
            description={t("empty.noSelectionDescription")}
          />
        </div>
      </>
    );
  }

  if (query.isError) {
    const code = query.error instanceof MailApiError ? query.error.code : "failed";
    return (
      <>
        {toolbar}
        <div className="mx-auto w-full max-w-3xl px-6 py-8">
          <InlineMessage tone="error" title={t("reader.unavailable")}>
            {t(`errors.${code}` as "errors.failed")}
          </InlineMessage>
          <Button variant="secondary" className="mt-4" onClick={() => void query.refetch()}>
            {t("reader.retry")}
          </Button>
        </div>
      </>
    );
  }

  return (
    <>
      {toolbar}
      <article aria-busy={query.isPending} aria-labelledby="reader-subject" className="min-h-0 flex-1 overflow-y-auto">
        {!detail ? (
          <p role="status" className="px-6 py-8 text-body text-label-secondary">
            {t("reader.loading")}
          </p>
        ) : (
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-6 sm:px-6">
            <header className="flex flex-col gap-2">
              <h2
                id="reader-subject"
                ref={heading}
                tabIndex={-1}
                className="text-title-1 text-balance text-label outline-none"
              >
                {detail.subject?.trim() || t("list.noSubject")}
              </h2>
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <p className="text-headline text-label">
                  {displayName({ name: detail.fromName, address: detail.fromAddress }) || t("list.unknownSender")}
                  {detail.fromName && detail.fromAddress && (
                    <span className="ml-1.5 font-normal text-label-secondary">{detail.fromAddress}</span>
                  )}
                </p>
                <time dateTime={detail.sentAt ?? detail.receivedAt} className="text-callout text-label-secondary">
                  {formatFullDate(detail.sentAt ?? detail.receivedAt, locale)}
                </time>
              </div>
              <dl className="flex flex-col gap-0.5">
                <AddressLine label={t("reader.to")} addresses={detail.to} own={own} />
                <AddressLine label={t("reader.cc")} addresses={detail.cc} own={own} />
                {detail.replyTo.length > 0 && detail.replyTo[0]!.address !== detail.fromAddress && (
                  <AddressLine label={t("reader.replyTo")} addresses={detail.replyTo} own={own} />
                )}
              </dl>
            </header>

            {detail.blockedImages > 0 && !remoteImages && (
              <div className="flex flex-wrap items-center gap-3 rounded-md bg-window px-3 py-2">
                <ImageOff aria-hidden className="size-4 shrink-0 text-label-secondary" />
                <p className="min-w-0 flex-1 text-callout text-label-secondary">
                  {t("reader.remoteImagesBlocked", { count: detail.blockedImages })} {t("reader.remoteImagesNote")}
                </p>
                <Button variant="secondary" size="sm" onClick={() => setRemoteImages(true)}>
                  {t("reader.loadRemote")}
                </Button>
              </div>
            )}

            {detail.hasHtml ? (
              <BodyFrame
                messageId={detail.id}
                remoteImages={remoteImages}
                title={t("reader.bodyTitle", {
                  sender: displayName({ name: detail.fromName, address: detail.fromAddress }),
                })}
              />
            ) : (
              <PlainText text={detail.text ?? ""} />
            )}

            {detail.attachments.length > 0 && (
              <section aria-labelledby="reader-attachments">
                <h3 id="reader-attachments" className="mb-2 flex items-center gap-1.5 text-headline text-label">
                  <Paperclip aria-hidden className="size-4 text-label-secondary" />
                  {t("reader.attachments", { count: detail.attachments.length })}
                </h3>
                <ul className="flex flex-wrap gap-2">
                  {detail.attachments.map((attachment) => (
                    <li key={attachment.part}>
                      <a
                        href={`/api/mail/messages/${detail.id}/attachments/${attachment.part}`}
                        download={attachment.filename}
                        aria-label={t("reader.download", { name: attachment.filename })}
                        className="flex max-w-72 items-center gap-2 rounded-md px-3 py-2 shadow-control hover:bg-hover"
                      >
                        <Download aria-hidden className="size-4 shrink-0 text-accent-text" />
                        <span className="min-w-0 flex-1 truncate text-body text-label">{attachment.filename}</span>
                        {attachment.size ? (
                          <span className="shrink-0 text-callout text-label-secondary">
                            {formatBytes(attachment.size)}
                          </span>
                        ) : null}
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {detail.thread.length > 1 && <Conversation detail={detail} onSelect={actions.select} />}
          </div>
        )}
      </article>
    </>
  );
}

function Conversation({ detail, onSelect }: { detail: MessageDetail; onSelect: (id: string) => void }) {
  const t = useTranslations("Mail");
  const locale = useLocale();
  return (
    <section aria-labelledby="reader-conversation" className="border-t border-separator pt-4">
      <h3 id="reader-conversation" className="mb-2 text-headline text-label">
        {t("reader.conversation")}{" "}
        <span className="font-normal text-label-secondary">
          {t("reader.conversationCount", { count: detail.thread.length })}
        </span>
      </h3>
      <ol className="flex flex-col">
        {detail.thread.map((item) => {
          const current = item.id === detail.id;
          return (
            <li key={item.id}>
              <button
                type="button"
                aria-current={current ? "true" : undefined}
                disabled={current}
                onClick={() => onSelect(item.id)}
                className="flex w-full cursor-default items-baseline gap-3 rounded-sm px-2 py-1.5 text-left hover:bg-hover disabled:bg-selected"
              >
                <span className="w-40 shrink-0 truncate text-body text-label">
                  {displayName({ name: item.fromName, address: item.fromAddress })}
                </span>
                <span className="min-w-0 flex-1 truncate text-callout text-label-secondary">{item.snippet}</span>
                <span className="shrink-0 text-callout text-label-secondary">
                  {formatListDate(item.receivedAt, locale, t("list.yesterday"))}
                </span>
                {current && <span className="sr-only">{t("reader.current")}</span>}
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
