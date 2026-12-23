"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { GraduationCap, House, Sigma, Trophy, UserRound } from "lucide-react";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/tg", label: "Bosh sahifa", icon: House },
  { href: "/tg/o", label: "Olimpiada", icon: Trophy },
  { href: "/tg/p", label: "Masalalar", icon: Sigma },
  { href: "/tg/courses", label: "Kurslar", icon: GraduationCap },
  { href: "/tg/profile", label: "Profil", icon: UserRound },
];

/**
 * The app's main sections, on their own screens only: a task or an exam in
 * progress keeps the whole height (and Telegram's button) to itself.
 */
export function TabBar() {
  const path = usePathname();
  const active = path === "/tg/ranking" ? "/tg/profile" : path;
  if (!TABS.some((t) => t.href === active)) return null;
  return (
    <nav
      aria-label="Bo'limlar"
      className="sticky bottom-0 z-20 mt-auto border-t border-line bg-s1/95 backdrop-blur-md"
    >
      <ul className="mx-auto grid w-full max-w-[560px] grid-cols-5 px-1">
        {TABS.map(({ href, label, icon: Icon }) => {
          const on = href === active;
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={on ? "page" : undefined}
                className={cn(
                  "flex h-[58px] flex-col items-center justify-center gap-1 rounded-[10px] text-[10.5px] font-medium no-underline! transition-colors",
                  on ? "text-acc-ink" : "text-ink3 hover:text-ink"
                )}
              >
                <span
                  className={cn(
                    "flex h-7 w-12 items-center justify-center rounded-full transition-colors",
                    on && "bg-acc-soft"
                  )}
                >
                  <Icon className="size-[19px]" strokeWidth={on ? 2.2 : 1.8} aria-hidden />
                </span>
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
