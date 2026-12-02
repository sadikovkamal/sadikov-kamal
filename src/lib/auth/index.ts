import { redirect } from "next/navigation";
import { cache } from "react";
import type { User } from "@/db/schema";
import { getSessionCookie } from "./cookies";
import { validateSessionToken } from "./sessions";

/**
 * Get the current logged-in user, or null.
 *
 * Cached per-request via React.cache so multiple calls in the same render
 * pass de-duplicate to one DB lookup.
 *
 * Session renewal: `validateSessionToken` extends the DB row when the
 * session crosses its halfway mark. We deliberately do NOT refresh the
 * browser cookie here, because Next.js 16 forbids `cookies().set()` from
 * inside a Server Component render (it throws "Cookies can only be
 * modified in a Server Action or a Route Handler"). The cookie keeps its
 * original expiry; the DB row will live longer, but the user re-logs in
 * once the cookie expires. For 30-day sessions that's an acceptable drift.
 *
 * If we ever need true sliding cookies, do the refresh either:
 *   (a) inside a small dedicated server action wired to every page, or
 *   (b) in `proxy.ts` middleware, which can write to the response.
 */
export const getCurrentUser = cache(async (): Promise<User | null> => {
  const token = await getSessionCookie();
  if (!token) return null;
  // Returns null for a blocked (`disabled_at`) account too.
  const result = await validateSessionToken(token);
  return result?.user ?? null;
});

export type Role = "admin" | "teacher";

export function hasRole(user: User, role: Role): boolean {
  return role === "admin" ? user.isAdmin : user.isTeacher;
}

/** Where a logged-in user lands when a page isn't theirs. */
export function homePathFor(user: User): string {
  if (user.isTeacher) return "/admin";
  if (user.isAdmin) return "/admin/teachers";
  return "/";
}

/**
 * Use in role-gated server components, actions and route handlers.
 * Redirects to /login if no user, or to the user's home if they lack
 * the role. Teacher-data pages go through `@/lib/auth/scope` instead,
 * which also handles the admin's read-only "view as" mode.
 */
export async function requireRole(role: Role): Promise<User> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!hasRole(user, role)) redirect(homePathFor(user));
  return user;
}

export * from "./cookies";
export * from "./sessions";
export * from "./tokens";
export * from "./rate-limit";
