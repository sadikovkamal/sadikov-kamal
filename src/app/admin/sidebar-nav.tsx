"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Home,
  Inbox,
  Sigma,
  ListChecks,
  Layers,
  Users,
  FolderTree,
  Lightbulb,
  BookOpen,
  GraduationCap,
  BarChart3,
  IdCard,
  History,
  FileUp,
  FileDown,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { EXPORT_ENABLED } from "@/lib/export/config"; // export (temporary)

export interface NavItem {
  href: string;
  label: string;
  /** Short label for the phone tab-bar. */
  short?: string;
  icon: LucideIcon;
  /** When true, prefix-match so `/admin/problems/123` activates Masalalar. */
  prefix?: boolean;
  /** Second key of the "G then …" shortcut. */
  goKey?: string;
  /** Extra role check on top of the section's (e.g. admin-only items in a teacher section). */
  visible?: (roles: NavRoles) => boolean;
}

export interface NavRoles {
  admin: boolean;
  teacher: boolean;
}

export interface NavSection {
  label?: string;
  /** Which role sees the section. An admin+teacher account sees both. */
  role: keyof NavRoles;
  items: NavItem[];
}

export const NAV_SECTIONS: NavSection[] = [
  {
    role: "teacher",
    items: [
      { href: "/admin", label: "Bosh sahifa", short: "Bosh", icon: Home, goKey: "H" },
      {
        href: "/admin/submissions",
        label: "Topshiriqlar",
        short: "Baholash",
        icon: Inbox,
        prefix: true,
        goKey: "B",
      },
    ],
  },
  {
    role: "teacher",
    label: "Kontent",
    items: [
      { href: "/admin/problems", label: "Masalalar", icon: Sigma, prefix: true, goKey: "M" },
      { href: "/admin/tests", label: "Testlar", icon: ListChecks, prefix: true, goKey: "T" },
      { href: "/admin/courses", label: "Kurslar", icon: Layers, prefix: true, goKey: "K" },
      { href: "/admin/students", label: "O'quvchilar", icon: Users, prefix: true, goKey: "O" },
      { href: "/admin/imports", label: "Importlar", icon: FileUp, prefix: true },
      // export (temporary) — see src/lib/export/config.ts
      ...(EXPORT_ENABLED
        ? [{ href: "/admin/export", label: "Eksport", icon: FileDown, prefix: true, visible: (r: NavRoles) => r.admin }]
        : []),
    ],
  },
  {
    role: "teacher",
    label: "Taksonomiya",
    items: [
      { href: "/admin/topics", label: "Mavzular", icon: FolderTree, prefix: true },
      { href: "/admin/methods", label: "Metodlar", icon: Lightbulb, prefix: true },
      { href: "/admin/sources", label: "Manbalar", icon: BookOpen, prefix: true },
      {
        href: "/admin/age-categories",
        label: "Yosh toifalari",
        icon: GraduationCap,
        prefix: true,
      },
    ],
  },
  {
    role: "admin",
    label: "Boshqaruv",
    items: [
      { href: "/admin/platform", label: "Platforma", icon: BarChart3, goKey: "P" },
      { href: "/admin/teachers", label: "O'qituvchilar", icon: IdCard, prefix: true },
      { href: "/admin/audit", label: "Audit jurnali", icon: History },
      // export (temporary): admins without a teacher section see it here.
      ...(EXPORT_ENABLED
        ? [{ href: "/admin/export", label: "Eksport", icon: FileDown, prefix: true, visible: (r: NavRoles) => !r.teacher }]
        : []),
    ],
  },
];

const ALL_ITEMS = NAV_SECTIONS.flatMap((s) => s.items);

export function visibleSections(roles: NavRoles): NavSection[] {
  return NAV_SECTIONS.filter((s) => roles[s.role]).map((s) => ({
    ...s,
    items: s.items.filter((i) => !i.visible || i.visible(roles)),
  }));
}

/** Most-specific match wins. */
function matches(pathname: string, item: NavItem): boolean {
  return item.prefix
    ? pathname === item.href || pathname.startsWith(`${item.href}/`)
    : pathname === item.href;
}

export function isActive(pathname: string, item: NavItem): boolean {
  if (!matches(pathname, item)) return false;
  const longerMatch = ALL_ITEMS.some(
    (other) =>
      other !== item &&
      other.href.length > item.href.length &&
      matches(pathname, other)
  );
  return !longerMatch;
}

/**
 * Sidebar navigation. `mode`:
 *  - "full"    — 240px sidebar / drawer: icon + label + section titles
 *  - "rail"    — 60px rail: icons only
 *  - "auto"    — rail on 1024–1279px, full from 1280px (pure CSS)
 */
export function SidebarNav({
  mode,
  roles,
  onNavigate,
}: {
  mode: "full" | "rail" | "auto";
  roles: NavRoles;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const sections = visibleSections(roles);
  // Classes that show only when the label is visible.
  const label =
    mode === "full" ? "" : mode === "rail" ? "hidden" : "hidden xl:inline";
  const titleCls =
    mode === "full" ? "block" : mode === "rail" ? "hidden" : "hidden xl:block";
  const sepCls =
    mode === "full" ? "hidden" : mode === "rail" ? "block" : "block xl:hidden";

  return (
    <nav aria-label="Asosiy" className="flex flex-1 flex-col gap-3.5 overflow-y-auto overscroll-contain px-2.5 pb-3">
      {sections.map((section, i) => (
        <div key={i} className="flex flex-col gap-px">
          {section.label && (
            <>
              <p className={cn("cap px-2.5 pt-1 pb-1.5 text-[10.5px]", titleCls)}>
                {section.label}
              </p>
              {i > 0 && (
                <div className={cn("mx-2 mb-1.5 h-px bg-line", sepCls)} aria-hidden />
              )}
            </>
          )}
          {section.items.map((item) => {
            const Icon = item.icon;
            const active = isActive(pathname, item);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                title={mode === "full" ? undefined : item.label}
                className={cn(
                  "flex h-9 items-center gap-2.5 rounded-[7px] px-2.5 text-[13.5px] no-underline! transition-[background,color] duration-[120ms] lg:h-8",
                  mode === "rail" && "justify-center px-0",
                  mode === "auto" && "justify-center px-0 xl:justify-start xl:px-2.5",
                  active
                    ? "bg-s3 font-medium text-ink shadow-[inset_0_0_0_1px_var(--g-line2)]"
                    : "text-ink2 hover:bg-s2 hover:text-ink"
                )}
              >
                <Icon
                  className={cn("size-4 shrink-0", active ? "text-acc-ink" : "text-ink3")}
                  aria-hidden
                  strokeWidth={1.75}
                />
                <span className={cn("flex-1 truncate", label)}>{item.label}</span>
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
