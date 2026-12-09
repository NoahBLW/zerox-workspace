"use client";

import { createShortcutMatcher, detectPlatform, type ShortcutId } from "@repo/core/shortcuts";
import { TooltipProvider } from "@repo/ui/tooltip";
import { Dialog as DialogPrimitive, VisuallyHidden } from "radix-ui";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "@/i18n/navigation";
import { getSidebarState, setSidebarState } from "@/lib/client-preferences";
import { isModalOpen, isTypingTarget } from "@/lib/dom";
import { ALL_NAV } from "@/lib/navigation-items";
import { CommandMenu } from "./command-menu";
import { ShellContext, type ShellAccount, type ShellActions } from "./shell-context";
import { ShortcutsDialog } from "./shortcuts-dialog";
import { SidebarContent } from "./sidebar";
import { SidebarResizer } from "./sidebar-resizer";

const NAV_BY_SHORTCUT = new Map<ShortcutId, string>(ALL_NAV.map((item) => [item.shortcut, item.href]));

/**
 * The window frame: a resizable, collapsible sidebar and the content pane
 * (HIG › Split views, Sidebars). Below 768 px the sidebar becomes an overlay.
 * Also owns the global keyboard shortcuts, the command palette and the
 * shortcut reference, so every page gets them without extra code.
 */
export function AppShell({ account, children }: { account: ShellAccount; children: ReactNode }) {
  const t = useTranslations();
  const router = useRouter();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [overlayOpen, setOverlayOpen] = useState(false);

  const toggleSidebar = () => {
    if (window.matchMedia("(max-width: 767px)").matches) setOverlayOpen((open) => !open);
    else setSidebarState({ collapsed: !getSidebarState().collapsed });
  };

  const run = (id: ShortcutId) => {
    const href = id === "settings" ? "/app/settings" : NAV_BY_SHORTCUT.get(id);
    if (href) {
      setPaletteOpen(false);
      setShortcutsOpen(false);
      setOverlayOpen(false);
      router.push(href);
      return;
    }
    if (id === "commandPalette") setPaletteOpen((open) => !open);
    else if (id === "shortcuts") setShortcutsOpen(true);
    else if (id === "toggleSidebar") toggleSidebar();
  };

  // The listener is registered once; a ref always points at the latest `run`.
  const runRef = useRef(run);
  useEffect(() => {
    runRef.current = run;
  });

  useEffect(() => {
    const matcher = createShortcutMatcher(detectPlatform(navigator));
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      // While a dialog is open only modifier shortcuts apply, so typing or arrowing inside it is never hijacked.
      const typing = isTypingTarget(event.target) || isModalOpen();
      const id = matcher.handle(event, { typing });
      if (!id) return;
      event.preventDefault();
      runRef.current(id);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const actions: ShellActions = {
    toggleSidebar,
    openCommandPalette: () => setPaletteOpen(true),
    openShortcuts: () => setShortcutsOpen(true),
    account,
  };

  return (
    <ShellContext value={actions}>
      <TooltipProvider>
        <a
          href="#content"
          className="fixed top-2 left-2 z-[60] -translate-y-16 rounded-sm bg-accent px-3 py-1.5 text-body text-on-accent focus:translate-y-0"
        >
          {t("Shell.skipToContent")}
        </a>
        <div className="shell bg-content">
          <aside id="sidebar" className="shell-sidebar relative border-r border-separator">
            <div className="h-full w-(--zx-sidebar-width)">
              <SidebarContent />
            </div>
            <SidebarResizer />
          </aside>
          <main id="content" tabIndex={-1} className="flex min-h-0 min-w-0 flex-col outline-none">
            {children}
          </main>
        </div>

        <DialogPrimitive.Root open={overlayOpen} onOpenChange={setOverlayOpen}>
          <DialogPrimitive.Portal>
            <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-scrim data-[state=open]:animate-fade-in md:hidden" />
            <DialogPrimitive.Content
              aria-describedby={undefined}
              className="fixed inset-y-0 left-0 z-50 w-[min(18rem,85vw)] shadow-floating outline-none data-[state=open]:animate-slide-in-left md:hidden"
            >
              <VisuallyHidden.Root asChild>
                <DialogPrimitive.Title>{t("Nav.label")}</DialogPrimitive.Title>
              </VisuallyHidden.Root>
              <SidebarContent onNavigate={() => setOverlayOpen(false)} />
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        </DialogPrimitive.Root>

        <CommandMenu open={paletteOpen} onOpenChange={setPaletteOpen} run={run} />
        <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
      </TooltipProvider>
    </ShellContext>
  );
}
