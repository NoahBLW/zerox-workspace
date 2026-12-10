"use client";

import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { TooltipProvider } from "@repo/ui/tooltip";
import { useTranslations } from "next-intl";
import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { MailApiError, mailApi, mailKeys } from "@/lib/mail/client";
import type { MailboxesResponse } from "@/lib/mail/types";
import { Composer, type ComposeInit } from "./composer";
import { Toast, type ToastMessage } from "./toast";

/**
 * Mail state shared by the sidebar, the inbox and the command palette:
 * the mailbox list, the background sync loop, the composer and short
 * confirmations with Undo.
 *
 * Sync runs while the app is open and visible: right away, then every three
 * minutes, and when the window becomes visible again. There is no server-side
 * schedule; the mail server is only contacted on behalf of a signed-in person.
 */

const SYNC_INTERVAL = 3 * 60_000;

interface MailContextValue {
  configured: boolean;
  mailboxes: MailboxesResponse;
  syncing: boolean;
  lastSyncedAt: number | null;
  syncError: string | null;
  syncNow: (input?: { folderId?: string }) => Promise<void>;
  compose: (init?: ComposeInit) => void;
  notify: (toast: ToastMessage) => void;
}

const MailContext = createContext<MailContextValue | null>(null);

export function useMail(): MailContextValue {
  const value = use(MailContext);
  if (!value) throw new Error("useMail must be used inside MailProvider");
  return value;
}

/** Null outside the mail provider, for components that also render without it. */
export function useOptionalMail(): MailContextValue | null {
  return use(MailContext);
}

export function MailProvider({
  configured,
  initialMailboxes,
  children,
}: {
  configured: boolean;
  initialMailboxes: MailboxesResponse;
  children: ReactNode;
}) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 15_000 } },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <MailState configured={configured} initialMailboxes={initialMailboxes}>
        {children}
      </MailState>
    </QueryClientProvider>
  );
}

function MailState({
  configured,
  initialMailboxes,
  children,
}: {
  configured: boolean;
  initialMailboxes: MailboxesResponse;
  children: ReactNode;
}) {
  const queryClient = useQueryClient();
  const t = useTranslations("Mail");
  const { data: mailboxes } = useQuery({
    queryKey: mailKeys.mailboxes,
    queryFn: mailApi.mailboxes,
    initialData: initialMailboxes,
    enabled: configured,
  });
  const [syncing, setSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [composer, setComposer] = useState<{ key: number; init: ComposeInit } | null>(null);
  const [toast, setToast] = useState<(ToastMessage & { key: number }) | null>(null);
  const inFlight = useRef<Promise<void> | null>(null);
  const hasAccounts = mailboxes.accounts.length > 0;

  const syncNow = useCallback(
    (input: { folderId?: string } = {}) => {
      if (inFlight.current) return inFlight.current;
      const run = (async () => {
        setSyncing(true);
        try {
          // Each call is bounded on the server; `more` means another batch is waiting.
          for (let round = 0; round < 5; round++) {
            const result = await mailApi.sync(input);
            if (result.changed || result.errors.length) {
              await queryClient.invalidateQueries({ queryKey: ["mail"] });
            }
            setSyncError(result.errors[0]?.code ?? null);
            if (!result.more) break;
          }
        } catch (error) {
          setSyncError(error instanceof MailApiError ? error.code : "failed");
        } finally {
          setLastSyncedAt(Date.now());
          setSyncing(false);
          inFlight.current = null;
        }
      })();
      inFlight.current = run;
      return run;
    },
    [queryClient],
  );

  const lastRef = useRef(lastSyncedAt);
  useEffect(() => {
    lastRef.current = lastSyncedAt;
  }, [lastSyncedAt]);

  useEffect(() => {
    if (!configured || !hasAccounts) return;
    void syncNow();
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") void syncNow();
    }, SYNC_INTERVAL);
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - (lastRef.current ?? 0) > 60_000) void syncNow();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [configured, hasAccounts, syncNow]);

  // Back from signing in with Google or Microsoft: the callback reports the result in the URL once.
  useEffect(() => {
    const url = new URL(window.location.href);
    const connected = url.searchParams.get("mailConnected");
    const error = url.searchParams.get("mailError");
    if (!connected && !error) return;
    url.searchParams.delete("mailConnected");
    url.searchParams.delete("mailError");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    const key = `errors.${error}` as "errors.failed";
    const toast: ToastMessage = connected
      ? { message: t("connect.signedIn") }
      : { message: t.has(key) ? t(key) : t("errors.failed"), tone: "error" };
    if (connected) void queryClient.invalidateQueries({ queryKey: ["mail"] });
    // After this render: the result is an event from the redirect, shown once (the parameters are gone now).
    window.setTimeout(() => setToast({ ...toast, key: Date.now() }), 0);
    // Runs once per page load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const value: MailContextValue = {
    configured,
    mailboxes,
    syncing,
    lastSyncedAt,
    syncError,
    syncNow,
    compose: (init = {}) => setComposer({ key: Date.now(), init }),
    notify: (message) => setToast({ ...message, key: Date.now() }),
  };

  return (
    <MailContext value={value}>
      {children}
      {composer && (
        // The composer lives outside the app shell (it can open from any page), so it brings its own tooltip context.
        <TooltipProvider>
          <Composer
            key={composer.key}
            init={composer.init}
            accounts={mailboxes.accounts}
            onClose={() => setComposer(null)}
          />
        </TooltipProvider>
      )}
      {toast && (
        <Toast
          key={toast.key}
          message={toast.message}
          tone={toast.tone}
          action={toast.action}
          onDismiss={() => setToast(null)}
        />
      )}
    </MailContext>
  );
}
