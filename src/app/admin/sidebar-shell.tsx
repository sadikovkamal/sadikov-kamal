"use client";

import { useState, useCallback, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut, Menu, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Logo, LogoMark } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/theme/theme-toggle";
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

/**
 * Desktop: a paper sidebar (collapsible to icons, state in a cookie).
 * Below md: a sticky top bar with a menu button that opens the same nav
 * in a drawer.
 */
export function SidebarShell({ initialCollapsed, user, logoutAction, roles }: SidebarShellProps) {
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [drawer, setDrawer] = useState(false);
  const pathname = usePathname();

  const toggle = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      // ~1 year. samesite=lax is fine — we only read it on same-site navigation.
      document.cookie = `${COOKIE_NAME}=${next ? "1" : "0"}; path=/; max-age=31536000; samesite=lax`;
      return next;
    });
  }, []);

  // Close the drawer after navigating.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setDrawer(false), [pathname]);

  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setDrawer(false);
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [drawer]);

  const account = (compact: boolean) => (
    <div className={cn("border-t border-sidebar-border p-2", compact && "flex flex-col items-center gap-1.5")}>
      {compact ? (
        <>
          <ThemeToggle compact />
          <div
            className="flex size-8 items-center justify-center rounded-full bg-primary text-[11px] font-semibold text-primary-foreground"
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
              className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <LogOut className="size-4" aria-hidden />
            </button>
          </form>
        </>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <span className="text-[11px] text-muted-foreground">Tema</span>
            <ThemeToggle />
          </div>
          <div className="flex items-center gap-2.5 rounded-xl bg-card p-2 ring-1 ring-sidebar-border">
            <div
              className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-[11px] font-semibold text-primary-foreground"
              aria-hidden
            >
              {user.initials}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold">{user.fullName}</p>
              <p className="truncate text-[11px] text-muted-foreground">{user.email}</p>
            </div>
            <form action={logoutAction}>
              <button
                type="submit"
                aria-label="Chiqish"
                title="Chiqish"
                className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <LogOut className="size-4" aria-hidden />
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Mobile top bar */}
      <div className="sticky top-0 z-40 flex h-14 items-center justify-between border-b bg-background/85 px-4 backdrop-blur-md md:hidden">
        <Link href="/admin" aria-label="Sadikov Kamal — panel">
          <Logo markClassName="size-7" textClassName="text-lg" />
        </Link>
        <button
          type="button"
          onClick={() => setDrawer(true)}
          aria-label="Menyuni ochish"
          aria-expanded={drawer}
          aria-controls="admin-drawer"
          className="inline-flex size-10 items-center justify-center rounded-lg hover:bg-muted"
        >
          <Menu className="size-5" aria-hidden />
        </button>
      </div>

      {/* Mobile drawer */}
      {drawer && (
        <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label="Menyu" id="admin-drawer">
          <button
            type="button"
            aria-label="Menyuni yopish"
            className="animate-fade absolute inset-0 bg-[#161b2e]/40 backdrop-blur-[2px]"
            onClick={() => setDrawer(false)}
          />
          <aside className="absolute inset-y-0 left-0 flex w-[280px] max-w-[85vw] flex-col bg-sidebar shadow-2xl animate-in slide-in-from-left duration-200">
            <div className="flex h-14 items-center justify-between border-b border-sidebar-border px-4">
              <Logo markClassName="size-7" textClassName="text-lg" />
              <button
                type="button"
                onClick={() => setDrawer(false)}
                aria-label="Menyuni yopish"
                className="inline-flex size-9 items-center justify-center rounded-lg hover:bg-muted"
              >
                <X className="size-4" aria-hidden />
              </button>
            </div>
            <SidebarNav roles={roles} />
            {account(false)}
          </aside>
        </div>
      )}

      {/* Desktop sidebar */}
      <aside
        className={cn(
          "sticky top-0 hidden h-screen shrink-0 flex-col border-r border-sidebar-border bg-sidebar transition-[width] duration-200 ease-out md:flex",
          collapsed ? "w-[64px]" : "w-[244px]"
        )}
        data-collapsed={collapsed || undefined}
      >
        <div
          className={cn(
            "flex h-16 items-center",
            collapsed ? "justify-center px-2" : "justify-between gap-2 px-4"
          )}
        >
          <Link href="/admin" aria-label="Sadikov Kamal — panel" className="inline-flex items-center">
            {collapsed ? <LogoMark className="size-8" /> : <Logo markClassName="size-8" textClassName="text-[19px]" />}
          </Link>
          {!collapsed && <SidebarToggle collapsed={false} onToggle={toggle} />}
        </div>
        {collapsed && (
          <div className="flex justify-center pb-2">
            <SidebarToggle collapsed onToggle={toggle} />
          </div>
        )}
        <SidebarNav collapsed={collapsed} roles={roles} />
        {account(collapsed)}
      </aside>
    </>
  );
}
