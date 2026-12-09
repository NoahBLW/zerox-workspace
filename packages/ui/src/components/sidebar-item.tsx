import { Slot } from "radix-ui";
import type { ComponentPropsWithRef, ReactNode } from "react";
import { cn } from "../lib/cn";

/**
 * A sidebar row (HIG › Sidebars). The current item keeps a persistent
 * highlight so people always know where they are (HIG › Split views); icons
 * use the accent color, as macOS sidebar icons do.
 *
 * Use `asChild` to render a link: <SidebarItem asChild icon={…}><Link href="…">Label</Link></SidebarItem>
 */
export function SidebarItem({
  asChild = false,
  active = false,
  icon,
  trailing,
  className,
  children,
  ...props
}: ComponentPropsWithRef<"button"> & {
  asChild?: boolean;
  active?: boolean;
  icon?: ReactNode;
  trailing?: ReactNode;
}) {
  const Comp = asChild ? Slot.Root : "button";
  return (
    <Comp
      data-active={active || undefined}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group flex h-7 w-full cursor-default items-center gap-2 rounded-sm px-2 text-body text-label select-none",
        "hover:bg-hover data-[active]:bg-selected data-[active]:font-medium",
        "[&_svg]:size-4 [&_svg]:shrink-0",
        className,
      )}
      {...props}
    >
      {icon && <span className="inline-flex text-accent-text">{icon}</span>}
      <Slot.Slottable>{children}</Slot.Slottable>
      {trailing && <span className="ml-auto inline-flex">{trailing}</span>}
    </Comp>
  );
}
