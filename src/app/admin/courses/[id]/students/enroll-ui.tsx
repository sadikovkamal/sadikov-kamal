"use client";

import { useState } from "react";
import { GraduationCap, Search, UserMinus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { enrollStudentsAction, removeMentorAction, unenrollStudentAction } from "../../_actions";
import { ErrorText, useAction } from "../../course-ui";
import { useConfirm } from "@/components/confirm-dialog";

function initials(name: string) {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? "")
      .join("") || "?"
  );
}

export function EnrollForm({
  courseId,
  students,
}: {
  courseId: string;
  students: { id: string; fullName: string }[];
}) {
  const [picked, setPicked] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const { error, isPending, run } = useAction();
  const toggle = (id: string) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const needle = q.trim().toLowerCase();
  const shown = needle ? students.filter((s) => s.fullName.toLowerCase().includes(needle)) : students;
  return (
    <form
      className="flex flex-col gap-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => enrollStudentsAction({ courseId, studentIds: picked }),
          () => setPicked([]),
          "O'quvchilar biriktirildi"
        );
      }}
    >
      {students.length > 6 && (
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink3"
            aria-hidden
          />
          <Input
            type="search"
            aria-label="O'quvchi qidirish"
            placeholder="Ism bo'yicha…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="pl-9 max-sm:h-11"
          />
        </div>
      )}
      <ul className="max-h-72 overflow-y-auto rounded-[10px] border border-line bg-bg" aria-label="Guruhdagi o'quvchilar">
        {shown.length === 0 && (
          <li className="px-3 py-5 text-center text-[13px] text-ink3">Hech kim topilmadi.</li>
        )}
        {shown.map((s) => {
          const on = picked.includes(s.id);
          return (
            <li key={s.id} className="border-b border-line last:border-b-0">
              <label
                className={cn(
                  "flex min-h-11 cursor-pointer items-center gap-2.5 px-3 py-1.5 text-[13.5px] text-ink transition-colors hover:bg-s2",
                  on && "bg-acc-soft hover:bg-acc-soft"
                )}
              >
                <input type="checkbox" className="size-4 shrink-0" checked={on} onChange={() => toggle(s.id)} />
                <span className="av size-6 text-[10px]" aria-hidden>
                  {initials(s.fullName)}
                </span>
                <span className="min-w-0 flex-1 truncate">{s.fullName}</span>
              </label>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" className="max-sm:h-11 max-sm:flex-1" disabled={isPending || picked.length === 0}>
          {picked.length > 0 ? `${picked.length} ta biriktirish` : "Biriktirish"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="max-sm:h-11"
          onClick={() => setPicked(picked.length === students.length ? [] : students.map((s) => s.id))}
        >
          {picked.length === students.length ? "Hech birini" : "Hammasini tanlash"}
        </Button>
      </div>
      <ErrorText error={error} />
    </form>
  );
}

export function UnenrollButton({
  courseId,
  studentId,
  name,
}: {
  courseId: string;
  studentId: string;
  name: string;
}) {
  const { error, isPending, run } = useAction();
  const { confirm, confirmDialog } = useConfirm();
  return (
    <>
      {error && (
        <span role="alert" className="text-[12px] text-err">
          {error}
        </span>
      )}
      <Button
        variant="ghost"
        size="sm"
        className="max-sm:size-11 max-sm:px-0"
        disabled={isPending}
        aria-label={`${name} — kursdan chiqarish`}
        onClick={async () => {
          const ok = await confirm({
            title: `${name} kursdan chiqarilsinmi?`,
            description: "Topshiriqlar tarixi saqlanadi.",
            confirmLabel: "Chiqarish",
          });
          if (ok) {
            run(
              () => unenrollStudentAction({ courseId, studentId }),
              null,
              "Kursdan chiqarildi"
            );
          }
        }}
      >
        <UserMinus data-icon="inline-start" />
        <span className="max-sm:sr-only">{isPending ? "Chiqarilmoqda…" : "Chiqarish"}</span>
      </Button>
      {confirmDialog}
    </>
  );
}

/** The student's mentor (sees the answers); the admin can take the right away. */
export function MentorChip({ courseId, studentId, name }: { courseId: string; studentId: string; name: string }) {
  const { error, isPending, run } = useAction();
  const { confirm, confirmDialog } = useConfirm();
  return (
    <span className="chip max-w-[220px] gap-1 pr-0.5" title={`Ustoz: ${name}`}>
      <GraduationCap className="size-3.5 shrink-0" aria-hidden />
      <span className="truncate">{error ?? name}</span>
      <button
        type="button"
        className="flex size-5 shrink-0 items-center justify-center rounded text-ink3 hover:text-err"
        aria-label={`${name}ni ustozlikdan olib tashlash`}
        disabled={isPending}
        onClick={async () => {
          const ok = await confirm({
            title: `${name} ustozlikdan olib tashlansinmi?`,
            description: "U javob va yechimlarni ko'rmay qoladi. O'quvchi boshqa ustozga havola yuborishi mumkin.",
            confirmLabel: "Olib tashlash",
          });
          if (ok) run(() => removeMentorAction({ courseId, studentId }), null, "Ustoz olib tashlandi");
        }}
      >
        <X className="size-3" aria-hidden />
      </button>
      {confirmDialog}
    </span>
  );
}
