"use client";

import { useState, useCallback } from "react";
import Link from "next/link";
import Image from "next/image";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { LogOut, Menu, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { SidebarNav, type NavRoles } from "./sidebar-nav";
import { SidebarToggle } from "./sidebar-toggle";

const COOKIE_NAME = "sidebar:collapsed";

interface SidebarShellProps {
  initialCollapsed: boolean;
  user: { fullName: string; email: string; initials: string };
  /** Server action — invoked by form submit; ignores FormData. */
  logoutAction: () => void | Promise<void>;
  roles: NavRoles;
}

const ICON_BUTTON =
  "inline-flex items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors";

/**
 * Admin navigation. From `md` up it is a sticky, collapsible sidebar;
 * below that a top bar with a burger that opens the same nav as an
 * off-canvas drawer, so phone screens keep their full width for content.
 */
export function SidebarShell({
  initialCollapsed,
  user,
  logoutAction,
  roles,
}: SidebarShellProps) {
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const toggle = useCallback(() => {
    const next = !collapsed;
    setCollapsed(next);
    // ~1 year. samesite=lax is fine — we only read it on same-site navigation.
    document.cookie = `${COOKIE_NAME}=${next ? "1" : "0"}; path=/; max-age=31536000; samesite=lax`;
  }, [collapsed]);

  return (
    <>
      {/* Mobile top bar */}
      <header className="md:hidden sticky top-0 z-40 flex h-12 items-center gap-2 border-b bg-sidebar px-2">
        <DialogPrimitive.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
          <DialogPrimitive.Trigger
            aria-label="Menyuni ochish"
            className={cn(ICON_BUTTON, "size-9")}
          >
            <Menu className="size-5" aria-hidden />
          </DialogPrimitive.Trigger>
          <DialogPrimitive.Portal>
            <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-black/30 duration-150 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
            <DialogPrimitive.Popup
              aria-label="Menyu"
              className="fixed inset-y-0 left-0 z-50 flex w-[260px] max-w-[85vw] flex-col bg-sidebar shadow-xl outline-none duration-150 data-open:animate-in data-open:slide-in-from-left data-closed:animate-out data-closed:slide-out-to-left"
              // Any link inside the drawer navigates — close it.
              onClick={(e) => {
                if ((e.target as Element).closest("a[href]")) setDrawerOpen(false);
              }}
            >
              <SidebarBody
                collapsed={false}
                user={user}
                logoutAction={logoutAction}
                roles={roles}
                headerAction={
                  <DialogPrimitive.Close
                    aria-label="Menyuni yopish"
                    className={cn(ICON_BUTTON, "size-8")}
                  >
                    <X className="size-4" aria-hidden />
                  </DialogPrimitive.Close>
                }
              />
            </DialogPrimitive.Popup>
          </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
        <Link
          href="/admin"
          aria-label="Sadikov Kamal"
          className="inline-flex items-center gap-2"
        >
          <Image
            src="/brand/sk-logo.webp"
            alt=""
            width={24}
            height={24}
            aria-hidden
          />
          <span className="font-display text-sm tracking-tight">
            Sadikov Kamal
          </span>
        </Link>
      </header>

      {/* Desktop sidebar */}
      <aside
        className={cn(
          "hidden md:flex sticky top-0 h-dvh shrink-0 border-r flex-col bg-sidebar transition-[width] duration-150 ease-out",
          collapsed ? "w-[56px]" : "w-[220px]"
        )}
        data-collapsed={collapsed || undefined}
      >
        <SidebarBody
          collapsed={collapsed}
          user={user}
          logoutAction={logoutAction}
          roles={roles}
          headerAction={<SidebarToggle collapsed={false} onToggle={toggle} />}
          collapsedAction={<SidebarToggle collapsed={true} onToggle={toggle} />}
        />
      </aside>
    </>
  );
}

function SidebarBody({
  collapsed,
  user,
  logoutAction,
  roles,
  headerAction,
  collapsedAction,
}: Omit<SidebarShellProps, "initialCollapsed"> & {
  collapsed: boolean;
  /** Button at the end of the brand row (collapse toggle / drawer close). */
  headerAction: React.ReactNode;
  /** Shown on its own row when collapsed. */
  collapsedAction?: React.ReactNode;
}) {
  return (
    <>
      {/* Brand row */}
      <div
        className={cn(
          "h-14 shrink-0 flex items-center border-b",
          collapsed ? "px-2 justify-center" : "px-4 justify-between gap-2"
        )}
      >
        {collapsed ? (
          <Link
            href="/admin"
            aria-label="Sadikov Kamal"
            className="inline-flex items-center justify-center"
          >
            <Image
              src="/brand/sk-logo.webp"
              alt="Sadikov Kamal"
              width={28}
              height={28}
              priority
            />
          </Link>
        ) : (
          <Link
            href="/admin"
            aria-label="Sadikov Kamal"
            className="inline-flex items-center gap-2"
          >
            <Image
              src="/brand/sk-logo.webp"
              alt=""
              width={28}
              height={28}
              priority
              aria-hidden
            />
            <span className="font-display text-sm tracking-tight">
              Sadikov Kamal
            </span>
          </Link>
        )}
        {!collapsed && headerAction}
      </div>

      {/* Toggle row when collapsed — sits just below brand */}
      {collapsed && collapsedAction && (
        <div className="flex justify-center py-2 border-b">{collapsedAction}</div>
      )}

      <SidebarNav collapsed={collapsed} roles={roles} />

      {/* Account block */}
      <div
        className={cn(
          "border-t p-2",
          collapsed && "flex flex-col items-center gap-1.5"
        )}
      >
        {collapsed ? (
          <>
            <div
              className="size-8 shrink-0 rounded-full bg-[var(--accent-brand)]/15 text-[var(--accent-brand)] flex items-center justify-center text-[11px] font-medium"
              aria-hidden
              title={user.fullName}
            >
              {user.initials}
            </div>
            <form action={logoutAction}>
              <button
                type="submit"
                aria-label="Chiqish"
                title="Chiqish"
                className="size-7 inline-flex items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              >
                <LogOut className="size-3.5" aria-hidden />
              </button>
            </form>
          </>
        ) : (
          <div className="flex items-center gap-2 px-2 py-2 rounded-md">
            <div
              className="size-7 shrink-0 rounded-full bg-[var(--accent-brand)]/15 text-[var(--accent-brand)] flex items-center justify-center text-[11px] font-medium"
              aria-hidden
            >
              {user.initials}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium truncate">{user.fullName}</p>
              <p className="text-[10px] text-muted-foreground truncate">
                {user.email}
              </p>
            </div>
            <form action={logoutAction}>
              <button
                type="submit"
                aria-label="Chiqish"
                className="size-7 inline-flex items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              >
                <LogOut className="size-3.5" aria-hidden />
              </button>
            </form>
          </div>
        )}
      </div>
    </>
  );
}
