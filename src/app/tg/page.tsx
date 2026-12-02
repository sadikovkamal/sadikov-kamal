"use client";

import { useCallback, useState } from "react";
import { useTelegramBackButton } from "./telegram-provider";
import { LoadScreen, Message, useTgJson } from "./tg-load";
import { TeacherStudents } from "./teacher-students";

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
        title="Siz hali ro'yxatda yo'qsiz"
        text={`${inviteError ?? ""} O'qituvchingizdan taklif havolasini so'rang va ilovani shu havola orqali oching.`.trim()}
      />
    );
  }
  if (!role) {
    return (
      <Message title={`Salom, ${me.firstName}!`} text="Qaysi rolda kirasiz?">
        <div className="flex w-full max-w-xs flex-col gap-2">
          {(["teacher", "student"] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setPicked(r)}
              className="rounded-lg bg-primary px-4 py-3 text-primary-foreground"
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
    <Message
      title={`Salom, ${me.firstName}!`}
      text={
        inviteError ??
        (me.invite === "ok"
          ? "Siz o'qituvchi guruhiga qo'shildingiz. Kurslaringiz tez orada shu yerda paydo bo'ladi."
          : "Kurslaringiz tez orada shu yerda paydo bo'ladi.")
      }
    />
  );
}
