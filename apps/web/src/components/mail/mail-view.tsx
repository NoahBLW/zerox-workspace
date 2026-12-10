"use client";

import { Button } from "@repo/ui/button";
import { ContentUnavailable } from "@repo/ui/content-unavailable";
import { IconButton } from "@repo/ui/icon-button";
import { InlineMessage } from "@repo/ui/inline-message";
import { SegmentedControl } from "@repo/ui/segmented-control";
import { Toolbar } from "@repo/ui/toolbar";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { Inbox, MailPlus, RefreshCw, Search, SearchX, ServerOff, X } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { SidebarToggle } from "@/components/shell/sidebar-toggle";
import { Link } from "@/i18n/navigation";
import { mailApi, mailKeys } from "@/lib/mail/client";
import type { MailboxKey, MessageListItem } from "@/lib/mail/types";
import { ConnectAccountButton } from "./connect-account";
import { useMail } from "./mail-provider";
import { useMailboxKey } from "./mailbox-nav";
import { MessageList } from "./message-list";
import { MessageReader, type ReaderActions } from "./message-reader";
import { useMessageActions } from "./use-message-actions";

function useWide(): boolean {
  return useSyncExternalStore(
    (listener) => {
      const media = window.matchMedia("(min-width: 64rem)");
      media.addEventListener("change", listener);
      return () => media.removeEventListener("change", listener);
    },
    () => window.matchMedia("(min-width: 64rem)").matches,
    () => true,
  );
}

/** Updates the query string without a server round trip; Next.js keeps useSearchParams in sync. */
function setParams(changes: Record<string, string | null>, mode: "push" | "replace" = "push") {
  const next = new URLSearchParams(window.location.search);
  for (const [key, value] of Object.entries(changes)) {
    if (value) next.set(key, value);
    else next.delete(key);
  }
  const query = next.toString();
  window.history[mode === "push" ? "pushState" : "replaceState"](
    null,
    "",
    `${window.location.pathname}${query ? `?${query}` : ""}`,
  );
}

/**
 * The inbox: message list and reader side by side on wide windows (HIG ›
 * Split views), one at a time on narrow ones, with the mailboxes in the
 * sidebar. Selection, mailbox and search live in the URL, so Back, Forward
 * and reload work as expected.
 */
export function MailView() {
  const t = useTranslations("Mail");
  const nav = useTranslations("Nav");
  const mail = useMail();
  const { accounts, folders } = mail.mailboxes;

  if (!mail.configured) {
    return (
      <EmptyFrame title={nav("inbox")}>
        <ContentUnavailable
          titleAs="h2"
          icon={<ServerOff />}
          title={t("empty.notConfigured")}
          description={t("empty.notConfiguredDescription")}
        />
      </EmptyFrame>
    );
  }
  if (accounts.length === 0) {
    return (
      <EmptyFrame title={nav("inbox")}>
        <ContentUnavailable
          icon={<Inbox />}
          title={t("empty.noAccounts")}
          description={t("empty.noAccountsDescription")}
          actions={<ConnectAccountButton />}
        />
      </EmptyFrame>
    );
  }
  return <Mailbox key={folders.length ? "ready" : "empty"} />;
}

function EmptyFrame({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <>
      <Toolbar leading={<SidebarToggle />} title={title} />
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto py-10">{children}</div>
    </>
  );
}

function Mailbox() {
  const t = useTranslations("Mail");
  const mail = useMail();
  const queryClient = useQueryClient();
  const { accounts, folders } = mail.mailboxes;
  const params = useSearchParams();
  const mailbox = useMailboxKey() as MailboxKey;
  const messageId = params.get("m");
  const q = (params.get("q") ?? "").slice(0, 200);
  const scope = params.get("scope") === "mailbox" ? "mailbox" : "all";
  const wide = useWide();
  const { setFlags, move } = useMessageActions();

  const folderById = useMemo(() => new Map(folders.map((f) => [f.id, f])), [folders]);
  const currentFolder = mailbox.startsWith("folder:") ? folderById.get(mailbox.slice(7)) : undefined;
  const title =
    mailbox === "flagged"
      ? t("mailboxes.flagged")
      : currentFolder
        ? currentFolder.role
          ? t(`mailboxes.roles.${currentFolder.role}`)
          : currentFolder.name
        : t("mailboxes.allInboxes");
  const subtitle =
    currentFolder && accounts.length > 1
      ? accounts.find((a) => a.id === currentFolder.accountId)?.emailAddress
      : undefined;

  const list = useInfiniteQuery({
    queryKey: mailKeys.messages(mailbox, q, scope),
    queryFn: ({ pageParam }) =>
      mailApi.messages({ mailbox, q: q || undefined, scope: q ? scope : undefined, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next,
  });
  const items = useMemo(() => list.data?.pages.flatMap((page) => page.items) ?? [], [list.data]);

  // Folders without a special role are synced when first opened.
  const requested = useRef(new Set<string>());
  useEffect(() => {
    if (
      currentFolder &&
      !requested.current.has(currentFolder.id) &&
      (!currentFolder.role || currentFolder.role === "junk")
    ) {
      requested.current.add(currentFolder.id);
      void mail.syncNow({ folderId: currentFolder.id });
    }
  }, [currentFolder, mail]);

  // Older history: what the shown mailbox still has on the server.
  const historyFolders = q
    ? []
    : mailbox === "inbox"
      ? folders.filter((f) => f.role === "inbox")
      : currentFolder
        ? [currentFolder]
        : [];
  const historyPending = historyFolders.filter((f) => !f.historyComplete);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const loadOlder = async () => {
    setLoadingOlder(true);
    try {
      for (const folder of historyPending) await mailApi.older(folder.id);
      await queryClient.invalidateQueries({ queryKey: ["mail"] });
    } catch {
      mail.notify({ message: t("errors.failed"), tone: "error" });
    } finally {
      setLoadingOlder(false);
    }
  };

  const select = useCallback((id: string | null, mode: "push" | "replace" = "push") => setParams({ m: id }, mode), []);

  const nextAfter = (item: MessageListItem) => {
    const index = items.findIndex((i) => i.id === item.id);
    return items[index + 1] ?? items[index - 1] ?? null;
  };
  const moveAndAdvance = (item: MessageListItem, target: string, kind: "archive" | "trash" | "moved") => {
    if (item.id === messageId) select(wide ? (nextAfter(item)?.id ?? null) : null, "replace");
    void move([item], target, kind);
  };

  const readerActions: ReaderActions = {
    setFlags: (targets, changes) => void setFlags(targets, changes),
    archive: (item) => moveAndAdvance(item, "archive", "archive"),
    trash: (item) => moveAndAdvance(item, "trash", "trash"),
    moveTo: (item, folderId) => moveAndAdvance(item, folderId, "moved"),
    compose: mail.compose,
    select: (id) => select(id),
  };

  const ownAddresses = useMemo(() => new Map(accounts.map((a) => [a.id, a.emailAddress])), [accounts]);
  const showRecipients = (item: MessageListItem) => {
    const role = folderById.get(item.folderId)?.role;
    return role === "sent" || role === "drafts";
  };

  const showList = wide || !messageId;
  const showReader = wide || Boolean(messageId);
  const syncError = mail.syncError && mail.syncError !== "rate_limited" ? mail.syncError : null;

  const footer = list.isFetchingNextPage ? (
    <p role="status" className="px-4 py-6 text-center text-callout text-label-secondary">
      {t("list.loading")}
    </p>
  ) : !list.hasNextPage && historyPending.length > 0 && items.length > 0 ? (
    <div className="flex justify-center px-4 py-5">
      <Button variant="secondary" size="sm" disabled={loadingOlder} onClick={() => void loadOlder()}>
        {loadingOlder ? t("list.loadingOlder") : t("list.loadOlder")}
      </Button>
    </div>
  ) : !list.hasNextPage && items.length > 0 && historyFolders.length > 0 ? (
    <p className="px-4 py-6 text-center text-callout text-label-secondary">{t("list.allLoaded")}</p>
  ) : null;

  return (
    <div className="flex min-h-0 flex-1">
      {showList && (
        <section
          aria-labelledby="mailbox-title"
          className="flex min-h-0 w-full flex-col border-separator lg:w-[23rem] lg:shrink-0 lg:border-r xl:w-[26rem]"
        >
          <Toolbar
            leading={<SidebarToggle />}
            title={
              <span id="mailbox-title" className="flex min-w-0 flex-col leading-tight">
                <span className="truncate">{title}</span>
                {subtitle && <span className="truncate text-callout font-normal text-label-secondary">{subtitle}</span>}
              </span>
            }
            trailing={
              <>
                <IconButton
                  label={mail.syncing ? t("toolbar.syncing") : t("toolbar.refresh")}
                  icon={<RefreshCw aria-hidden className={mail.syncing ? "motion-safe:animate-spin" : undefined} />}
                  disabled={mail.syncing}
                  onClick={() => void mail.syncNow(currentFolder ? { folderId: currentFolder.id } : {})}
                />
                <IconButton
                  label={t("toolbar.compose")}
                  icon={<MailPlus aria-hidden />}
                  onClick={() => mail.compose()}
                />
              </>
            }
          />
          <SearchBar key={mailbox} query={q} scope={scope} />
          {syncError && (
            <div className="border-b border-separator px-4 py-2">
              <InlineMessage tone="error">
                {t(`errors.${syncError}` as "errors.failed")}{" "}
                {syncError === "auth_failed" && (
                  <Link href="/app/settings#mail" className="underline">
                    {t("settings.title")}
                  </Link>
                )}
              </InlineMessage>
            </div>
          )}
          {q && list.isSuccess && (
            <p role="status" className="px-4 pt-2 text-callout text-label-secondary">
              {t("search.results", { count: items.length })}
            </p>
          )}

          {list.isPending ? (
            <p role="status" className="px-4 py-6 text-callout text-label-secondary">
              {t("list.loading")}
            </p>
          ) : items.length === 0 ? (
            <div className="flex flex-1 items-center justify-center py-10">
              {q ? (
                <ContentUnavailable
                  icon={<SearchX />}
                  title={t("search.noResults")}
                  description={t("search.noResultsDescription", { query: q })}
                />
              ) : (
                <ContentUnavailable
                  icon={<Inbox />}
                  title={t("empty.title")}
                  description={t("empty.description")}
                  actions={
                    historyPending.length > 0 ? (
                      <Button variant="secondary" size="sm" disabled={loadingOlder} onClick={() => void loadOlder()}>
                        {loadingOlder ? t("list.loadingOlder") : t("list.loadOlder")}
                      </Button>
                    ) : undefined
                  }
                />
              )}
            </div>
          ) : (
            <MessageList
              items={items}
              selectedId={messageId}
              label={title}
              showRecipients={showRecipients}
              onHighlight={(item) => (wide ? select(item.id, "replace") : undefined)}
              onOpen={(item) => select(item.id, wide ? "replace" : "push")}
              onDelete={(item) => readerActions.trash(item)}
              onEndReached={() => {
                if (list.hasNextPage && !list.isFetchingNextPage) void list.fetchNextPage();
              }}
              footer={footer}
            />
          )}
        </section>
      )}
      {showReader && (
        <section aria-label={t("reader.conversation")} className="flex min-h-0 min-w-0 flex-1 flex-col">
          <MessageReader
            messageId={messageId}
            ownAddresses={ownAddresses}
            folders={folders}
            actions={readerActions}
            onBack={wide ? undefined : () => select(null)}
          />
        </section>
      )}
    </div>
  );
}

function SearchBar({ query, scope }: { query: string; scope: "mailbox" | "all" }) {
  const t = useTranslations("Mail.search");
  const [value, setValue] = useState(query);
  const timer = useRef<number | undefined>(undefined);

  const commit = (next: string) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setParams({ q: next.trim() || null, m: null }, "replace"), 250);
  };

  return (
    <div className="flex flex-col gap-2 border-b border-separator px-3 py-2">
      <div className="relative">
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-label-secondary"
        />
        <label htmlFor="mail-search" className="sr-only">
          {t("label")}
        </label>
        <input
          id="mail-search"
          type="search"
          value={value}
          placeholder={t("placeholder")}
          autoComplete="off"
          onChange={(event) => {
            setValue(event.target.value);
            commit(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape" && value) {
              event.preventDefault();
              setValue("");
              commit("");
            }
          }}
          className="h-7 w-full rounded-sm bg-hover pr-7 pl-7 text-body text-label placeholder:text-label-secondary focus-visible:outline-3 focus-visible:outline-offset-0 [&::-webkit-search-cancel-button]:hidden"
        />
        {value && (
          <button
            type="button"
            aria-label={t("clear")}
            onClick={() => {
              setValue("");
              commit("");
            }}
            className="absolute top-1/2 right-1 inline-flex size-5 -translate-y-1/2 items-center justify-center rounded-full text-label-secondary hover:text-label"
          >
            <X aria-hidden className="size-3.5" />
          </button>
        )}
      </div>
      {query && (
        <SegmentedControl
          label={t("scopeLabel")}
          value={scope}
          onValueChange={(next) => setParams({ scope: next === "all" ? null : next, m: null }, "replace")}
          options={[
            { value: "all", label: t("all") },
            { value: "mailbox", label: t("current") },
          ]}
        />
      )}
    </div>
  );
}
