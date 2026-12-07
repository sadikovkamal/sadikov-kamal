"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { ChevronRight, PenLine, Sigma, UserPlus } from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { useTelegramBackButton } from "./telegram-provider";
import { LoadScreen, Message, useTgJson } from "./tg-load";
import { TeacherStudents } from "./teacher-students";
import { StudentCourses } from "./student-courses";
import { StudentRequests, type StudentRequest } from "./student-requests";
import { Screen } from "./tg-ui";

interface Me {
  firstName: string;
  teacher: boolean;
  student: boolean;
  /** Teachers asking to add this account by ID; answered before anything else. */
  requests?: StudentRequest[];
  /** Outcome of the invite link the app was opened with, if any. */
  invite?: "ok" | "invalid" | "expired" | "revoked" | "used_up";
}

type Role = "teacher" | "student";

const ROLES: { role: Role; title: string; hint: string; icon: React.ReactNode }[] = [
  { role: "teacher", title: "O'qituvchi", hint: "Yechimlarni baholash, o'quvchilar", icon: <PenLine /> },
  { role: "student", title: "O'quvchi", hint: "Kurslar, testlar, baholar", icon: <Sigma /> },
];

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

  if (me?.requests && me.requests.length > 0) {
    return <StudentRequests requests={me.requests} onDone={reload} />;
  }

  if (me && !me.teacher && !me.student) {
    return (
      <Message
        icon={<UserPlus />}
        title="Siz hali ro'yxatda yo'qsiz"
        text={`${inviteError ?? ""} O'qituvchingizdan taklif havolasini so'rang va ilovani shu havola orqali oching.`.trim()}
      />
    );
  }
  if (!role) {
    return (
      <Screen className="justify-center gap-4 px-5 py-10">
        <BrandMark size={64} className="rise self-center" />
        <div className="rise d1 flex flex-col gap-1.5 text-center">
          <h1 className="disp text-[28px] leading-tight text-ink">Salom, {me?.firstName ?? ""}!</h1>
          <p className="muted">Qaysi rolda kirasiz?</p>
        </div>
        {ROLES.map((r, i) => (
          <button
            key={r.role}
            type="button"
            onClick={() => pick(r.role)}
            className={`card lift rise ${i ? "d3" : "d2"} flex min-h-[72px] items-center gap-3.5 p-4 text-left text-ink`}
          >
            <span
              className={`chip ${r.role === "teacher" ? "a" : ""} size-10 justify-center p-0 [&_svg]:size-[18px]`}
              aria-hidden
            >
              {r.icon}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[14px] font-semibold">{r.title}</span>
              <span className="subtle block text-[12.5px]">{r.hint}</span>
            </span>
            <ChevronRight className="size-4 text-ink3" aria-hidden />
          </button>
        ))}
      </Screen>
    );
  }
  if (role === "teacher") return <TeacherStudents />;
  return (
    <StudentCourses
      firstName={me?.firstName}
      notice={
        inviteError
          ? { tone: "err", text: inviteError }
          : me?.invite === "ok" && !inviteSeen
            ? { tone: "ok", text: "Siz o'qituvchi guruhiga qo'shildingiz." }
            : undefined
      }
    />
  );
}
