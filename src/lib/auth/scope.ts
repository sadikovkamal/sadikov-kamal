import "server-only";

import { cache } from "react";
import { and, eq, isNull } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { users, type User } from "@/db/schema";
import { getCurrentUser, homePathFor } from "./index";
import { READ_ONLY_DIGEST, READ_ONLY_MESSAGE } from "./read-only";

/**
 * Whose data the current request works on.
 *
 * Every teacher-owned query/mutation takes an explicit `ownerId`; pages
 * and actions get it from here, never from user input. Lib functions
 * stay request-free so smokes can call them directly.
 */
export interface OwnerScope {
  user: User;
  /** Teacher whose problems/taxonomy are read. */
  ownerId: string;
  /** True when the data isn't the user's own — writes are refused. */
  readOnly: boolean;
}

/**
 * Admin "view as" (read-only): an httpOnly cookie holding the viewed
 * teacher's id. Re-validated on every request — it only takes effect
 * for an admin and an existing, non-blocked teacher, so a stale or
 * forged value is simply ignored.
 */
export const VIEW_AS_COOKIE =
  process.env.NODE_ENV === "production"
    ? "__Host-sadikov_kamal_view_as"
    : "sadikov_kamal_view_as";

export interface ViewedTeacher {
  id: string;
  fullName: string;
  telegramId: number | null;
}

export const getViewedTeacher = cache(
  async (): Promise<ViewedTeacher | null> => {
    const user = await getCurrentUser();
    if (!user?.isAdmin) return null;
    const id = (await cookies()).get(VIEW_AS_COOKIE)?.value;
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return null;
    return findViewableTeacher(id);
  }
);

/** A teacher an admin may open in view mode, or null. */
export async function findViewableTeacher(
  id: string
): Promise<ViewedTeacher | null> {
  const [t] = await db
    .select({ id: users.id, fullName: users.fullName, telegramId: users.telegramId })
    .from(users)
    .where(and(eq(users.id, id), eq(users.isTeacher, true), isNull(users.disabledAt)))
    .limit(1);
  return t ?? null;
}

/**
 * Read scope for teacher pages, route handlers and read-only actions.
 * Redirects to /login (no session) or the user's home (not a teacher
 * and not viewing one).
 */
export const getOwnerScope = cache(async (): Promise<OwnerScope> => {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const viewed = await getViewedTeacher();
  if (viewed) return { user, ownerId: viewed.id, readOnly: true };
  if (!user.isTeacher) redirect(homePathFor(user));
  return { user, ownerId: user.id, readOnly: false };
});

function readOnlyError(): Error {
  return Object.assign(new Error(READ_ONLY_MESSAGE), { digest: READ_ONLY_DIGEST });
}

/**
 * Write scope for every mutating server action / route handler. Returns
 * the owner id to stamp on new rows and to narrow updates/deletes by.
 * Throws while view mode is active, so no write can go through it —
 * whatever the UI shows.
 */
export async function requireWriteOwner(): Promise<string> {
  const scope = await getOwnerScope();
  if (scope.readOnly) throw readOnlyError();
  return scope.ownerId;
}

/** Admin writes (teacher management) are refused in view mode too. */
export async function requireAdminWrite(): Promise<User> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!user.isAdmin) redirect(homePathFor(user));
  if (await getViewedTeacher()) throw readOnlyError();
  return user;
}
