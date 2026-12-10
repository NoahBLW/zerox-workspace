"use client";

import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

export interface ToastMessage {
  message: string;
  tone?: "info" | "error";
  action?: { label: string; run: () => void };
}

/**
 * A short confirmation at the bottom of the window, with Undo where the action
 * can be reversed (HIG › Undo and redo: show the result; Feedback: in the
 * interface, not an alert). Floating and functional, so it uses the floating
 * material. It stays while hovered or focused, so there is time to reach Undo.
 */
export function Toast({ message, tone = "info", action, onDismiss }: ToastMessage & { onDismiss: () => void }) {
  const t = useTranslations("Mail.undo");
  const [paused, setPaused] = useState(false);
  const dismiss = useRef(onDismiss);
  useEffect(() => {
    dismiss.current = onDismiss;
  });

  useEffect(() => {
    if (paused) return;
    const timer = window.setTimeout(() => dismiss.current(), action ? 8000 : 5000);
    return () => window.clearTimeout(timer);
  }, [paused, action]);

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[55] flex justify-center px-4">
      <div
        role={tone === "error" ? "alert" : "status"}
        onPointerEnter={() => setPaused(true)}
        onPointerLeave={() => setPaused(false)}
        onFocus={() => setPaused(true)}
        onBlur={() => setPaused(false)}
        className="material-floating pointer-events-auto flex max-w-md items-center gap-3 rounded-md py-2 pr-2 pl-4 text-body text-label shadow-floating"
      >
        <span className={tone === "error" ? "text-danger-text" : undefined}>{message}</span>
        {action && (
          <button
            type="button"
            onClick={() => {
              action.run();
              onDismiss();
            }}
            className="rounded-sm px-2 py-1 font-semibold text-accent-text hover:bg-hover"
          >
            {action.label}
          </button>
        )}
        <button
          type="button"
          aria-label={t("dismiss")}
          onClick={onDismiss}
          className="inline-flex size-7 items-center justify-center rounded-sm text-label-secondary hover:bg-hover hover:text-label"
        >
          <X aria-hidden className="size-4" />
        </button>
      </div>
    </div>
  );
}
