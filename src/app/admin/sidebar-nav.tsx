"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  BookOpen,
  Library,
  GraduationCap,
  FolderTree,
  FilePlus,
  Wrench,
  Users,
  ListChecks,
  Contact,
  Layers,
  ClipboardCheck,
  Activity,
  ScrollText,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** When true, prefix-match so `/admin/problems/123` activates Masalalar. */
  prefix?: boolean;
}

export interface NavRoles {
  admin: boolean;
  teacher: boolean;
}

interface NavSection {
  label?: string;
  /** Which role sees the section. An admin+teacher account sees both. */
  role: keyof NavRoles;
  items: NavItem[];
}

const SECTIONS: NavSection[] = [
  {
    role: "teacher",
    items: [{ href: "/admin", label: "Dashboard", icon: LayoutDashboard }],
  },
  {
    role: "teacher",
    label: "Kontent",
    items: [
      { href: "/admin/problems", label: "Masalalar", icon: BookOpen, prefix: true },
      { href: "/admin/tests", label: "Testlar", icon: ListChecks, prefix: true },
      { href: "/admin/courses", label: "Kurslar", icon: Layers, prefix: true },
      { href: "/admin/students", label: "O'quvchilar", icon: Contact, prefix: true },
      { href: "/admin/submissions", label: "Topshiriqlar", icon: ClipboardCheck, prefix: true },
    ],
  },
  {
    role: "teacher",
    label: "Taksonomiya",
    items: [
      { href: "/admin/problems/new", label: "Masala yaratish", icon: FilePlus },
      { href: "/admin/topics", label: "Mavzular", icon: FolderTree, prefix: true },
      { href: "/admin/methods", label: "Metodlar", icon: Wrench, prefix: true },
      { href: "/admin/sources", label: "Manbalar", icon: Library, prefix: true },
      {
        href: "/admin/age-categories",
        label: "Yosh toifasi",
        icon: GraduationCap,
        prefix: true,
      },
    ],
  },
  {
    role: "admin",
    label: "Boshqaruv",
    items: [
      { href: "/admin/platform", label: "Platforma", icon: Activity },
      { href: "/admin/teachers", label: "O'qituvchilar", icon: Users, prefix: true },
      { href: "/admin/audit", label: "Audit jurnali", icon: ScrollText },
    ],
  },
];

const ALL_ITEMS = SECTIONS.flatMap((s) => s.items);

/** Most-specific match wins. If both `/admin/problems` (prefix) and
 *  `/admin/problems/new` (exact) match the pathname, only the longer
 *  href stays active so the nav doesn't double-highlight. */
function matches(pathname: string, item: NavItem): boolean {
  return item.prefix
    ? pathname === item.href || pathname.startsWith(`${item.href}/`)
    : pathname === item.href;
}

function isActive(pathname: string, item: NavItem): boolean {
  if (!matches(pathname, item)) return false;
  const longerMatch = ALL_ITEMS.some(
    (other) =>
      other !== item &&
      other.href.length > item.href.length &&
      matches(pathname, other)
  );
  return !longerMatch;
}

export function SidebarNav({
  collapsed = false,
  roles,
}: {
  collapsed?: boolean;
  roles: NavRoles;
}) {
  const pathname = usePathname();
  const sections = SECTIONS.filter((s) => roles[s.role]);

  return (
    <nav
      aria-label="Panel bo'limlari"
      className={cn(
        "flex flex-1 flex-col overflow-y-auto py-2",
        collapsed ? "gap-2 px-2" : "gap-4 px-3"
      )}
    >
      {sections.map((section, i) => (
        <div key={i} className="space-y-0.5">
          {section.label && !collapsed && (
            <p className="px-2.5 pb-1.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-muted-foreground/80">
              {section.label}
            </p>
          )}
          {section.label && collapsed && i > 0 && (
            <div className="mx-2 mb-1.5 h-px bg-sidebar-border" aria-hidden />
          )}
          {section.items.map((item) => {
            const Icon = item.icon;
            const active = isActive(pathname, item);

            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                title={collapsed ? item.label : undefined}
                className={cn(
                  "group relative flex items-center rounded-[10px] text-[13.5px] transition-all duration-150",
                  collapsed ? "mx-auto size-10 justify-center" : "h-9 gap-2.5 px-2.5",
                  active
                    ? "bg-sidebar-accent font-semibold text-sidebar-accent-foreground shadow-[0_1px_2px_rgb(22_27_46/0.08)] ring-1 ring-sidebar-border"
                    : "text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
                )}
              >
                {active && !collapsed && (
                  <span className="absolute -left-3 h-5 w-1 rounded-r-full bg-gold" aria-hidden />
                )}
                <Icon
                  className={cn(
                    "size-[17px] shrink-0 transition-colors",
                    active ? "text-gold" : "text-muted-foreground group-hover:text-sidebar-foreground"
                  )}
                  aria-hidden
                  strokeWidth={active ? 2.1 : 1.8}
                />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
