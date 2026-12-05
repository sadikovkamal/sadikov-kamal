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
      className={cn(
        "flex-1 flex flex-col overflow-y-auto py-3",
        collapsed ? "gap-2 px-1.5" : "gap-4 px-2"
      )}
    >
      {sections.map((section, i) => (
        <div key={i} className="space-y-0.5">
          {section.label && !collapsed && (
            <p className="px-3 pb-1 text-[10px] uppercase tracking-wider text-muted-foreground font-medium">
              {section.label}
            </p>
          )}
          {/* Subtle separator between groups when collapsed */}
          {section.label && collapsed && i > 0 && (
            <div className="mx-2 mb-1 h-px bg-border" aria-hidden />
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
                  "flex items-center rounded-md text-[13px] transition-colors",
                  collapsed
                    ? "size-9 justify-center mx-auto"
                    : "gap-2.5 px-3 h-10 md:h-8",
                  active
                    ? "bg-[var(--accent-brand)]/10 text-[var(--accent-brand-strong)] font-medium"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                <Icon
                  className={cn(
                    "size-4 shrink-0",
                    active && "text-[var(--accent-brand)]"
                  )}
                  aria-hidden
                  strokeWidth={active ? 2 : 1.75}
                />
                {!collapsed && <span>{item.label}</span>}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
