"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { VIEW_AS_COOKIE } from "@/lib/auth/scope";
import {
  getSessionCookie,
  clearSessionCookie,
  invalidateSession,
} from "@/lib/auth";

export async function logoutAction() {
  const token = await getSessionCookie();
  if (token) await invalidateSession(token);
  await clearSessionCookie();
  // Next login starts outside "view as" mode.
  (await cookies()).delete({
    name: VIEW_AS_COOKIE,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  });
  redirect("/login");
}
