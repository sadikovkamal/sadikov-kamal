import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getViewedTeacher } from "@/lib/auth/scope";
import { stopViewAsAction } from "./teachers/_actions";
import { logoutAction } from "./_actions/logout";
import { SidebarShell } from "./sidebar-shell";
import { Toaster } from "@/components/toast";

const SIDEBAR_COOKIE = "sidebar:collapsed";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  // Pages under /admin check their own role (requireRole / scope); the
  // shell only needs *some* panel role.
  if (!user.isAdmin && !user.isTeacher) redirect("/");
  // Admin read-only "view as": teacher pages show that teacher's data.
  const viewed = await getViewedTeacher();
  const initials = initialsOf(user.fullName);
  const cookieStore = await cookies();
  const initialCollapsed = cookieStore.get(SIDEBAR_COOKIE)?.value === "1";

  const roleLabel = [user.isTeacher && "O'qituvchi", user.isAdmin && "Admin"]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="min-h-dvh bg-bg text-ink lg:flex">
      <SidebarShell
        initialCollapsed={initialCollapsed}
        user={{ fullName: user.fullName, email: user.email, initials, roleLabel }}
        logoutAction={logoutAction}
        roles={{ admin: user.isAdmin, teacher: user.isTeacher || !!viewed }}
      />

      {/* Content area — fills remaining width; max 1200–1440 per page. */}
      <main className="min-w-0 flex-1 pb-[calc(56px+env(safe-area-inset-bottom))] sm:pb-0">
        {viewed && (
          <div
            role="status"
            className="sticky top-14 z-20 flex flex-wrap items-center justify-between gap-2 border-b border-line bg-info-soft px-4 py-2 text-[13px] text-ink sm:px-6 lg:top-0"
          >
            <span className="flex items-center gap-2">
              <span className="dot text-info" aria-hidden />
              <span>
                <strong className="font-medium">{viewed.fullName}</strong>{" "}
                <span className="muted">ma&apos;lumotlari — faqat ko&apos;rish rejimi</span>
              </span>
            </span>
            <form action={stopViewAsAction}>
              <button type="submit" className="btn sm">
                Ko&apos;rish rejimidan chiqish
              </button>
            </form>
          </div>
        )}
        <div className="mx-auto w-full max-w-[1440px] px-4 py-5 sm:px-6 sm:py-6 lg:px-8 lg:py-8">
          {children}
        </div>
      </main>
      <Toaster />
    </div>
  );
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0]?.toUpperCase() ?? "").join("") || "A";
}
