"use client";

import { Check, ChevronRight } from "lucide-react";
import { DropdownMenu as Menu } from "radix-ui";
import type { ComponentPropsWithRef, ReactNode } from "react";
import { cn } from "../lib/cn";

export const DropdownMenu = Menu.Root;
export const DropdownMenuTrigger = Menu.Trigger;
export const DropdownMenuGroup = Menu.Group;
export const DropdownMenuRadioGroup = Menu.RadioGroup;
export const DropdownMenuSub = Menu.Sub;

const panel = cn(
  "material-floating z-50 min-w-[13rem] rounded-md p-1 text-body text-label shadow-floating",
  "data-[state=closed]:animate-fade-out data-[state=open]:animate-pop-in",
  "origin-(--radix-dropdown-menu-content-transform-origin)",
);

// macOS menus highlight the active item with the accent color and white text.
const item = cn(
  "group/item relative flex h-7 cursor-default items-center gap-2 rounded-xs px-2 outline-none select-none",
  "data-[highlighted]:bg-accent data-[highlighted]:text-on-accent",
  "data-[disabled]:pointer-events-none data-[disabled]:text-label-tertiary",
  "[&_svg]:size-4 [&_svg]:shrink-0",
);

export function DropdownMenuContent({
  className,
  sideOffset = 6,
  ...props
}: ComponentPropsWithRef<typeof Menu.Content>) {
  return (
    <Menu.Portal>
      <Menu.Content sideOffset={sideOffset} collisionPadding={8} className={cn(panel, className)} {...props} />
    </Menu.Portal>
  );
}

export function DropdownMenuItem({
  className,
  icon,
  trailing,
  children,
  ...props
}: ComponentPropsWithRef<typeof Menu.Item> & { icon?: ReactNode; trailing?: ReactNode }) {
  return (
    <Menu.Item className={cn(item, className)} {...props}>
      {icon}
      <span className="flex-1 truncate">{children}</span>
      {trailing && (
        <span className="ml-4 text-label-secondary group-data-[highlighted]/item:text-on-accent">{trailing}</span>
      )}
    </Menu.Item>
  );
}

export function DropdownMenuRadioItem({ className, children, ...props }: ComponentPropsWithRef<typeof Menu.RadioItem>) {
  return (
    <Menu.RadioItem className={cn(item, "pl-7", className)} {...props}>
      <Menu.ItemIndicator className="absolute left-2 inline-flex">
        <Check aria-hidden />
      </Menu.ItemIndicator>
      {children}
    </Menu.RadioItem>
  );
}

export function DropdownMenuSubTrigger({
  className,
  icon,
  children,
  ...props
}: ComponentPropsWithRef<typeof Menu.SubTrigger> & { icon?: ReactNode }) {
  return (
    <Menu.SubTrigger className={cn(item, "data-[state=open]:bg-selected", className)} {...props}>
      {icon}
      <span className="flex-1 truncate">{children}</span>
      <ChevronRight aria-hidden className="ml-auto text-label-secondary" />
    </Menu.SubTrigger>
  );
}

export function DropdownMenuSubContent({ className, ...props }: ComponentPropsWithRef<typeof Menu.SubContent>) {
  return (
    <Menu.Portal>
      <Menu.SubContent sideOffset={4} collisionPadding={8} className={cn(panel, className)} {...props} />
    </Menu.Portal>
  );
}

export function DropdownMenuSeparator({ className, ...props }: ComponentPropsWithRef<typeof Menu.Separator>) {
  return <Menu.Separator className={cn("mx-2 my-1 h-px bg-separator", className)} {...props} />;
}

export function DropdownMenuLabel({ className, ...props }: ComponentPropsWithRef<typeof Menu.Label>) {
  return (
    <Menu.Label
      className={cn("px-2 pt-1.5 pb-1 text-caption font-semibold text-label-secondary", className)}
      {...props}
    />
  );
}
