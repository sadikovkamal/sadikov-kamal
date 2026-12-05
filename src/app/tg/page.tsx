"use client";

import { useCallback, useState } from "react";
import { ChevronRight, PenLine, Sigma, UserPlus } from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { useTelegramBackButton } from "./telegram-provider";
import { LoadScreen, Message, useTgJson } from "./tg-load";
import { TeacherStudents } from "./teacher-students";
import { StudentCourses } from "./student-courses";
import { Screen } from "./tg-ui";

interface Me {
  firstName: string;
  teacher: boolean;
  student: boolean;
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

export default function TelegramHome() {
  const { state, reload } = useTgJson<Me>("/api/tg/me");
  // Only a UI choice: every /api/tg/* route re-checks the role on the server.
  const [picked, setPicked] = useState<Role | null>(null);
  const both = state.kind === "ok" && state.data.teacher && state.data.student;
  const backToChooser = useCallback(() => setPicked(null), []);
  useTelegramBackButton(both && picked ? backToChooser : null);

  if (state.kind !== "ok") return <LoadScreen state={state} reload={reload} />;
  const me = state.data;
  const inviteError = me.invite && INVITE_ERRORS[me.invite];

  const role: Role | null = both ? picked : me.teacher ? "teacher" : me.student ? "student" : null;

  if (!me.teacher && !me.student) {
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
          <h1 className="disp text-[28px] leading-tight text-ink">Salom, {me.firstName}!</h1>
          <p className="muted">Qaysi rolda kirasiz?</p>
        </div>
        {ROLES.map((r, i) => (
          <button
            key={r.role}
            type="button"
            onClick={() => setPicked(r.role)}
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
      firstName={me.firstName}
      notice={
        inviteError
          ? { tone: "err", text: inviteError }
          : me.invite === "ok"
            ? { tone: "ok", text: "Siz o'qituvchi guruhiga qo'shildingiz." }
            : undefined
      }
    />
  );
}
