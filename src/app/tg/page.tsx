"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronRight, PenLine, Sigma } from "lucide-react";
import { LogoMark } from "@/components/brand/logo";
import { haptic, useTelegramBackButton } from "./telegram-provider";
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

const ROLE_KEY = "tg-role";

const INVITE_ERRORS: Record<string, string> = {
  invalid: "Taklif havolasi noto'g'ri.",
  expired: "Taklif havolasining muddati tugagan.",
  revoked: "Taklif havolasi bekor qilingan.",
  used_up: "Taklif havolasidan foydalanish soni tugagan.",
};

const ROLES: { role: Role; title: string; text: string; icon: typeof Sigma; tone: string }[] = [
  {
    role: "teacher",
    title: "O'qituvchi",
    text: "Yechimlarni baholash, o'quvchilar",
    icon: PenLine,
    tone: "bg-accent-brand-soft text-accent-brand",
  },
  {
    role: "student",
    title: "O'quvchi",
    text: "Kurslar, testlar, baholar",
    icon: Sigma,
    tone: "bg-gold-soft text-gold-strong",
  },
];

export default function TelegramHome() {
  const { state, reload } = useTgJson<Me>("/api/tg/me");
  // Only a UI choice: every /api/tg/* route re-checks the role on the server.
  const [picked, setPicked] = useState<Role | null>(null);
  const [remember, setRemember] = useState(true);
  const both = state.kind === "ok" && state.data.teacher && state.data.student;

  // Restore a remembered role for dual-role accounts.
  useEffect(() => {
    if (!both) return;
    try {
      const saved = localStorage.getItem(ROLE_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (saved === "teacher" || saved === "student") setPicked(saved);
    } catch {
      /* storage unavailable */
    }
  }, [both]);

  const backToChooser = useCallback(() => {
    try {
      localStorage.removeItem(ROLE_KEY);
    } catch {
      /* ignore */
    }
    setPicked(null);
  }, []);
  useTelegramBackButton(both && picked ? backToChooser : null);

  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} />;
  const me = state.data;
  const inviteError = me.invite && INVITE_ERRORS[me.invite];

  const role: Role | null = both ? picked : me.teacher ? "teacher" : me.student ? "student" : null;

  if (!me.teacher && !me.student) {
    return (
      <Message
        glyph="?"
        title="Siz hali ro'yxatda yo'qsiz"
        text={`${inviteError ?? ""} O'qituvchingizdan taklif havolasini so'rang va ilovani shu havola orqali oching.`.trim()}
      />
    );
  }
  if (!role) {
    const choose = (r: Role) => {
      haptic("tap");
      if (remember) {
        try {
          localStorage.setItem(ROLE_KEY, r);
        } catch {
          /* ignore */
        }
      }
      setPicked(r);
    };
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-6 p-6 text-center">
        <LogoMark className="animate-rise size-20" />
        <div className="animate-rise space-y-1" style={{ "--i": 1 } as React.CSSProperties}>
          <h1 className="font-display text-4xl">Salom, {me.firstName}!</h1>
          <p className="text-muted-foreground">Qaysi rolda kirasiz?</p>
        </div>
        <div className="flex w-full flex-col gap-3">
          {ROLES.map(({ role: r, title, text, icon: Icon, tone }, i) => (
            <button
              key={r}
              type="button"
              onClick={() => choose(r)}
              className="surface-card animate-rise flex items-center gap-4 p-4 text-left transition-all active:scale-[0.98]"
              style={{ "--i": i + 2 } as React.CSSProperties}
            >
              <span className={`inline-flex size-12 items-center justify-center rounded-xl ${tone}`}>
                <Icon className="size-5" aria-hidden />
              </span>
              <span className="flex-1">
                <span className="block font-semibold">{title}</span>
                <span className="block text-sm text-muted-foreground">{text}</span>
              </span>
              <ChevronRight className="size-5 text-muted-foreground" aria-hidden />
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
            className="size-4 accent-[var(--primary)]"
          />
          Tanlovni eslab qolish
        </label>
      </main>
    );
  }
  if (role === "teacher") return <TeacherStudents />;
  return (
    <StudentCourses
      firstName={me.firstName}
      notice={inviteError ?? (me.invite === "ok" ? "Siz o'qituvchi guruhiga qo'shildingiz." : undefined)}
      noticeTone={inviteError ? "danger" : "success"}
    />
  );
}
