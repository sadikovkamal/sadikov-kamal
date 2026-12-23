"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Archive, Copy, Download, Plus, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAction } from "@/components/use-action";
import { useConfirm } from "@/components/confirm-dialog";
import { StatusChip, type Tone } from "@/components/grafit";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { copyCourseAction, createCourseAction, renameCourseAction, setCourseStatusAction } from "./_actions";

export { useAction };

export function ErrorText({ error }: { error: string | null }) {
  return error ? (
    <p role="alert" className="flex items-center gap-1.5 text-[13px] text-err">
      <span className="dot" aria-hidden />
      {error}
    </p>
  ) : null;
}

const STATUS: Record<"draft" | "published" | "archived", { label: string; tone: Tone }> = {
  draft: { label: "Qoralama", tone: "neutral" },
  published: { label: "Nashr etilgan", tone: "ok" },
  archived: { label: "Arxiv", tone: "warn" },
};

export function StatusBadge({ status }: { status: keyof typeof STATUS }) {
  return <StatusChip tone={STATUS[status].tone}>{STATUS[status].label}</StatusChip>;
}

export function NewCourseButton() {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const { error, isPending, run } = useAction();
  return (
    <>
      <Button onClick={() => setOpen(true)} className="max-sm:h-11 max-sm:flex-1">
        <Plus data-icon="inline-start" />
        Yangi kurs
      </Button>
      {open && (
        <Dialog open onOpenChange={(o) => !o && setOpen(false)}>
          <DialogContent className="sm:max-w-[480px]">
            <DialogHeader>
              <DialogTitle>Yangi kurs</DialogTitle>
              <DialogDescription>
                Nomini yozing — kurs sahifasi ochiladi va shu yerning o&apos;zida yozishda davom etasiz.
              </DialogDescription>
            </DialogHeader>
            <form
              id="course-form"
              className="flex flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                // Redirects to the editor on success.
                run(() => createCourseAction(title));
              }}
            >
              <label className="lbl" htmlFor="course-title">
                Nomi
              </label>
              <Input
                id="course-title"
                aria-label="Kurs nomi"
                placeholder="Masalan: Kombinatorika — boshlang'ich"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="max-sm:h-11"
                autoFocus
              />
              <ErrorText error={error} />
            </form>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)} disabled={isPending}>
                Bekor qilish
              </Button>
              <Button type="submit" form="course-form" disabled={isPending || !title.trim()}>
                {isPending ? "Yaratilmoqda…" : "Yaratish va ochish"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

/** Publish / back to draft / archive buttons in the course header. */
export function StatusActions({
  courseId,
  status,
}: {
  courseId: string;
  status: keyof typeof STATUS;
}) {
  const { error, isPending, run } = useAction();
  const { confirm, confirmDialog } = useConfirm();
  const set = (next: keyof typeof STATUS) =>
    run(
      () => setCourseStatusAction({ courseId, status: next }),
      null,
      `Kurs holati: ${STATUS[next].label}`
    );
  const touch = "max-sm:h-11 max-sm:px-3.5";
  return (
    <div className="flex w-full flex-wrap items-center gap-1.5 sm:w-auto sm:justify-end">
      {error && (
        <span role="alert" className="basis-full text-[12.5px] text-err sm:basis-auto">
          {error}
        </span>
      )}
      {status !== "archived" && (
        <Button
          size="sm"
          variant="ghost"
          className={touch}
          disabled={isPending}
          onClick={async () => {
            const ok = await confirm({
              title: "Kurs arxivlansinmi?",
              description: "O'quvchilar uni ko'rmay qoladi.",
              confirmLabel: "Arxivlash",
            });
            if (ok) set("archived");
          }}
        >
          <Archive data-icon="inline-start" />
          Arxivlash
        </Button>
      )}
      {confirmDialog}
      <Button
        size="sm"
        variant="outline"
        className={touch}
        disabled={isPending}
        title="Tuzilma va sozlamalar nusxalanadi; o'quvchilar va muddatlar nusxalanmaydi"
        onClick={() => run(() => copyCourseAction(courseId), null, "Nusxa olindi")}
      >
        <Copy data-icon="inline-start" />
        Nusxa olish
      </Button>
      <a
        href={`/api/admin/courses/${courseId}/export`}
        download
        className={cn("btn sm", touch)}
        title="Kurs import formatida, rasmlari bilan (yashirilgan qadamlarsiz)"
      >
        <Download aria-hidden />
        ZIP yuklab olish
      </a>
      {status === "published" ? (
        <Button size="sm" variant="outline" className={touch} disabled={isPending} onClick={() => set("draft")}>
          <Undo2 data-icon="inline-start" />
          Qoralamaga qaytarish
        </Button>
      ) : (
        <Button size="sm" className={cn(touch, "max-sm:flex-1")} disabled={isPending} onClick={() => set("published")}>
          Nashr etish
        </Button>
      )}
    </div>
  );
}

/** The course's name in the header: click and type. */
export function CourseTitle({ courseId, title }: { courseId: string; title: string }) {
  const [value, setValue] = useState(title);
  const { error, run } = useAction();
  const save = () => {
    const next = value.trim();
    if (!next) setValue(title);
    else if (next !== title) run(() => renameCourseAction({ courseId, title: next }), null, "Saqlandi");
  };
  return (
    <>
      <textarea
        aria-label="Kurs nomi"
        title="Nomini o'zgartirish"
        rows={1}
        maxLength={200}
        value={value}
        spellCheck={false}
        onChange={(e) => setValue(e.target.value.replace(/\s*\n\s*/g, " "))}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            e.currentTarget.blur();
          } else if (e.key === "Escape") setValue(title);
        }}
        className="-mx-1.5 field-sizing-content block w-[calc(100%+12px)] resize-none rounded-[8px] bg-transparent px-1.5 text-inherit outline-none hover:bg-s2 focus:bg-s2"
      />
      <ErrorText error={error} />
    </>
  );
}

/** Editor / settings / students / preview tabs under the course header. */
export function CourseTabs({ courseId }: { courseId: string }) {
  const pathname = usePathname();
  const base = `/admin/courses/${courseId}`;
  const tabs = [
    { href: base, label: "Tuzilma" },
    { href: `${base}/settings`, label: "Sozlamalar" },
    { href: `${base}/students`, label: "O'quvchilar" },
    { href: `${base}/gradebook`, label: "Jurnal" },
    { href: `${base}/preview`, label: "O'quvchi ko'zi bilan" },
  ];
  return (
    <div className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
      <nav aria-label="Kurs bo'limlari" className="seg max-w-none overflow-visible">
        {tabs.map((t) => {
          const active = pathname === t.href;
          return (
            <Link
              key={t.href}
              href={t.href}
              aria-current={active ? "page" : undefined}
              className="max-sm:h-10! max-sm:px-3.5!"
            >
              {t.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
