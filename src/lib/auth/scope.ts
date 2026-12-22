import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";
import type { User } from "@/db/schema";
import { getCurrentUser } from "./index";

/**
 * Whose data the current request works on: always the platform's one
 * admin. Lib queries/mutations still take an explicit `ownerId`; pages and
 * actions get it from here, never from user input, and lib functions stay
 * request-free so smokes can call them directly.
 */
export interface OwnerScope {
  user: User;
  ownerId: string;
}

/** Redirects to /login without an admin session. */
export const getOwnerScope = cache(async (): Promise<OwnerScope> => {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  // Only the admin account is active; anything else has no panel.
  if (!user.isAdmin) redirect("/");
  return { user, ownerId: user.id };
});

/** Owner id for every mutating server action / route handler. */
export async function requireWriteOwner(): Promise<string> {
  return (await getOwnerScope()).ownerId;
}
