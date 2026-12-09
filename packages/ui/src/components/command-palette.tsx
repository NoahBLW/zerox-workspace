"use client";

import { Command } from "cmdk";
import { Search } from "lucide-react";
import { Dialog as DialogPrimitive, VisuallyHidden } from "radix-ui";
import type { ComponentPropsWithRef, ReactNode } from "react";
import { cn } from "../lib/cn";
import { Shortcut, type ShortcutKeys } from "./kbd";

export interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Accessible name of the dialog, e.g. "Command palette". */
  label: string;
  placeholder: string;
  emptyText: string;
  children: ReactNode;
}

/**
 * Keyboard-first command palette (⌘K). It floats above the content layer, so it
 * is the one surface that uses the translucent material (HIG › Materials).
 * Filtering, arrow-key navigation and Enter are handled by cmdk.
 */
export function CommandPalette({ open, onOpenChange, label, placeholder, emptyText, children }: CommandPaletteProps) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-scrim/40 data-[state=open]:animate-fade-in" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className={cn(
            "material-floating fixed top-[14dvh] left-1/2 z-50 w-[min(40rem,calc(100vw-1.5rem))] -translate-x-1/2",
            "overflow-hidden rounded-lg shadow-floating outline-none data-[state=open]:animate-pop-in",
          )}
        >
          <VisuallyHidden.Root asChild>
            <DialogPrimitive.Title>{label}</DialogPrimitive.Title>
          </VisuallyHidden.Root>
          {/* vimBindings off: cmdk would otherwise swallow Ctrl+K (previous item), which is the palette's own shortcut. */}
          <Command label={label} loop vimBindings={false} className="flex flex-col">
            <div className="flex h-12 items-center gap-3 border-b border-separator px-4">
              <Search aria-hidden className="size-[1.125rem] shrink-0 text-label-secondary" />
              <Command.Input
                placeholder={placeholder}
                className="h-full flex-1 bg-transparent text-title-3 font-normal text-label outline-none placeholder:text-label-secondary"
              />
            </div>
            <Command.List className="max-h-[min(60dvh,26rem)] scroll-py-2 overflow-y-auto overscroll-contain p-2">
              <Command.Empty className="px-2 py-8 text-center text-body text-label-secondary">
                {emptyText}
              </Command.Empty>
              {children}
            </Command.List>
          </Command>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export function CommandGroup({ className, ...props }: ComponentPropsWithRef<typeof Command.Group>) {
  return (
    <Command.Group
      className={cn(
        "[&:not(:first-child)]:mt-1",
        "[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1",
        "[&_[cmdk-group-heading]]:text-caption [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-label-secondary",
        className,
      )}
      {...props}
    />
  );
}

export function CommandItem({
  icon,
  shortcut,
  children,
  className,
  ...props
}: ComponentPropsWithRef<typeof Command.Item> & { icon?: ReactNode; shortcut?: ShortcutKeys | undefined }) {
  return (
    <Command.Item
      className={cn(
        "group/item flex h-9 cursor-default items-center gap-3 rounded-sm px-2 text-body text-label select-none",
        "data-[selected=true]:bg-accent data-[selected=true]:text-on-accent",
        "data-[disabled=true]:text-label-tertiary",
        "[&_svg]:size-4 [&_svg]:shrink-0",
        className,
      )}
      {...props}
    >
      {icon && (
        <span className="inline-flex text-label-secondary group-data-[selected=true]/item:text-on-accent">{icon}</span>
      )}
      <span className="flex-1 truncate">{children}</span>
      {shortcut && (
        <Shortcut
          keys={shortcut}
          className="group-data-[selected=true]/item:text-on-accent"
          keyClassName="group-data-[selected=true]/item:shadow-[inset_0_0_0_1px_rgb(255_255_255/0.45)]"
        />
      )}
    </Command.Item>
  );
}
