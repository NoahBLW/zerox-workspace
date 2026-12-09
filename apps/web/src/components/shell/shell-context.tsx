"use client";

import { createContext, useContext } from "react";

export interface ShellActions {
  toggleSidebar: () => void;
  openCommandPalette: () => void;
  openShortcuts: () => void;
}

export const ShellContext = createContext<ShellActions | null>(null);

export function useShell(): ShellActions {
  const context = useContext(ShellContext);
  if (!context) throw new Error("useShell must be used inside <AppShell>");
  return context;
}
