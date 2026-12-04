"use client";

/**
 * The point editor as one Notion-like document.
 *
 * A point is a list of steps; here every step is a block of the page:
 * text steps are edited in place (autosaved), video / problem / test steps
 * are cards. Each block has a hover gutter: "+" inserts a new step below,
 * "⋮⋮" opens the block menu (move, hide, open alone, delete). Inside a text
 * step the "/" menu also offers Video and bank items, inserted right after
 * that text.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Clock3,
  Eye,
  EyeOff,
  Loader2,
  Maximize2,
  MoreHorizontal,
  Plus,
  Trash2,
} from "lucide-react";
import type { BlockCommand } from "@/components/problem-body-editor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toDueInput } from "@/lib/courses/due";
import { parseYouTubeId } from "@/lib/courses/youtube";
import { cn } from "@/lib/utils";
import {
  addStepsAction,
  deleteNodeAction,
  renameNodeAction,
  reorderAction,
  setPointDueDateAction,
  setStepHiddenAction,
  updateStepAction,
  type ActionResult,
} from "../_actions";
import { ErrorText } from "../course-ui";
import { BankPickerDialog, type Taxonomy } from "./step-ui";

const ProblemBodyEditor = dynamic(
  () => import("@/components/problem-body-editor").then((m) => m.ProblemBodyEditor),
  {
    ssr: false,
    loading: () => (
      <div className="space-y-2 py-3 pl-4 [@media(hover:hover)]:pl-12" aria-busy="true">
        <div className="h-4 w-3/4 animate-pulse rounded bg-muted" />
        <div className="h-4 w-1/2 animate-pulse rounded bg-muted" />
      </div>
    ),
  }
);

// ---- save status shared by every block of the page -------------------------

type SaveState = "idle" | "saving" | "saved" | "error";

interface PointCtx {
  pointId: string;
  stepIds: string[];
  taxonomy: Taxonomy;
  uploadPrefix: string;
  r2PublicUrl: string;
  stepHref: (stepId: string) => string;
  /** Wrap a write: drives the "Saqlanmoqda / Saqlandi" indicator. */
  save: (fn: () => Promise<ActionResult>) => Promise<boolean>;
  /** Open the "add step" dialogs after a step (null = at the end). */
  openVideo: (afterStepId: string | null) => void;
  openBank: (afterStepId: string | null) => void;
  addText: (afterStepId: string | null) => void;
}

const Ctx = createContext<PointCtx | null>(null);
const StatusCtx = createContext<{ state: SaveState; error: string | null }>({ state: "idle", error: null });

function usePoint() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("PointDocument context missing");
  return ctx;
}

export function PointDocument({
  pointId,
  stepIds,
  taxonomy,
  uploadPrefix,
  r2PublicUrl,
  courseHref,
  children,
}: {
  pointId: string;
  stepIds: string[];
  taxonomy: Taxonomy;
  uploadPrefix: string;
  r2PublicUrl: string;
  courseHref: string;
  children: React.ReactNode;
}) {
  const [status, setStatus] = useState<{ state: SaveState; error: string | null }>({ state: "idle", error: null });
  const inflight = useRef(0);
  const [video, setVideo] = useState<{ after: string | null } | null>(null);
  const [bank, setBank] = useState<{ after: string | null } | null>(null);

  const save = useCallback(async (fn: () => Promise<ActionResult>) => {
    inflight.current += 1;
    setStatus({ state: "saving", error: null });
    let res: ActionResult;
    try {
      res = await fn();
    } catch {
      res = { error: "Tarmoq xatosi — qayta urinib ko'ring" };
    }
    inflight.current -= 1;
    if ("error" in res) {
      setStatus({ state: "error", error: res.error });
      return false;
    }
    if (inflight.current === 0) setStatus({ state: "saved", error: null });
    return true;
  }, []);

  const addText = useCallback(
    (after: string | null) => {
      void save(() => addStepsAction({ pointId, afterStepId: after, items: [{ kind: "text", bodyMd: "" }] }));
    },
    [pointId, save]
  );

  const value = useMemo<PointCtx>(
    () => ({
      pointId,
      stepIds,
      taxonomy,
      uploadPrefix,
      r2PublicUrl,
      stepHref: (id) => `${courseHref}?sel=step:${id}`,
      save,
      openVideo: (after) => setVideo({ after }),
      openBank: (after) => setBank({ after }),
      addText,
    }),
    [pointId, stepIds, taxonomy, uploadPrefix, r2PublicUrl, courseHref, save, addText]
  );

  return (
    <Ctx.Provider value={value}>
      <StatusCtx.Provider value={status}>
        {children}
        {video && <VideoDialog afterStepId={video.after} onClose={() => setVideo(null)} />}
        {bank && (
          <BankPickerDialog
            pointId={pointId}
            afterStepId={bank.after}
            taxonomy={taxonomy}
            onClose={() => setBank(null)}
          />
        )}
      </StatusCtx.Provider>
    </Ctx.Provider>
  );
}

/** "Saqlandi" pill for the document top bar. */
export function SaveIndicator() {
  const { state, error } = useContext(StatusCtx);
  if (state === "error")
    return (
      <span role="alert" className="max-w-[320px] truncate text-xs text-destructive" title={error ?? undefined}>
        {error}
      </span>
    );
  return (
    <span
      aria-live="polite"
      className="inline-flex items-center gap-1.5 font-mono text-[11px] tracking-wide text-muted-foreground"
    >
      {state === "saving" ? (
        <>
          <Loader2 className="size-3.5 animate-spin" aria-hidden /> Saqlanmoqda…
        </>
      ) : (
        <>
          <Check className="size-3.5 text-success" aria-hidden /> {state === "saved" ? "Saqlandi" : "Avto-saqlash"}
        </>
      )}
    </span>
  );
}

// ---- title & properties ----------------------------------------------------

export function PointTitle({ title }: { title: string }) {
  const { pointId, save } = usePoint();
  const [value, setValue] = useState(title);
  const [saved, setSaved] = useState(title);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);

  const commit = () => {
    const next = value.trim();
    if (!next) {
      setValue(saved);
      return;
    }
    if (next === saved) return;
    void save(() => renameNodeAction({ level: "point", id: pointId, title: next })).then((ok) => {
      if (ok) setSaved(next);
    });
  };

  return (
    <textarea
      ref={ref}
      rows={1}
      aria-label="Point nomi"
      value={value}
      maxLength={200}
      onChange={(e) => setValue(e.target.value.replace(/\n/g, " "))}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
        if (e.key === "Escape") {
          setValue(saved);
          e.currentTarget.blur();
        }
      }}
      placeholder="Nomsiz point"
      className="block w-full resize-none overflow-hidden bg-transparent font-display text-[34px] leading-[1.1] tracking-tight outline-none placeholder:text-muted-foreground/50 sm:text-[42px]"
    />
  );
}

/** "Muddat" property: one deadline for every problem / test step. */
export function PointDueProperty({ current }: { current: Date | null }) {
  const { pointId, save } = usePoint();
  const [due, setDue] = useState(toDueInput(current));
  const [saved, setSaved] = useState(due);
  const apply = (next: string) => {
    if (next === saved) return;
    void save(() => setPointDueDateAction({ pointId, dueAt: next })).then((ok) => ok && setSaved(next));
  };
  return (
    <div className="flex items-center gap-2">
      <Input
        type="datetime-local"
        aria-label="Barcha masala va testlar uchun muddat"
        value={due}
        onChange={(e) => setDue(e.target.value)}
        onBlur={(e) => apply(e.target.value)}
        className="h-8 w-auto border-transparent bg-transparent px-1.5 shadow-none hover:bg-muted focus-visible:bg-card"
      />
      {due && (
        <button
          type="button"
          onClick={() => {
            setDue("");
            apply("");
          }}
          className="text-xs text-muted-foreground hover:text-foreground"
        >
          olib tashlash
        </button>
      )}
    </div>
  );
}

// ---- blocks ----------------------------------------------------------------

const KIND_META = {
  text: { label: "Matn", glyph: "Aa" },
  video: { label: "Video", glyph: "▶" },
  problem: { label: "Masala", glyph: "∑" },
  test: { label: "Test", glyph: "✓" },
} as const;

/** One step of the point, with its hover gutter. */
export function StepBlock({
  stepId,
  kind,
  hidden,
  children,
}: {
  stepId: string;
  kind: keyof typeof KIND_META;
  hidden: boolean;
  children: React.ReactNode;
}) {
  const { pointId, stepIds, save, stepHref } = usePoint();
  const [menu, setMenu] = useState<"block" | "insert" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, startBusy] = useTransition();
  const boxRef = useRef<HTMLDivElement>(null);
  const index = stepIds.indexOf(stepId);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setMenu(null);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  const run = (fn: () => Promise<ActionResult>) => {
    setMenu(null);
    startBusy(async () => {
      await save(fn);
    });
  };

  const move = (dir: -1 | 1) => {
    const to = index + dir;
    if (index < 0 || to < 0 || to >= stepIds.length) return;
    const ids = [...stepIds];
    [ids[index], ids[to]] = [ids[to]!, ids[index]!];
    run(() => reorderAction({ parentLevel: "point", parentId: pointId, ids }));
  };

  return (
    <div
      id={`step-${stepId}`}
      className={cn(
        "group/block relative scroll-mt-24 rounded-xl transition-opacity",
        busy && "pointer-events-none opacity-60",
        hidden && "[&>*:not(:first-child)]:opacity-55"
      )}
    >
      <div className="mb-1.5 flex h-7 items-center gap-2 pl-4 [@media(hover:hover)]:pl-12">
        <span className="font-mono text-[10.5px] tracking-[0.12em] text-muted-foreground/80 uppercase">
          {index + 1} · {KIND_META[kind].label}
        </span>
        {hidden && (
          <span className="flex items-center gap-1.5 rounded-full bg-warning-soft px-2 py-0.5 text-[11px] text-warning">
            <EyeOff className="size-3" aria-hidden /> yashirilgan
            <button
              type="button"
              className="font-medium underline underline-offset-2 hover:text-foreground"
              onClick={() => run(() => setStepHiddenAction({ stepId, hidden: false }))}
            >
              Ko&apos;rsatish
            </button>
          </span>
        )}
        <span className="h-px flex-1 bg-border/70 opacity-0 transition-opacity group-hover/block:opacity-100" aria-hidden />
        <div
          ref={boxRef}
          className={cn(
            "relative flex items-center gap-0.5 text-muted-foreground transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/block:opacity-100 [@media(hover:hover)]:focus-within:opacity-100",
            menu && "[@media(hover:hover)]:opacity-100"
          )}
        >
          <button
            type="button"
            aria-label={`${index + 1}-stepdan keyin qo'shish`}
            title="Pastga step qo'shish"
            aria-haspopup="menu"
            aria-expanded={menu === "insert"}
            onClick={() => setMenu((m) => (m === "insert" ? null : "insert"))}
            className="flex size-7 items-center justify-center rounded-md hover:bg-muted hover:text-foreground"
          >
            <Plus className="size-4" />
          </button>
          <button
            type="button"
            aria-label={`${index + 1}-step amallari`}
            title="Step amallari"
            aria-haspopup="menu"
            aria-expanded={menu === "block"}
            onClick={() => setMenu((m) => (m === "block" ? null : "block"))}
            className={cn(
              "flex size-7 items-center justify-center rounded-md hover:bg-muted hover:text-foreground",
              menu === "block" && "bg-muted text-foreground"
            )}
          >
            <MoreHorizontal className="size-4" />
          </button>

          {menu === "insert" && <InsertMenu afterStepId={stepId} onDone={() => setMenu(null)} />}
          {menu === "block" && (
            <div role="menu" aria-label="Step amallari" className={MENU_CLASS}>
              <MenuItem icon={<ArrowUp className="size-4" />} disabled={index <= 0} onClick={() => move(-1)}>
                Yuqoriga
              </MenuItem>
              <MenuItem
                icon={<ArrowDown className="size-4" />}
                disabled={index >= stepIds.length - 1}
                onClick={() => move(1)}
              >
                Pastga
              </MenuItem>
              <MenuItem
                icon={hidden ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
                onClick={() => run(() => setStepHiddenAction({ stepId, hidden: !hidden }))}
              >
                {hidden ? "O'quvchilarga ko'rsatish" : "Yashirish"}
              </MenuItem>
              <Link
                role="menuitem"
                href={stepHref(stepId)}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-muted"
              >
                <Maximize2 className="size-4" />
                Alohida ochish
              </Link>
              <div className="my-1 h-px bg-border" />
              <MenuItem
                danger
                icon={<Trash2 className="size-4" />}
                onClick={() => {
                  setMenu(null);
                  setConfirmDelete(true);
                }}
              >
                O&apos;chirish
              </MenuItem>
            </div>
          )}
        </div>
      </div>

      {children}

      {confirmDelete && (
        <Dialog open onOpenChange={(o) => !o && setConfirmDelete(false)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Step o&apos;chirilsinmi?</DialogTitle>
              <DialogDescription>
                {index + 1}-step ({KIND_META[kind].label.toLowerCase()}) pointdan olib tashlanadi. O&apos;quvchilar
                topshiriq yuborgan bo&apos;lsa, u o&apos;chirilmaydi — faqat yashiriladi.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setConfirmDelete(false)}>
                Bekor qilish
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  setConfirmDelete(false);
                  run(() => deleteNodeAction({ level: "step", id: stepId }));
                }}
              >
                O&apos;chirish
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

const MENU_CLASS =
  "animate-fade absolute top-8 right-0 z-30 w-60 rounded-xl bg-popover p-1 text-sm text-popover-foreground shadow-[0_20px_40px_-16px_rgb(22_27_46/0.4)] ring-1 ring-foreground/10";

function MenuItem({
  children,
  onClick,
  icon,
  danger,
  disabled,
  description,
}: {
  children: React.ReactNode;
  onClick: () => void;
  icon?: React.ReactNode;
  danger?: boolean;
  disabled?: boolean;
  description?: string;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-muted disabled:pointer-events-none disabled:opacity-40",
        danger && "text-destructive"
      )}
    >
      {icon}
      <span className="min-w-0 flex-1">
        <span className="block">{children}</span>
        {description && <span className="block truncate text-xs text-muted-foreground">{description}</span>}
      </span>
    </button>
  );
}

/** The step kinds a point can take, as an "insert below" menu. */
function InsertMenu({ afterStepId, onDone }: { afterStepId: string | null; onDone: () => void }) {
  const { addText, openVideo, openBank } = usePoint();
  const items = [
    { k: "text", glyph: "Aa", label: "Matn", description: "Nazariya, izoh, misol", run: () => addText(afterStepId) },
    { k: "video", glyph: "▶", label: "Video", description: "YouTube havolasi", run: () => openVideo(afterStepId) },
    {
      k: "bank",
      glyph: "∑",
      label: "Masala yoki test",
      description: "Bankdan tanlash",
      run: () => openBank(afterStepId),
    },
  ];
  return (
    <div role="menu" aria-label="Step qo'shish" className={MENU_CLASS}>
      <p className="px-2 pt-1.5 pb-1 font-mono text-[10.5px] tracking-[0.12em] text-muted-foreground uppercase">
        Pastga qo&apos;shish
      </p>
      {items.map((i) => (
        <button
          key={i.k}
          type="button"
          role="menuitem"
          onClick={() => {
            onDone();
            i.run();
          }}
          className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-muted"
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border bg-card font-display text-[15px] italic">
            {i.glyph}
          </span>
          <span className="min-w-0">
            <span className="block font-medium">{i.label}</span>
            <span className="block text-xs text-muted-foreground">{i.description}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

/** Text step, edited in place; saves itself ~1s after typing stops. */
export function TextStepBlock({ stepId, bodyMd }: { stepId: string; bodyMd: string }) {
  const { save, uploadPrefix, r2PublicUrl, openVideo, openBank, addText } = usePoint();
  const [value, setValue] = useState(bodyMd);
  const savedRef = useRef(bodyMd);
  const latest = useRef(bodyMd);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const next = latest.current;
    if (next === savedRef.current) return;
    savedRef.current = next;
    void save(() => updateStepAction({ stepId, bodyMd: next })).then((ok) => {
      if (!ok && savedRef.current === next) savedRef.current = "\u0000unsaved";
    });
  }, [save, stepId]);

  const onChange = (next: string) => {
    setValue(next);
    latest.current = next;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, 900);
  };

  // Save what is left when the block unmounts or the tab closes.
  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => {
      if (latest.current !== savedRef.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", onUnload);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      flush();
    };
  }, [flush]);

  const extraCommands = useMemo<BlockCommand[]>(
    () => [
      {
        id: "step-video",
        label: "Video",
        description: "Shu matndan keyin YouTube video",
        group: "Point steplari",
        glyph: "▶",
        keywords: ["video", "youtube", "rolik"],
        run: () => openVideo(stepId),
      },
      {
        id: "step-bank",
        label: "Masala yoki test",
        description: "Shu matndan keyin bankdan",
        group: "Point steplari",
        glyph: "∑",
        keywords: ["masala", "test", "bank", "problem", "savol"],
        run: () => openBank(stepId),
      },
      {
        id: "step-text",
        label: "Yangi matn step",
        description: "Alohida matn bloki pastda",
        group: "Point steplari",
        glyph: "¶",
        keywords: ["step", "matn", "yangi"],
        run: () => addText(stepId),
      },
    ],
    [stepId, openVideo, openBank, addText]
  );

  return (
    <ProblemBodyEditor
      value={value}
      onChange={onChange}
      variant="document"
      minHeight="56px"
      uploadPrefix={uploadPrefix}
      r2PublicUrl={r2PublicUrl}
      extraCommands={extraCommands}
      ariaLabel="Matn step"
    />
  );
}

/** Video step: the player plus an inline URL field. */
export function VideoStepBlock({ stepId, videoUrl, children }: { stepId: string; videoUrl: string; children?: React.ReactNode }) {
  const { save } = usePoint();
  const [url, setUrl] = useState(videoUrl);
  const [saved, setSaved] = useState(videoUrl);
  const valid = parseYouTubeId(url) !== null;
  return (
    <figure className="space-y-2 pl-4 [@media(hover:hover)]:pl-12">
      {children}
      <form
        className="flex max-w-2xl items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!valid || url === saved) return;
          void save(() => updateStepAction({ stepId, videoUrl: url })).then((ok) => ok && setSaved(url));
        }}
      >
        <span className="font-mono text-[10.5px] tracking-[0.12em] text-muted-foreground uppercase">Video</span>
        <Input
          aria-label="YouTube havolasi"
          aria-invalid={!valid}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          className="h-8 flex-1 border-transparent bg-transparent shadow-none hover:bg-muted focus-visible:bg-card"
        />
        {url !== saved && (
          <Button type="submit" size="sm" variant="outline" disabled={!valid}>
            Saqlash
          </Button>
        )}
      </form>
      {!valid && <p className="text-xs text-destructive">YouTube havolasi noto&apos;g&apos;ri</p>}
    </figure>
  );
}

/** Problem / test step: bank card with inline points and deadline. */
export function GradedStepBlock({
  stepId,
  kind,
  code,
  bankHref,
  maxPoints,
  dueAt,
  children,
}: {
  stepId: string;
  kind: "problem" | "test";
  code: string;
  bankHref: string;
  maxPoints: number;
  dueAt: Date | null;
  children: React.ReactNode;
}) {
  const { save } = usePoint();
  const [points, setPoints] = useState(String(maxPoints));
  const [savedPoints, setSavedPoints] = useState(String(maxPoints));
  const [due, setDue] = useState(toDueInput(dueAt));
  const [savedDue, setSavedDue] = useState(due);

  return (
    <div className="ml-4 rounded-xl bg-card ring-1 ring-foreground/10 [@media(hover:hover)]:ml-12">
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
        <span
          className={cn(
            "rounded-full px-2 py-0.5 font-mono text-[10.5px] tracking-[0.1em] uppercase",
            kind === "problem" ? "bg-accent-brand-soft text-accent-brand" : "bg-primary/10 text-primary"
          )}
        >
          {kind === "problem" ? "Masala" : "Test"}
        </span>
        <Link href={bankHref} className="font-mono text-xs text-muted-foreground underline-offset-2 hover:underline">
          {code}
        </Link>
        <span className="flex w-full flex-wrap items-center gap-3 text-xs text-muted-foreground sm:ml-auto sm:w-auto">
          <label className="flex items-center gap-1">
            <Input
              type="number"
              min={0}
              max={1000}
              aria-label="Maksimal ball"
              value={points}
              onChange={(e) => setPoints(e.target.value)}
              onBlur={() => {
                if (points === savedPoints) return;
                void save(() => updateStepAction({ stepId, maxPoints: points })).then(
                  (ok) => ok && setSavedPoints(points)
                );
              }}
              className="h-7 w-16 border-transparent bg-muted/60 px-1.5 text-right tabular-nums shadow-none"
            />
            ball
          </label>
          <label className="flex items-center gap-1">
            <Clock3 className="size-3.5" aria-hidden />
            <Input
              type="datetime-local"
              aria-label="Muddat"
              value={due}
              onChange={(e) => setDue(e.target.value)}
              onBlur={() => {
                if (due === savedDue) return;
                void save(() => updateStepAction({ stepId, dueAt: due })).then((ok) => ok && setSavedDue(due));
              }}
              className="h-7 w-auto min-w-0 max-w-[210px] border-transparent bg-muted/60 px-1.5 shadow-none"
            />
          </label>
        </span>
      </div>
      <div className="px-4 py-3">{children}</div>
      <p className="border-t px-4 py-1.5 text-[11px] text-muted-foreground">
        Bankdagi asl nusxaga havola — bankda tahrirlansa, kursda ham yangilanadi.
      </p>
    </div>
  );
}

/** The quiet "+ step" row at the end of the document. */
export function AppendRow({ empty }: { empty: boolean }) {
  const { addText, openVideo, openBank } = usePoint();
  if (empty) {
    return (
      <div className="ml-4 rounded-2xl border border-dashed p-8 text-center [@media(hover:hover)]:ml-12">
        <p className="font-display text-xl">Bo&apos;sh point</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Matn yozishdan boshlang, keyin video, masala va testlarni qo&apos;shing.
        </p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <Button size="sm" onClick={() => addText(null)}>
            <Plus data-icon="inline-start" /> Matn
          </Button>
          <Button size="sm" variant="outline" onClick={() => openVideo(null)}>
            <Plus data-icon="inline-start" /> Video
          </Button>
          <Button size="sm" variant="outline" onClick={() => openBank(null)}>
            <Plus data-icon="inline-start" /> Masala yoki test
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-1 pl-4 text-sm text-muted-foreground [@media(hover:hover)]:pl-12">
      <button
        type="button"
        onClick={() => addText(null)}
        className="flex items-center gap-1.5 rounded-md px-2 py-1 hover:bg-muted hover:text-foreground"
      >
        <Plus className="size-4" /> Matn
      </button>
      <button
        type="button"
        onClick={() => openVideo(null)}
        className="flex items-center gap-1.5 rounded-md px-2 py-1 hover:bg-muted hover:text-foreground"
      >
        <Plus className="size-4" /> Video
      </button>
      <button
        type="button"
        onClick={() => openBank(null)}
        className="flex items-center gap-1.5 rounded-md px-2 py-1 hover:bg-muted hover:text-foreground"
      >
        <Plus className="size-4" /> Masala yoki test
      </button>
    </div>
  );
}

function VideoDialog({ afterStepId, onClose }: { afterStepId: string | null; onClose: () => void }) {
  const { pointId } = usePoint();
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const id = parseYouTubeId(url);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Video qo&apos;shish</DialogTitle>
          <DialogDescription>YouTube havolasini qo&apos;ying — o&apos;quvchilar uni shu joyda ko&apos;radi.</DialogDescription>
        </DialogHeader>
        <form
          id="video-step-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!id) return;
            start(async () => {
              const res = await addStepsAction({ pointId, afterStepId, items: [{ kind: "video", videoUrl: url }] });
              if ("error" in res) setError(res.error);
              else onClose();
            });
          }}
        >
          <Input
            autoFocus
            aria-label="YouTube havolasi"
            placeholder="https://www.youtube.com/watch?v=…"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            aria-invalid={url !== "" && !id}
          />
          <ErrorText error={error ?? (url !== "" && !id ? "YouTube havolasi noto'g'ri" : null)} />
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Bekor qilish
          </Button>
          <Button type="submit" form="video-step-form" disabled={pending || !id}>
            {pending ? "Qo'shilmoqda…" : "Qo'shish"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
