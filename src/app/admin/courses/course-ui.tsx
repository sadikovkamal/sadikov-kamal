"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Archive, Copy, Download, Plus, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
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
import {
  addNodeAction,
  createCourseAction,
  deleteNodeAction,
  renameNodeAction,
  reorderAction,
  copyCourseAction,
  setCourseStatusAction,
  updateChapterAction,
} from "./_actions";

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
                Yaratilgach kurs quruvchisi ochiladi — kichik kurslar va qadamlarni o&apos;sha yerda
                qo&apos;shasiz.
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

type ContainerLevel = "chapter" | "stage" | "point";
type ParentLevel = "course" | ContainerLevel;

/** Rename form + delete button for a chapter / stage / point. */
export function NodeHeader({
  level,
  id,
  title,
  backHref,
}: {
  level: ContainerLevel;
  id: string;
  title: string;
  /** Where to go after deleting (the parent's panel). */
  backHref: string;
}) {
  const [value, setValue] = useState(title);
  const { error, isPending, run } = useAction();
  const { confirm, confirmDialog } = useConfirm();
  const router = useRouter();
  const dirty = value.trim() !== title;
  return (
    <div className="flex flex-col gap-2">
      <form
        className="flex flex-wrap gap-2 sm:flex-nowrap"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => renameNodeAction({ level, id, title: value }), null, "Saqlandi");
        }}
      >
        <Input
          aria-label="Nomi"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="disp h-11 text-[18px] tracking-[-0.02em] sm:h-10 sm:text-[18px]"
        />
        <Button
          type="submit"
          variant={dirty ? "default" : "outline"}
          className="h-11 flex-1 sm:h-10 sm:flex-none"
          disabled={isPending || !dirty}
        >
          Saqlash
        </Button>
        <Button
          type="button"
          variant="destructive"
          className="size-11 sm:size-10"
          aria-label="O'chirish"
          title="O'chirish"
          disabled={isPending}
          onClick={async () => {
            const ok = await confirm({
              title: `"${title}" o'chirilsinmi?`,
              description: "Uning ichidagi hamma narsa ham o'chiriladi.",
            });
            if (!ok) return;
            run(
              () => deleteNodeAction({ level, id }),
              () => router.push(backHref),
              "O'chirildi"
            );
          }}
        >
          <Trash2 />
        </Button>
      </form>
      {confirmDialog}
      <ErrorText error={error} />
    </div>
  );
}

export interface ChildItem {
  id: string;
  label: React.ReactNode;
  href: string;
  muted?: boolean;
  /** Extra controls on the row (e.g. "+" bank picker under a text step). */
  extra?: React.ReactNode;
}

/** Ordered children with up/down reordering (whole order sent at once). */
export function ChildrenList({
  parentLevel,
  parentId,
  items,
  empty,
}: {
  parentLevel: ParentLevel;
  parentId: string;
  items: ChildItem[];
  empty: string;
}) {
  const { error, isPending, run } = useAction();
  const ids = items.map((i) => i.id);
  function move(index: number, delta: -1 | 1) {
    const next = [...ids];
    [next[index], next[index + delta]] = [next[index + delta]!, next[index]!];
    run(() => reorderAction({ parentLevel, parentId, ids: next }));
  }
  if (items.length === 0)
    return (
      <p className="rounded-[10px] border border-dashed border-line2 px-4 py-6 text-center text-[13px] text-ink3">
        {empty}
      </p>
    );
  return (
    <div className="flex flex-col gap-2">
      <ol
        className={cn(
          "overflow-hidden rounded-[10px] border border-line bg-bg transition-opacity",
          isPending && "opacity-70"
        )}
        aria-busy={isPending || undefined}
      >
        {items.map((item, i) => (
          <li
            key={item.id}
            className="row-h flex min-h-11 items-center gap-1 border-b border-line py-1 pr-1 pl-3 text-[13.5px] last:border-b-0"
          >
            <span className="mono w-6 shrink-0 text-[12px] text-ink3 tabular-nums">{i + 1}</span>
            <Link
              href={item.href}
              className={cn(
                "flex min-h-9 min-w-0 flex-1 items-center truncate rounded-[6px] text-ink no-underline! hover:text-acc-ink",
                item.muted && "text-ink3 line-through"
              )}
            >
              <span className="truncate">{item.label}</span>
            </Link>
            {item.extra}
            <Button
              variant="ghost"
              size="icon-sm"
              className="max-sm:size-11"
              aria-label="Yuqoriga"
              disabled={isPending || i === 0}
              onClick={() => move(i, -1)}
            >
              <ArrowUp />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              className="max-sm:size-11"
              aria-label="Pastga"
              disabled={isPending || i === items.length - 1}
              onClick={() => move(i, 1)}
            >
              <ArrowDown />
            </Button>
          </li>
        ))}
      </ol>
      <ErrorText error={error} />
    </div>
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

/** Outcome + "extra chapter" switch of a chapter. */
export function ChapterMetaForm({ id, outcome, optional }: { id: string; outcome: string; optional: boolean }) {
  const [s, setS] = useState({ outcome, optional });
  const { error, isPending, run } = useAction();
  const dirty = s.outcome.trim() !== outcome || s.optional !== optional;
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => updateChapterAction({ id, ...s }), null, "Saqlandi");
      }}
    >
      <label className="lbl" htmlFor="chapter-outcome">
        Natija
        <Textarea
          id="chapter-outcome"
          rows={2}
          maxLength={1000}
          placeholder="Kichik kursni tugatgan o'quvchi nima qila oladi?"
          value={s.outcome}
          onChange={(e) => setS({ ...s, outcome: e.target.value })}
        />
      </label>
      <div className="flex items-start gap-3">
        <button
          type="button"
          role="switch"
          aria-checked={s.optional}
          aria-labelledby="chapter-optional"
          aria-describedby="chapter-optional-hint"
          className="switch mt-0.5 shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acc-ink"
          onClick={() => setS({ ...s, optional: !s.optional })}
        />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-[13.5px]">
          <span id="chapter-optional" className="font-medium text-ink">
            Qo&apos;shimcha kichik kurs
          </span>
          <span id="chapter-optional-hint" className="text-[12.5px] text-ink3">
            Kurs foiziga kirmaydi va keyingi kichik kurslarni to&apos;smaydi.
          </span>
        </span>
        <Button
          type="submit"
          variant={dirty ? "default" : "outline"}
          className="max-sm:h-11"
          disabled={isPending || !dirty}
        >
          Saqlash
        </Button>
      </div>
      <ErrorText error={error} />
    </form>
  );
}

/** "Kichik kurs / Mavzu / Bo'lak qo'shish" inline form. */
export function AddChildForm({
  level,
  parentId,
  label,
}: {
  level: ContainerLevel;
  parentId: string;
  label: string;
}) {
  const [title, setTitle] = useState("");
  const { error, isPending, run } = useAction();
  return (
    <form
      className="flex flex-col gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => addNodeAction({ level, parentId, title }), () => setTitle(""));
      }}
    >
      <div className="flex gap-2">
        <Input
          aria-label={label}
          placeholder={label}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="max-sm:h-11"
        />
        <Button type="submit" variant="outline" className="max-sm:h-11" disabled={isPending || !title.trim()}>
          <Plus data-icon="inline-start" />
          Qo&apos;shish
        </Button>
      </div>
      <ErrorText error={error} />
    </form>
  );
}
