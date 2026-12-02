import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";
import type { User } from "@/db/schema";
import { getCurrentUser, homePathFor } from "./index";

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
 * Read scope for teacher pages, route handlers and read-only actions.
 * Redirects to /login (no session) or the user's home (not a teacher).
 */
export const getOwnerScope = cache(async (): Promise<OwnerScope> => {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!user.isTeacher) redirect(homePathFor(user));
  return { user, ownerId: user.id, readOnly: false };
});

export const READ_ONLY_MESSAGE = "Ko'rish rejimida o'zgartirish mumkin emas";

/**
 * Write scope for every mutating server action / route handler. Returns
 * the owner id to stamp on new rows and to narrow updates/deletes by.
 * Throws when the scope is read-only, so a forged or stale form can't
 * write through it.
 */
export async function requireWriteOwner(): Promise<string> {
  const scope = await getOwnerScope();
  if (scope.readOnly) throw new Error(READ_ONLY_MESSAGE);
  return scope.ownerId;
}
