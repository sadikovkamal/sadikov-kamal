"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { enrollStudentsAction, unenrollStudentAction } from "../../_actions";
import { ErrorText, useAction } from "../../course-ui";
import { useConfirm } from "@/components/confirm-dialog";

export function EnrollForm({
  courseId,
  students,
}: {
  courseId: string;
  students: { id: string; fullName: string }[];
}) {
  const [picked, setPicked] = useState<string[]>([]);
  const { error, isPending, run } = useAction();
  const toggle = (id: string) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => enrollStudentsAction({ courseId, studentIds: picked }),
          () => setPicked([]),
          "O'quvchilar biriktirildi"
        );
      }}
    >
      <ul className="max-h-72 overflow-y-auto divide-y rounded-xl ring-1 ring-foreground/10 bg-card text-sm">
        {students.map((s) => (
          <li key={s.id}>
            <label className="flex items-center gap-2 px-3 py-1.5 cursor-pointer hover:bg-muted/50">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={picked.includes(s.id)}
                onChange={() => toggle(s.id)}
              />
              {s.fullName}
            </label>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={isPending || picked.length === 0}>
          {picked.length > 0 ? `${picked.length} ta biriktirish` : "Biriktirish"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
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
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      )}
      <Button
        variant="ghost"
        size="sm"
        disabled={isPending}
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
        {isPending ? "Chiqarilmoqda…" : "Chiqarish"}
      </Button>
      {confirmDialog}
    </>
  );
}
