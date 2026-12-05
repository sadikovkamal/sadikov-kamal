"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useTelegramBackButton } from "./telegram-provider";
import { LoadScreen, Message, useTgJson } from "./tg-load";
import { TeacherStudents } from "./teacher-students";
import { StudentCourses } from "./student-courses";

interface Me {
  firstName: string;
  teacher: boolean;
  student: boolean;
  /** Outcome of the invite link the app was opened with, if any. */
  invite?: "ok" | "invalid" | "expired" | "revoked" | "used_up";
}

type Role = "teacher" | "student";

const INVITE_ERRORS: Record<string, string> = {
  invalid: "Taklif havolasi noto'g'ri.",
  expired: "Taklif havolasining muddati tugagan.",
  revoked: "Taklif havolasi bekor qilingan.",
  used_up: "Taklif havolasidan foydalanish soni tugagan.",
};

// The role last used on this device. Only a UI shortcut: every /api/tg/*
// route re-checks the role on the server, and /me re-validates it below.
const ROLE_KEY = "tg:role";
const INVITE_SEEN_KEY = "tg:invite-seen";
const listeners = new Set<() => void>();

function readRole(): Role | null {
  try {
    const v = localStorage.getItem(ROLE_KEY);
    return v === "teacher" || v === "student" ? v : null;
  } catch {
    return null;
  }
}
function writeRole(role: Role | null) {
  try {
    if (role) localStorage.setItem(ROLE_KEY, role);
    else localStorage.removeItem(ROLE_KEY);
  } catch {
    // Storage can be unavailable (private mode): the choice lasts this visit.
  }
  listeners.forEach((l) => l());
}
function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => void listeners.delete(cb);
}

export default function TelegramHome() {
  const { state, reload } = useTgJson<Me>("/api/tg/me");
  // null on the server and during hydration, the stored value right after.
  const stored = useSyncExternalStore(subscribe, readRole, () => null);
  // Storage unavailable: remember the pick for this mount at least.
  const [picked, setPicked] = useState<Role | null>(null);
  const me = state.kind === "ok" ? state.data : null;
  const both = !!me && me.teacher && me.student;
  const remembered = stored ?? picked;

  // Once /me answers: drop a remembered role the account no longer has,
  // and remember the only role of a single-role account, so the next
  // launch renders its screen without waiting for /me.
  useEffect(() => {
    if (!me) return;
    const only: Role | null = me.teacher && !me.student ? "teacher" : me.student && !me.teacher ? "student" : null;
    if (only && stored !== only) writeRole(only);
    else if (stored && !me[stored]) writeRole(null);
  }, [me, stored]);

  const pick = (r: Role) => {
    setPicked(r);
    writeRole(r);
  };
  const backToChooser = useCallback(() => {
    setPicked(null);
    writeRole(null);
  }, []);

  const role: Role | null = me
    ? both
      ? remembered
      : me.teacher
        ? "teacher"
        : me.student
          ? "student"
          : null
    : // /me still loading: trust the remembered role, the lists load in parallel.
      state.kind === "loading"
      ? stored
      : null;
  useTelegramBackButton(both && role ? backToChooser : null);

  // "You joined the group" once per session, not on every return to this screen.
  const [inviteSeen] = useState(() => {
    try {
      return typeof window !== "undefined" && sessionStorage.getItem(INVITE_SEEN_KEY) === "1";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    if (me?.invite !== "ok") return;
    try {
      sessionStorage.setItem(INVITE_SEEN_KEY, "1");
    } catch {
      // optional
    }
  }, [me?.invite]);

  if (!role && !me) return <LoadScreen state={state} reload={reload} />;
  const inviteError = me?.invite && INVITE_ERRORS[me.invite];

  if (me && !me.teacher && !me.student) {
    return (
      <Message
        title="Siz hali ro'yxatda yo'qsiz"
        text={`${inviteError ?? ""} O'qituvchingizdan taklif havolasini so'rang va ilovani shu havola orqali oching.`.trim()}
      />
    );
  }
  if (!role) {
    return (
      <Message title={`Salom, ${me?.firstName ?? ""}!`} text="Qaysi rolda kirasiz?">
        <div className="flex w-full max-w-xs flex-col gap-2">
          {(["teacher", "student"] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => pick(r)}
              className="min-h-12 rounded-lg bg-primary px-4 py-3 text-primary-foreground"
            >
              {r === "teacher" ? "O'qituvchi" : "O'quvchi"}
            </button>
          ))}
        </div>
      </Message>
    );
  }
  if (role === "teacher") return <TeacherStudents />;
  return (
    <StudentCourses
      notice={
        inviteError || (me?.invite === "ok" && !inviteSeen ? "Siz o'qituvchi guruhiga qo'shildingiz." : undefined)
      }
    />
  );
}
