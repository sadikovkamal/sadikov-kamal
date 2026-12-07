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

  return (
    <div className="min-h-dvh md:flex bg-background">
      <SidebarShell
        initialCollapsed={initialCollapsed}
        user={{ fullName: user.fullName, email: user.email, initials }}
        logoutAction={logoutAction}
        roles={{ admin: user.isAdmin, teacher: user.isTeacher || !!viewed }}
      />

      {/* Content area — fills remaining width, internal max-width per page.
          No overflow here: a scroll container would stop the view-as
          banner (and page-level sticky elements) from sticking. */}
      <main className="flex-1 min-w-0">
        {viewed && (
          <div
            role="status"
            className="sticky top-12 md:top-0 z-30 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b bg-amber-50 px-4 md:px-6 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100"
          >
            <span>
              <strong className="font-medium">{viewed.fullName}</strong>{" "}
              ma&apos;lumotlari — faqat ko&apos;rish rejimi
            </span>
            <form action={stopViewAsAction}>
              <button
                type="submit"
                className="rounded-md px-2 py-1 text-xs font-medium ring-1 ring-current/30 hover:bg-amber-100 dark:hover:bg-amber-900"
              >
                Ko&apos;rish rejimidan chiqish
              </button>
            </form>
          </div>
        )}
        <div className="mx-auto w-full max-w-screen-2xl px-4 py-5 md:px-6 md:py-6 lg:px-8 lg:py-8">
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
