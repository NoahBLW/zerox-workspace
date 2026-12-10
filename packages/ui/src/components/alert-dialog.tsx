"use client";

import { AlertDialog as AlertPrimitive } from "radix-ui";
import type { ReactNode } from "react";
import { cn } from "../lib/cn";
import { Button, type ButtonVariant } from "./button";

export interface AlertAction {
  label: string;
  onSelect: () => void;
  variant?: ButtonVariant;
}

/**
 * A confirmation that needs an answer (HIG › Alerts): a short title, an
 * explanation, a Cancel that is always there, and buttons that name what they
 * do. As on macOS, the default action sits on the trailing edge; a secondary
 * choice such as "Don't Save" sits apart on the leading edge.
 */
export function AlertDialog({
  open,
  onOpenChange,
  title,
  description,
  action,
  secondaryAction,
  cancelLabel,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  action: AlertAction;
  secondaryAction?: AlertAction;
  cancelLabel: string;
}) {
  return (
    <AlertPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <AlertPrimitive.Portal>
        <AlertPrimitive.Overlay className="fixed inset-0 z-[60] bg-scrim data-[state=open]:animate-fade-in" />
        <AlertPrimitive.Content
          className={cn(
            "fixed top-1/2 left-1/2 z-[60] w-[min(26rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2",
            "rounded-lg bg-elevated p-5 text-label shadow-floating outline-none data-[state=open]:animate-pop-in",
          )}
        >
          <AlertPrimitive.Title className="text-title-3">{title}</AlertPrimitive.Title>
          {description ? (
            <AlertPrimitive.Description className="mt-2 text-body text-label-secondary">
              {description}
            </AlertPrimitive.Description>
          ) : null}
          <div className="mt-5 flex flex-wrap items-center gap-2">
            {secondaryAction && (
              <AlertPrimitive.Action asChild>
                <Button variant={secondaryAction.variant ?? "secondary"} onClick={secondaryAction.onSelect}>
                  {secondaryAction.label}
                </Button>
              </AlertPrimitive.Action>
            )}
            <div className="flex-1" />
            <AlertPrimitive.Cancel asChild>
              <Button variant="secondary">{cancelLabel}</Button>
            </AlertPrimitive.Cancel>
            <AlertPrimitive.Action asChild>
              <Button variant={action.variant ?? "primary"} onClick={action.onSelect}>
                {action.label}
              </Button>
            </AlertPrimitive.Action>
          </div>
        </AlertPrimitive.Content>
      </AlertPrimitive.Portal>
    </AlertPrimitive.Root>
  );
}
