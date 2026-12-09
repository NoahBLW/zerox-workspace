"use client";

import { SIDEBAR_WIDTH, clampSidebarWidth } from "@repo/core/preferences";
import { useTranslations } from "next-intl";
import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { previewSidebarWidth, setSidebarState, useSidebarState } from "@/lib/client-preferences";

const STEP = 16;

/**
 * Drag handle on the sidebar's trailing edge. Pointer drags update only a CSS
 * variable (no React re-render per frame) and persist on release. Keyboard
 * users can focus it and use the arrow keys, Home and End; double-click resets.
 */
export function SidebarResizer() {
  const t = useTranslations("Shell");
  const { width } = useSidebarState();
  const drag = useRef<{ startX: number; startWidth: number; current: number } | null>(null);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { startX: event.clientX, startWidth: width, current: width };
    document.documentElement.setAttribute("data-resizing", "");
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const next = clampSidebarWidth(drag.current.startWidth + event.clientX - drag.current.startX);
    drag.current.current = next;
    previewSidebarWidth(next);
  };

  const onPointerUp = () => {
    if (!drag.current) return;
    setSidebarState({ width: drag.current.current });
    drag.current = null;
    document.documentElement.removeAttribute("data-resizing");
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const next =
      event.key === "ArrowLeft"
        ? width - STEP
        : event.key === "ArrowRight"
          ? width + STEP
          : event.key === "Home"
            ? SIDEBAR_WIDTH.min
            : event.key === "End"
              ? SIDEBAR_WIDTH.max
              : null;
    if (next === null) return;
    event.preventDefault();
    setSidebarState({ width: next });
  };

  // A focusable separator with a value is the WAI-ARIA "window splitter" pattern: an interactive
  // widget, which the generic jsx-a11y rules classify as non-interactive.
  /* eslint-disable jsx-a11y-x/no-noninteractive-element-interactions, jsx-a11y-x/no-noninteractive-tabindex */
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t("resizeSidebar")}
      aria-controls="sidebar"
      aria-valuemin={SIDEBAR_WIDTH.min}
      aria-valuemax={SIDEBAR_WIDTH.max}
      aria-valuenow={width}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onKeyDown={onKeyDown}
      onDoubleClick={() => setSidebarState({ width: SIDEBAR_WIDTH.default })}
      className="absolute inset-y-0 right-0 z-10 w-1.5 cursor-col-resize touch-none outline-offset-[-3px] hover:bg-separator-strong focus-visible:bg-accent/40"
    />
  );
  /* eslint-enable jsx-a11y-x/no-noninteractive-element-interactions, jsx-a11y-x/no-noninteractive-tabindex */
}
