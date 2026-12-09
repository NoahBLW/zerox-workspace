import { MODULES, type ModuleId } from "@repo/core/roadmap";
import type { ShortcutId } from "@repo/core/shortcuts";
import { FolderKanban, Inbox, MessagesSquare, Settings, SquareTerminal, type LucideIcon } from "lucide-react";

export type NavShortcut = Extract<ShortcutId, `go${string}`>;

export interface NavItem {
  id: ModuleId;
  href: `/app/${string}`;
  icon: LucideIcon;
  shortcut: NavShortcut;
  available: boolean;
}

const item = (id: ModuleId, icon: LucideIcon, shortcut: NavShortcut): NavItem => ({
  id,
  href: `/app/${id}`,
  icon,
  shortcut,
  available: MODULES[id].available,
});

/** Top-level areas, in sidebar order. Availability comes from the roadmap, never from the UI. */
export const PRIMARY_NAV: readonly NavItem[] = [
  item("inbox", Inbox, "goInbox"),
  item("chat", MessagesSquare, "goChat"),
  item("projects", FolderKanban, "goProjects"),
  item("agents", SquareTerminal, "goAgents"),
];

export const SETTINGS_NAV: NavItem = item("settings", Settings, "goSettings");

export const ALL_NAV: readonly NavItem[] = [...PRIMARY_NAV, SETTINGS_NAV];
