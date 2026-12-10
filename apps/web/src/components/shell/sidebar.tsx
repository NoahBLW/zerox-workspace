"use client";

import { THEME_PREFERENCES, type ThemePreference } from "@repo/core/preferences";
import { product } from "@repo/core/product";
import { Badge } from "@repo/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@repo/ui/dropdown-menu";
import { Shortcut } from "@repo/ui/kbd";
import { SidebarItem } from "@repo/ui/sidebar-item";
import { ArrowUpRight, ChevronDown, Command, Keyboard, LogOut, Monitor, Search, Settings } from "lucide-react";
import { useTranslations } from "next-intl";
import { Suspense } from "react";
import { signOutAction } from "@/app/[locale]/(auth)/actions";
import { useOptionalMail } from "@/components/mail/mail-provider";
import { MailboxNav } from "@/components/mail/mailbox-nav";
import { ProductMark } from "@/components/product-mark";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { setThemePreference, useThemePreference } from "@/lib/client-preferences";
import { PRIMARY_NAV, SETTINGS_NAV, type NavItem } from "@/lib/navigation-items";
import { useShortcutKeys } from "@/lib/use-shortcut-keys";
import { useShell } from "./shell-context";

/** Sidebar content, shared by the inline sidebar and the overlay used on narrow windows. */
export function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const t = useTranslations();
  const pathname = usePathname();
  const keys = useShortcutKeys();
  const { openCommandPalette } = useShell();
  const mail = useOptionalMail();
  const mailboxesShown =
    pathname.startsWith("/app/inbox") && Boolean(mail?.configured) && (mail?.mailboxes.accounts.length ?? 0) > 0;

  const renderItem = (item: NavItem) => {
    // While the mailboxes are listed below, the selected mailbox carries the highlight (one per pane, HIG › Split views).
    const active =
      (pathname === item.href || pathname.startsWith(`${item.href}/`)) && !(item.id === "inbox" && mailboxesShown);
    const Icon = item.icon;
    return (
      <li key={item.id}>
        <SidebarItem
          asChild
          active={active}
          icon={<Icon aria-hidden />}
          trailing={item.available ? undefined : <Badge variant="plain">{t("Common.planned")}</Badge>}
        >
          <Link href={item.href} onClick={onNavigate}>
            <span className="min-w-0 flex-1 truncate">{t(`Nav.${item.id}`)}</span>
          </Link>
        </SidebarItem>
      </li>
    );
  };

  return (
    <div className="flex h-full flex-col bg-sidebar">
      <div className="flex h-13 shrink-0 items-center px-2">
        <MainMenu />
      </div>

      <div className="px-3 pb-3">
        <button
          type="button"
          onClick={openCommandPalette}
          className="flex h-7 w-full cursor-default items-center gap-2 rounded-sm bg-hover press-tint px-2 text-body text-label-secondary"
        >
          <Search aria-hidden className="size-3.5 shrink-0" />
          <span className="flex-1 truncate text-left">{t("Shell.search")}</span>
          <Shortcut keys={keys("commandPalette")} />
        </button>
      </div>

      <nav aria-label={t("Nav.label")} className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pb-3">
        <ul className="flex flex-col gap-0.5">{PRIMARY_NAV.map(renderItem)}</ul>
        {pathname.startsWith("/app/inbox") && (
          <Suspense>
            <MailboxNav onNavigate={onNavigate} />
          </Suspense>
        )}
        <ul className="mt-5 flex flex-col gap-0.5">{renderItem(SETTINGS_NAV)}</ul>
      </nav>
    </div>
  );
}

function MainMenu() {
  const t = useTranslations();
  const router = useRouter();
  const keys = useShortcutKeys();
  const { openCommandPalette, openShortcuts, account } = useShell();
  const theme = useThemePreference();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex h-8 min-w-0 cursor-default items-center gap-2 rounded-sm px-1.5 text-headline text-label hover:bg-hover data-[state=open]:bg-pressed">
        <ProductMark className="size-5 shrink-0 text-accent" />
        {/* Accessible name keeps the visible text first (WCAG 2.5.3): "ZeroX Workspace, main menu". */}
        <span className="truncate">{account.workspaceName}</span>
        <span className="sr-only">, {t("Shell.mainMenu")}</span>
        <ChevronDown aria-hidden className="size-3.5 shrink-0 text-label-secondary" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel className="font-normal">
          <span className="block truncate text-body font-medium text-label">{account.displayName ?? product.name}</span>
          <span className="block truncate">{account.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          icon={<Settings aria-hidden />}
          trailing={<Shortcut keys={keys("settings")} className="text-inherit" keyClassName="px-0 shadow-none" />}
          onSelect={() => router.push(SETTINGS_NAV.href)}
        >
          {t("Shell.menu.settings")}
        </DropdownMenuItem>
        <DropdownMenuItem
          icon={<Command aria-hidden />}
          trailing={<Shortcut keys={keys("commandPalette")} className="text-inherit" keyClassName="px-0 shadow-none" />}
          onSelect={openCommandPalette}
        >
          {t("Shell.menu.commandPalette")}
        </DropdownMenuItem>
        <DropdownMenuItem
          icon={<Keyboard aria-hidden />}
          trailing={<Shortcut keys={keys("shortcuts")} className="text-inherit" keyClassName="px-0 shadow-none" />}
          onSelect={openShortcuts}
        >
          {t("Shell.menu.shortcuts")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuSub>
          <DropdownMenuSubTrigger icon={<Monitor aria-hidden />}>{t("Shell.menu.appearance")}</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuRadioGroup value={theme} onValueChange={(v) => setThemePreference(v as ThemePreference)}>
              {THEME_PREFERENCES.map((option) => (
                <DropdownMenuRadioItem key={option} value={option}>
                  {t(`Settings.appearance.${option}`)}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        <DropdownMenuItem icon={<ArrowUpRight aria-hidden />} onSelect={() => router.push("/")}>
          {t("Shell.menu.website")}
        </DropdownMenuItem>
        <DropdownMenuItem icon={<LogOut aria-hidden />} onSelect={() => void signOutAction()}>
          {t("Shell.menu.signOut")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
