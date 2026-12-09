"use client";

import { createContext, useContext } from "react";

export interface ShellAccount {
  email: string;
  displayName: string | null;
  workspaceName: string;
}

export interface ShellActions {
  toggleSidebar: () => void;
  openCommandPalette: () => void;
  openShortcuts: () => void;
  account: ShellAccount;
}

export const ShellContext = createContext<ShellActions | null>(null);

export function useShell(): ShellActions {
  const context = useContext(ShellContext);
  if (!context) throw new Error("useShell must be used inside <AppShell>");
  return context;
}
