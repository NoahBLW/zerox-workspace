import { Toolbar } from "@repo/ui/toolbar";
import type { ReactNode } from "react";
import { SidebarToggle } from "./sidebar-toggle";

/** Standard page frame inside the shell: toolbar with title, then a scrolling content area. */
export function ModulePage({
  title,
  trailing,
  children,
}: {
  title: string;
  trailing?: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <Toolbar leading={<SidebarToggle />} title={title} trailing={trailing} />
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </>
  );
}
