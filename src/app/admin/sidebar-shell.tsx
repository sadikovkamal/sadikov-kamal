"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import {
  LogOut,
  Menu,
  Plus,
  Search,
  PanelLeftClose,
  PanelLeftOpen,
  MoreHorizontal,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { BrandMark } from "@/components/brand-mark";
import { ThemeToggle, toggleTheme } from "@/components/theme";
import {
  SidebarNav,
  visibleSections,
  isActive,
  NAV_SECTIONS,
  type NavRoles,
  type NavItem,
} from "./sidebar-nav";
import { CommandPalette } from "./command-palette";

const COOKIE_NAME = "sidebar:collapsed";

interface SidebarShellProps {
  initialCollapsed: boolean;
  user: { fullName: string; email: string; initials: string; roleLabel: string };
  /** Server action — invoked by form submit; ignores FormData. */
  logoutAction: () => void | Promise<void>;
  roles: NavRoles;
}

function isTypingTarget(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    el.isContentEditable ||
    !!el.closest("[contenteditable='true'], .cm-editor, math-field")
  );
}

/**
 * Grafit admin shell.
 *  ≥1280  sidebar 240 (collapsible to 60 with "[")
 *  1024–1279 icon rail 60
 *  <1024  top bar + left drawer
 *  ≤640   + bottom tab-bar (Bosh · Masalalar · Baholash · Yana)
 */
export function SidebarShell({
  initialCollapsed,
  user,
  logoutAction,
  roles,
}: SidebarShellProps) {
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [drawer, setDrawer] = useState(false);
  const [palette, setPalette] = useState(false);
  const [help, setHelp] = useState(false);
  const router = useRouter();
  const pathname = usePathname();
  const gPending = useRef<number | null>(null);

  const toggle = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      document.cookie = `${COOKIE_NAME}=${next ? "1" : "0"}; path=/; max-age=31536000; samesite=lax`;
      return next;
    });
  }, []);

  // Global keyboard shortcuts.
  useEffect(() => {
    const goMap = new Map<string, string>();
    for (const s of visibleSections(roles))
      for (const it of s.items) if (it.goKey) goMap.set(it.goKey.toLowerCase(), it.href);

    function onKey(e: KeyboardEvent) {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((o) => !o);
        return;
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === "l") {
        e.preventDefault();
        toggleTheme();
        return;
      }
      if (mod || e.altKey || isTypingTarget(e.target)) return;
      if (document.querySelector("[role='dialog']")) return;
      const k = e.key.toLowerCase();
      if (gPending.current !== null) {
        window.clearTimeout(gPending.current);
        gPending.current = null;
        const href = goMap.get(k);
        if (href) {
          e.preventDefault();
          router.push(href);
        }
        return;
      }
      if (k === "g") {
        gPending.current = window.setTimeout(() => (gPending.current = null), 900);
      } else if (e.key === "[") {
        e.preventDefault();
        toggle();
      } else if (e.key === "?") {
        e.preventDefault();
        setHelp(true);
      } else if (k === "c" && roles.teacher) {
        e.preventDefault();
        router.push("/admin/problems/new");
      } else if (e.key === "/") {
        e.preventDefault();
        setPalette(true);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [roles, router, toggle]);

  const openPalette = () => setPalette(true);

  return (
    <>
      {/* ---------- Desktop / tablet-landscape sidebar (≥1024) ---------- */}
      <aside
        className={cn(
          "sticky top-0 z-30 hidden h-dvh shrink-0 flex-col gap-3.5 border-r border-line bg-s1 py-3.5 transition-[width] duration-150 ease-out lg:flex",
          collapsed ? "w-[60px]" : "w-[60px] xl:w-[240px]"
        )}
        data-collapsed={collapsed || undefined}
      >
        <SidebarBody
          mode={collapsed ? "rail" : "auto"}
          roles={roles}
          user={user}
          logoutAction={logoutAction}
          onSearch={openPalette}
          onToggle={toggle}
          collapsed={collapsed}
        />
      </aside>

      {/* ---------- Mobile / tablet top bar (<1024) ---------- */}
      <header className="safe-t sticky top-0 z-30 border-b border-line bg-s1/95 backdrop-blur supports-[backdrop-filter]:bg-s1/85 lg:hidden">
        <div className="flex h-14 items-center gap-2 px-3 sm:px-4">
          <button
            type="button"
            className="btn g ic"
            onClick={() => setDrawer(true)}
            aria-label="Menyuni ochish"
            aria-expanded={drawer}
          >
            <Menu aria-hidden />
          </button>
          <Link href="/admin" className="flex min-w-0 items-center gap-2 no-underline!" aria-label="Bosh sahifa">
            <BrandMark size={24} />
            <span className="disp truncate text-[15px] tracking-[-0.01em] text-ink">Sadikov Kamal</span>
          </Link>
          <div className="ml-auto flex items-center gap-1">
            <button
              type="button"
              onClick={openPalette}
              className="btn sm hidden w-56 justify-start bg-bg text-ink3 sm:inline-flex"
            >
              <Search aria-hidden />
              Qidirish…
              <span className="kbd ml-auto">⌘K</span>
            </button>
            <button
              type="button"
              onClick={openPalette}
              className="btn g ic sm:hidden"
              aria-label="Qidirish"
            >
              <Search aria-hidden />
            </button>
            {roles.teacher && (
              <Link href="/admin/problems/new" className="btn p ic" aria-label="Yangi masala">
                <Plus aria-hidden />
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* ---------- Drawer (<1024) ---------- */}
      <DialogPrimitive.Root open={drawer} onOpenChange={setDrawer}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-[var(--g-scrim)] backdrop-blur-[6px] transition-opacity duration-200 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0 lg:hidden" />
          <DialogPrimitive.Popup
            aria-label="Menyu"
            className="safe-t fixed inset-y-0 left-0 z-50 flex w-[min(280px,86vw)] flex-col gap-3.5 border-r border-line2 bg-s1 py-3.5 shadow-[12px_0_40px_rgba(0,0,0,.45)] outline-none transition-transform duration-[240ms] ease-[cubic-bezier(.16,1,.3,1)] data-[ending-style]:-translate-x-full data-[starting-style]:-translate-x-full lg:hidden"
          >
            <DialogPrimitive.Title className="sr-only">Menyu</DialogPrimitive.Title>
            <DialogPrimitive.Close
              className="btn g ic sm absolute top-3.5 right-2.5"
              aria-label="Menyuni yopish"
            >
              <X aria-hidden />
            </DialogPrimitive.Close>
            <SidebarBody
              mode="full"
              roles={roles}
              user={user}
              logoutAction={logoutAction}
              onSearch={() => {
                setDrawer(false);
                openPalette();
              }}
              onNavigate={() => setDrawer(false)}
            />
          </DialogPrimitive.Popup>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      {/* ---------- Phone bottom tab-bar (≤640) ---------- */}
      <BottomTabs roles={roles} pathname={pathname} onMore={() => setDrawer(true)} />

      <CommandPalette open={palette} onOpenChange={setPalette} roles={roles} />
      <ShortcutsHelp open={help} onOpenChange={setHelp} />
    </>
  );
}

function SidebarBody({
  mode,
  roles,
  user,
  logoutAction,
  onSearch,
  onToggle,
  onNavigate,
  collapsed,
}: {
  mode: "full" | "rail" | "auto";
  roles: NavRoles;
  user: SidebarShellProps["user"];
  logoutAction: SidebarShellProps["logoutAction"];
  onSearch: () => void;
  onToggle?: () => void;
  onNavigate?: () => void;
  collapsed?: boolean;
}) {
  // Visible only when labels are visible.
  const wide = mode === "full" ? "flex" : mode === "rail" ? "hidden" : "hidden xl:flex";
  const narrow = mode === "full" ? "hidden" : mode === "rail" ? "flex" : "flex xl:hidden";

  return (
    <>
      {/* Brand row */}
      <div className={cn("flex h-8 items-center gap-2.5 px-4", mode !== "full" && "justify-center px-0", mode === "auto" && "xl:justify-start xl:px-4")}>
        <Link href="/admin" onClick={onNavigate} aria-label="Bosh sahifa" className="flex items-center gap-2.5 no-underline!">
          <BrandMark size={26} />
          <span className={cn("disp text-[15px] tracking-[-0.01em] text-ink", wide === "flex" ? "inline" : mode === "rail" ? "hidden" : "hidden xl:inline")}>
            Sadikov Kamal
          </span>
        </Link>
        {onToggle && (
          <button
            type="button"
            onClick={onToggle}
            className={cn("btn g ic sm ml-auto", wide)}
            aria-label="Sidebarni yig'ish"
            title="Sidebarni yig'ish ( [ )"
          >
            <PanelLeftClose aria-hidden />
          </button>
        )}
      </div>

      {/* Search + create */}
      <div className={cn("gap-1.5 px-2.5", wide)}>
        <button
          type="button"
          onClick={onSearch}
          className="btn sm flex-1 justify-start bg-bg text-ink3"
        >
          <Search aria-hidden />
          Qidirish…
          <span className="kbd ml-auto">⌘K</span>
        </button>
        {roles.teacher && (
          <Link
            href="/admin/problems/new"
            onClick={onNavigate}
            className="btn sm p ic"
            aria-label="Yangi masala (C)"
            title="Yangi masala (C)"
          >
            <Plus aria-hidden />
          </Link>
        )}
      </div>
      <div className={cn("flex-col items-center gap-1.5", narrow)}>
        {collapsed && onToggle && (
          <button type="button" onClick={onToggle} className="btn g ic sm" aria-label="Sidebarni ochish" title="Sidebarni ochish ( [ )">
            <PanelLeftOpen aria-hidden />
          </button>
        )}
        <button type="button" onClick={onSearch} className="btn g ic sm" aria-label="Qidirish (⌘K)" title="Qidirish (⌘K)">
          <Search aria-hidden />
        </button>
        {roles.teacher && (
          <Link href="/admin/problems/new" className="btn p ic sm" aria-label="Yangi masala (C)" title="Yangi masala (C)">
            <Plus aria-hidden />
          </Link>
        )}
      </div>

      <SidebarNav mode={mode} roles={roles} onNavigate={onNavigate} />

      {/* Account */}
      <div className={cn("mx-2.5 flex items-center gap-2.5 border-t border-line px-1.5 pt-2.5", mode !== "full" && "flex-col px-0", mode === "auto" && "xl:flex-row xl:px-1.5")}>
        <span className="av bg-acc-soft! text-acc-ink!" title={user.fullName} aria-hidden>
          {user.initials}
        </span>
        <div className={cn("min-w-0 flex-1 flex-col", wide)}>
          <p className="truncate text-[13px] font-medium text-ink">{user.fullName}</p>
          <p className="subtle truncate text-[11.5px]">{user.roleLabel}</p>
        </div>
        <ThemeToggle />
        <form action={logoutAction}>
          <button type="submit" aria-label="Chiqish" title="Chiqish" className="btn g ic sm">
            <LogOut aria-hidden />
          </button>
        </form>
      </div>
    </>
  );
}

function BottomTabs({
  roles,
  pathname,
  onMore,
}: {
  roles: NavRoles;
  pathname: string;
  onMore: () => void;
}) {
  const all = NAV_SECTIONS.flatMap((s) => (roles[s.role] ? s.items : []));
  const pick = (href: string) => all.find((i) => i.href === href);
  const tabs = (
    roles.teacher
      ? [pick("/admin"), pick("/admin/problems"), pick("/admin/submissions")]
      : [pick("/admin/platform"), pick("/admin/teachers"), pick("/admin/audit")]
  ).filter(Boolean) as NavItem[];
  const anyTab = tabs.some((t) => isActive(pathname, t));

  return (
    <nav
      aria-label="Tezkor bo'limlar"
      className="safe-b fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-line bg-s1/95 backdrop-blur supports-[backdrop-filter]:bg-s1/85 sm:hidden"
    >
      {tabs.map((t) => {
        const Icon = t.icon;
        const on = isActive(pathname, t);
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={on ? "page" : undefined}
            className={cn(
              "flex min-h-14 flex-col items-center justify-center gap-1 text-[10.5px] font-medium no-underline!",
              on ? "text-acc-ink shadow-[inset_0_2px_0_var(--g-acc)]" : "text-ink3"
            )}
          >
            <Icon className="size-5" aria-hidden strokeWidth={1.75} />
            {t.short ?? t.label}
          </Link>
        );
      })}
      <button
        type="button"
        onClick={onMore}
        className={cn(
          "flex min-h-14 flex-col items-center justify-center gap-1 text-[10.5px] font-medium",
          anyTab ? "text-ink3" : "text-acc-ink shadow-[inset_0_2px_0_var(--g-acc)]"
        )}
      >
        <MoreHorizontal className="size-5" aria-hidden strokeWidth={1.75} />
        Yana
      </button>
    </nav>
  );
}

const SHORTCUTS: [string, React.ReactNode][] = [
  ["Buyruqlar paneli", <><span className="kbd">⌘</span> <span className="kbd">K</span></>],
  ["Yangi masala", <span key="c" className="kbd">C</span>],
  [
    "Bo'limga o'tish",
    <>
      <span className="kbd">G</span> keyin <span className="kbd">H</span>/<span className="kbd">M</span>/
      <span className="kbd">T</span>/<span className="kbd">K</span>/<span className="kbd">B</span>
    </>,
  ],
  ["Qidiruv", <span key="s" className="kbd">/</span>],
  ["Sidebarni yig'ish", <span key="b" className="kbd">[</span>],
  ["Mavzu: qorong'i / kunduzgi", <><span className="kbd">⇧</span> <span className="kbd">⌘</span> <span className="kbd">L</span></>],
  ["Shu oyna", <span key="q" className="kbd">?</span>],
];

function ShortcutsHelp({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-[var(--g-scrim)] backdrop-blur-[6px] transition-opacity duration-200 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0" />
        <DialogPrimitive.Popup className="pane fixed top-1/2 left-1/2 z-50 w-[min(440px,calc(100vw-24px))] -translate-x-1/2 -translate-y-1/2 p-5 outline-none transition-[opacity,transform] duration-[180ms] data-[ending-style]:scale-[.97] data-[ending-style]:opacity-0 data-[starting-style]:scale-[.97] data-[starting-style]:opacity-0">
          <div className="mb-3 flex items-center justify-between">
            <DialogPrimitive.Title className="text-base font-semibold">Klaviatura yorliqlari</DialogPrimitive.Title>
            <DialogPrimitive.Close className="btn g ic sm" aria-label="Yopish">
              <X aria-hidden />
            </DialogPrimitive.Close>
          </div>
          <dl className="text-[13px]">
            {SHORTCUTS.map(([label, keys], i) => (
              <div
                key={i}
                className="flex items-center justify-between gap-4 border-b border-line py-2 last:border-0"
              >
                <dt className="muted">{label}</dt>
                <dd className="flex items-center gap-1 whitespace-nowrap">{keys}</dd>
              </div>
            ))}
          </dl>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
