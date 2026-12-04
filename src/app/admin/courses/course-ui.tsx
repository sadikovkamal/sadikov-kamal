"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/confirm-dialog";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  addNodeAction,
  createCourseAction,
  deleteNodeAction,
  renameNodeAction,
  reorderAction,
  copyCourseAction,
  setCourseStatusAction,
  type ActionResult,
} from "./_actions";

/** Run an action; keep the error visible, else call onDone. */
export function useAction() {
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  function run(fn: () => Promise<ActionResult>, onDone?: () => void) {
    setError(null);
    startTransition(async () => {
      const res = await fn();
      if ("error" in res) setError(res.error);
      else onDone?.();
    });
  }
  return { error, isPending, run };
}

export function ErrorText({ error }: { error: string | null }) {
  return error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null;
}

const STATUS = {
  draft: { label: "Qoralama", variant: "outline" },
  published: { label: "Nashr etilgan", variant: "default" },
  archived: { label: "Arxiv", variant: "secondary" },
} as const;

export function StatusBadge({ status }: { status: keyof typeof STATUS }) {
  return <Badge variant={STATUS[status].variant}>{STATUS[status].label}</Badge>;
}

export function NewCourseButton() {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const { error, isPending, run } = useAction();
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <Plus data-icon="inline-start" />
        Yangi kurs
      </Button>
      {open && (
        <Dialog open onOpenChange={(o) => !o && setOpen(false)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Yangi kurs</DialogTitle>
            </DialogHeader>
            <form
              id="course-form"
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                // Redirects to the editor on success.
                run(() => createCourseAction(title));
              }}
            >
              <Input
                aria-label="Kurs nomi"
                placeholder="Kurs nomi"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                autoFocus
              />
              <ErrorText error={error} />
            </form>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)} disabled={isPending}>
                Bekor qilish
              </Button>
              <Button type="submit" form="course-form" disabled={isPending || !title.trim()}>
                {isPending ? "Yaratilmoqda…" : "Yaratish"}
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
  const set = (next: keyof typeof STATUS) => run(() => setCourseStatusAction({ courseId, status: next }));
  const [confirmDialog, ask] = useConfirm();
  return (
    <div className="flex items-center gap-2">
      {confirmDialog}
      {error && <span className="text-xs text-destructive">{error}</span>}
      {status !== "published" && (
        <Button size="sm" disabled={isPending} onClick={() => set("published")}>
          Nashr etish
        </Button>
      )}
      {status === "published" && (
        <Button size="sm" variant="outline" disabled={isPending} onClick={() => set("draft")}>
          Qoralamaga qaytarish
        </Button>
      )}
      <Button
        size="sm"
        variant="ghost"
        disabled={isPending}
        title="Tuzilma va sozlamalar nusxalanadi; o'quvchilar va muddatlar nusxalanmaydi"
        onClick={() => run(() => copyCourseAction(courseId))}
      >
        Nusxa olish
      </Button>
      {status !== "archived" && (
        <Button
          size="sm"
          variant="ghost"
          disabled={isPending}
          onClick={async () => {
            const ok = await ask({
              title: "Kurs arxivlansinmi?",
              description: "O'quvchilar uni ko'rmay qoladi. Baholar va yechimlar saqlanadi, istalgan vaqt qayta nashr etish mumkin.",
              confirmLabel: "Arxivlash",
              tone: "warning",
            });
            if (ok) set("archived");
          }}
        >
          Arxivlash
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
  const [confirmDialog, ask] = useConfirm();
  const router = useRouter();
  return (
    <div className="space-y-2">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => renameNodeAction({ level, id, title: value }));
        }}
      >
        <Input aria-label="Nomi" value={value} onChange={(e) => setValue(e.target.value)} />
        <Button type="submit" variant="outline" disabled={isPending || value.trim() === title}>
          Saqlash
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={isPending}
          onClick={async () => {
            const ok = await ask({
              title: `"${title}" o'chirilsinmi?`,
              description: "Uning ichidagi hamma narsa ham o'chiriladi. Topshiriq yuborilgan steplar faqat yashiriladi.",
              confirmLabel: "O'chirish",
            });
            if (ok) run(() => deleteNodeAction({ level, id }), () => router.push(backHref));
          }}
        >
          O&apos;chirish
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
  if (items.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <div className="space-y-1">
      <ol className="divide-y rounded-lg ring-1 ring-foreground/10">
        {items.map((item, i) => (
          <li key={item.id} className="flex items-center gap-2 px-2 py-1.5 text-sm">
            <span className="w-6 text-right text-xs tabular-nums text-muted-foreground">{i + 1}.</span>
            <Link
              href={item.href}
              className={`min-w-0 flex-1 truncate hover:underline ${item.muted ? "text-muted-foreground line-through" : ""}`}
            >
              {item.label}
            </Link>
            {item.extra}
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Yuqoriga"
              disabled={isPending || i === 0}
              onClick={() => move(i, -1)}
            >
              <ArrowUp />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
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
    <nav aria-label="Kurs bo'limlari" className="flex gap-1 overflow-x-auto overflow-y-hidden border-b text-sm">
      {tabs.map((t) => {
        const active = pathname === t.href;
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 ${active ? "border-foreground font-medium" : "border-transparent text-muted-foreground hover:text-foreground"}`}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** "Bob / Stage / Point qo'shish" inline form. */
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
      className="space-y-1"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => addNodeAction({ level, parentId, title }), () => setTitle(""));
      }}
    >
      <div className="flex gap-2">
        <Input aria-label={label} placeholder={label} value={title} onChange={(e) => setTitle(e.target.value)} />
        <Button type="submit" variant="outline" disabled={isPending || !title.trim()}>
          <Plus data-icon="inline-start" />
          Qo&apos;shish
        </Button>
      </div>
      <ErrorText error={error} />
    </form>
  );
}
