"use client";

import { SidebarItem } from "@repo/ui/sidebar-item";
import {
  Archive,
  CircleAlert,
  FileText,
  Flag,
  Folder,
  Inbox,
  Plus,
  Send,
  ShieldAlert,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import type { FolderRole, MailFolderView } from "@/lib/mail/types";
import { useOptionalMail } from "./mail-provider";

export const ROLE_ICONS: Record<FolderRole, LucideIcon> = {
  inbox: Inbox,
  drafts: FileText,
  sent: Send,
  archive: Archive,
  trash: Trash2,
  junk: ShieldAlert,
};

export function folderIcon(folder: Pick<MailFolderView, "role">): LucideIcon {
  return folder.role ? ROLE_ICONS[folder.role] : Folder;
}

/** The mailbox a list shows, from the URL: `?mailbox=inbox|flagged|folder:<id>`. */
export function useMailboxKey(): string {
  const params = useSearchParams();
  const value = params.get("mailbox");
  return value === "flagged" || value?.startsWith("folder:") ? value : "inbox";
}

/**
 * Mailboxes in the sidebar, as in Mail: unified mailboxes first, then each
 * account with its folders. Two levels at most (HIG › Sidebars).
 */
export function MailboxNav({ onNavigate }: { onNavigate?: () => void }) {
  const t = useTranslations("Mail");
  const mail = useOptionalMail();
  const current = useMailboxKey();
  if (!mail?.configured || mail.mailboxes.accounts.length === 0) return null;
  const { accounts, folders } = mail.mailboxes;

  const unreadInboxes = folders.filter((f) => f.role === "inbox").reduce((sum, f) => sum + f.unread, 0);
  const count = (unread: number) =>
    unread > 0 ? (
      <span className="text-callout text-label-secondary tabular-nums">
        <span aria-hidden>{unread}</span>
        <span className="sr-only">{t("mailboxes.unread", { count: unread })}</span>
      </span>
    ) : undefined;

  const item = (key: string, label: string, Icon: LucideIcon, unread = 0) => (
    <li key={key}>
      <SidebarItem asChild active={current === key} icon={<Icon aria-hidden />} trailing={count(unread)}>
        <Link href={`/app/inbox?mailbox=${encodeURIComponent(key)}`} onClick={onNavigate}>
          <span className="min-w-0 flex-1 truncate">{label}</span>
        </Link>
      </SidebarItem>
    </li>
  );

  return (
    <section aria-labelledby="mailboxes-heading" className="mt-5">
      <h2 id="mailboxes-heading" className="px-2 pb-1 text-caption font-semibold text-label-secondary">
        {t("mailboxes.label")}
      </h2>
      <ul className="flex flex-col gap-0.5">
        {item("inbox", t("mailboxes.allInboxes"), Inbox, unreadInboxes)}
        {item("flagged", t("mailboxes.flagged"), Flag)}
      </ul>
      {accounts.map((account) => (
        <div key={account.id} className="mt-4">
          <h3 className="flex items-center gap-1.5 px-2 pb-1 text-caption font-semibold text-label-secondary">
            <span className="min-w-0 truncate">{account.emailAddress}</span>
            {account.status === "error" && (
              <Link href="/app/settings#mail" onClick={onNavigate} className="inline-flex text-warning-text">
                <CircleAlert aria-hidden className="size-3.5" />
                <span className="sr-only">{t("mailboxes.needsAttention")}</span>
              </Link>
            )}
          </h3>
          <ul className="flex flex-col gap-0.5">
            {folders
              .filter((f) => f.accountId === account.id)
              .map((folder) =>
                item(
                  `folder:${folder.id}`,
                  folder.role ? t(`mailboxes.roles.${folder.role}`) : folder.name,
                  folderIcon(folder),
                  folder.role === "inbox" || !folder.role ? folder.unread : 0,
                ),
              )}
          </ul>
        </div>
      ))}
      <ul className="mt-4 flex flex-col gap-0.5">
        <li>
          <SidebarItem asChild icon={<Plus aria-hidden />}>
            <Link href="/app/settings#mail" onClick={onNavigate}>
              <span className="min-w-0 flex-1 truncate text-label-secondary">{t("mailboxes.addAccount")}</span>
            </Link>
          </SidebarItem>
        </li>
      </ul>
    </section>
  );
}
