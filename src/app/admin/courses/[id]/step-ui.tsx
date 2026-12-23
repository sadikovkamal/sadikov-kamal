"use client";

import { useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Check, Eye, EyeOff, FileText, Library, PlayCircle, Plus, Search, Trash2 } from "lucide-react";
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
import { cn } from "@/lib/utils";
import { toDueInput } from "@/lib/courses/due";
import { parseYouTubeId } from "@/lib/courses/youtube";
import {
  addStepsAction,
  deleteNodeAction,
  searchBankAction,
  setPointDueDateAction,
  setStepHiddenAction,
  updateStepAction,
  type BankItem,
} from "../_actions";
import { ErrorText, useAction } from "../course-ui";
import { useConfirm } from "@/components/confirm-dialog";
import { useUnsavedGuard } from "@/components/use-unsaved-guard";

// Same lazy, client-only load as the problem form (MathLive/TipTap).
const ProblemBodyEditor = dynamic(
  () => import("@/components/problem-body-editor").then((m) => m.ProblemBodyEditor),
  {
    ssr: false,
    loading: () => (
      <div
        role="status"
        aria-label="Muharrir yuklanmoqda"
        className="flex min-h-[240px] flex-col gap-3 rounded-[10px] border border-line bg-bg p-4"
      >
        <span className="skel h-8 w-2/3" />
        <span className="skel h-3 w-full" />
        <span className="skel h-3 w-11/12" />
        <span className="skel h-3 w-4/5" />
        <span className="subtle mt-auto text-[12.5px]">Muharrir yuklanmoqda…</span>
      </div>
    ),
  }
);

/** Phone touch target for inputs / buttons (44px, 16px text). */
const TOUCH_INPUT = "max-sm:h-11";
const TOUCH_BTN = "max-sm:h-11 max-sm:px-3.5";

export function TextStepForm({
  stepId,
  bodyMd,
  uploadPrefix,
  r2PublicUrl,
}: {
  stepId: string;
  bodyMd: string;
  uploadPrefix: string;
  r2PublicUrl: string;
}) {
  const [value, setValue] = useState(bodyMd);
  const [saved, setSaved] = useState(bodyMd);
  const { error, isPending, run } = useAction();
  const dirty = value !== saved;
  const { guardDialog } = useUnsavedGuard(dirty);
  return (
    <div className="flex flex-col gap-3">
      {guardDialog}
      <ProblemBodyEditor
        value={value}
        onChange={setValue}
        uploadPrefix={uploadPrefix}
        r2PublicUrl={r2PublicUrl}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button
          className={cn(TOUCH_BTN, "max-sm:flex-1")}
          disabled={isPending || !dirty}
          onClick={() => run(() => updateStepAction({ stepId, bodyMd: value }), () => setSaved(value), "Saqlandi")}
        >
          {isPending ? "Saqlanmoqda…" : "Saqlash"}
        </Button>
        {dirty ? (
          <span className="chip w">
            <span className="dot" aria-hidden />
            Saqlanmagan o&apos;zgarishlar bor
          </span>
        ) : (
          <span className="flex items-center gap-1.5 text-[12.5px] text-ink3">
            <Check className="size-3.5" aria-hidden />
            Saqlangan
          </span>
        )}
      </div>
      <ErrorText error={error} />
    </div>
  );
}

/** max_points + due_at for problem / test steps. */
export function GradedStepForm({
  stepId,
  maxPoints,
  dueAt,
}: {
  stepId: string;
  maxPoints: number;
  dueAt: Date | null;
}) {
  const [points, setPoints] = useState(String(maxPoints));
  const [due, setDue] = useState(toDueInput(dueAt));
  const { error, isPending, run } = useAction();
  return (
    <form
      className="flex flex-col gap-3 rounded-[10px] border border-line p-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => updateStepAction({ stepId, maxPoints: points, dueAt: due }), null, "Saqlandi");
      }}
    >
      <p className="cap">Baholash</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="lbl" htmlFor="step-points">
          Maksimal ball
          <Input
            id="step-points"
            type="number"
            inputMode="numeric"
            min={0}
            max={1000}
            value={points}
            onChange={(e) => setPoints(e.target.value)}
            className={cn("mono", TOUCH_INPUT)}
          />
        </label>
        <label className="lbl" htmlFor="step-due">
          Muddat (Toshkent vaqti)
          <Input
            id="step-due"
            type="datetime-local"
            value={due}
            onChange={(e) => setDue(e.target.value)}
            className={cn("mono", TOUCH_INPUT)}
          />
        </label>
      </div>
      <div>
        <Button type="submit" variant="outline" className={cn(TOUCH_BTN, "max-sm:w-full")} disabled={isPending}>
          {isPending ? "Saqlanmoqda…" : "Saqlash"}
        </Button>
      </div>
      <ErrorText error={error} />
    </form>
  );
}

export function VideoStepForm({ stepId, videoUrl }: { stepId: string; videoUrl: string }) {
  const [url, setUrl] = useState(videoUrl);
  const { error, isPending, run } = useAction();
  const valid = parseYouTubeId(url) !== null;
  return (
    <form
      className="flex flex-col gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => updateStepAction({ stepId, videoUrl: url }), null, "Saqlandi");
      }}
    >
      <label htmlFor="step-video" className="lbl">
        YouTube havolasi
      </label>
      <div className="flex gap-2">
        <Input
          id="step-video"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          aria-invalid={!valid}
          className={cn("mono", TOUCH_INPUT)}
        />
        <Button type="submit" variant="outline" className={TOUCH_BTN} disabled={isPending || !valid || url === videoUrl}>
          Saqlash
        </Button>
      </div>
      <ErrorText error={error ?? (valid ? null : "YouTube havolasi noto'g'ri")} />
    </form>
  );
}

/** Hide / show / delete a step. A step with submissions is hidden instead. */
export function StepFooter({
  stepId,
  hidden,
  pointHref,
}: {
  stepId: string;
  hidden: boolean;
  pointHref: string;
}) {
  const { error, isPending, run } = useAction();
  const { confirm, confirmDialog } = useConfirm();
  const router = useRouter();
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          className={TOUCH_BTN}
          disabled={isPending}
          onClick={() => run(() => setStepHiddenAction({ stepId, hidden: !hidden }))}
        >
          {hidden ? <Eye data-icon="inline-start" /> : <EyeOff data-icon="inline-start" />}
          {hidden ? "O'quvchilarga ko'rsatish" : "Yashirish"}
        </Button>
        <Button
          variant="destructive"
          size="sm"
          className={cn(TOUCH_BTN, "ml-auto")}
          disabled={isPending}
          onClick={async () => {
            const ok = await confirm({
              title: "Qadam o'chirilsinmi?",
              description: "Topshiriqlari bo'lsa, u faqat yashiriladi.",
            });
            if (!ok) return;
            run(
              () => deleteNodeAction({ level: "step", id: stepId }),
              () => router.push(pointHref),
              "O'chirildi"
            );
          }}
        >
          <Trash2 data-icon="inline-start" />
          {isPending ? "Bajarilmoqda…" : "O'chirish"}
        </Button>
      </div>
      {confirmDialog}
      <ErrorText error={error} />
    </div>
  );
}

/** 5.3.2: one deadline for every problem/test step of the point. */
export function PointDueForm({ pointId }: { pointId: string }) {
  const [due, setDue] = useState("");
  const { error, isPending, run } = useAction();
  return (
    <form
      className="flex flex-col gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => setPointDueDateAction({ pointId, dueAt: due }), null, "Muddat qo'llandi");
      }}
    >
      <label htmlFor="point-due" className="lbl">
        Barcha masala va test qadamlariga muddat
        <span className="font-normal text-ink3">Bo&apos;sh qoldirilsa — muddatsiz</span>
      </label>
      <div className="flex gap-2">
        <Input
          id="point-due"
          type="datetime-local"
          value={due}
          onChange={(e) => setDue(e.target.value)}
          className={cn("mono sm:max-w-[260px]", TOUCH_INPUT)}
        />
        <Button type="submit" variant="outline" className={TOUCH_BTN} disabled={isPending}>
          Qo&apos;llash
        </Button>
      </div>
      <ErrorText error={error} />
    </form>
  );
}

/** "Matn" / "Video" / "Bankdan" buttons at the end of a point. */
export function AddStepButtons({ pointId, taxonomy }: { pointId: string; taxonomy: Taxonomy }) {
  const [video, setVideo] = useState<string | null>(null);
  const { error, isPending, run } = useAction();
  return (
    <div className="flex flex-col gap-2.5 rounded-[10px] border border-dashed border-line2 p-3">
      <p className="cap">Qadam qo&apos;shish</p>
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        <Button
          variant="outline"
          size="sm"
          className={TOUCH_BTN}
          disabled={isPending}
          onClick={() => run(() => addStepsAction({ pointId, items: [{ kind: "text", bodyMd: "" }] }))}
        >
          <FileText data-icon="inline-start" />
          Matn
        </Button>
        <Button
          variant="outline"
          size="sm"
          className={TOUCH_BTN}
          disabled={isPending}
          aria-expanded={video !== null}
          onClick={() => setVideo("")}
        >
          <PlayCircle data-icon="inline-start" />
          Video
        </Button>
        <BankPickerButton
          pointId={pointId}
          afterStepId={null}
          taxonomy={taxonomy}
          label="Bankdan (masala / test)"
          className="col-span-2"
        />
      </div>
      {video !== null && (
        <form
          className="popin flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => addStepsAction({ pointId, items: [{ kind: "video", videoUrl: video }] }),
              () => setVideo(null)
            );
          }}
        >
          <Input
            aria-label="YouTube havolasi"
            placeholder="https://www.youtube.com/watch?v=…"
            value={video}
            onChange={(e) => setVideo(e.target.value)}
            className={cn("mono", TOUCH_INPUT)}
            autoFocus
          />
          <Button type="submit" variant="outline" className={TOUCH_BTN} disabled={isPending || !parseYouTubeId(video)}>
            Qo&apos;shish
          </Button>
        </form>
      )}
      <ErrorText error={error} />
    </div>
  );
}

export interface Taxonomy {
  topics: { code: string; name: string }[];
  ageCategories: { code: string; name: string }[];
}

const SELECT_CLASS = "inp h-11 min-w-0 text-base sm:h-9 sm:w-auto sm:max-w-[200px] md:text-sm";

/**
 * 5.2.2: search problems and tests, multi-select; each selection becomes
 * its own step, inserted after `afterStepId` (or at the end).
 */
export function BankPickerButton({
  pointId,
  afterStepId,
  taxonomy,
  label,
  className,
}: {
  pointId: string;
  afterStepId: string | null;
  taxonomy: Taxonomy;
  label?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [filters, setFilters] = useState({ q: "", kind: "all", topic: "", age: "" });
  const [results, setResults] = useState<BankItem[] | null>(null);
  const [picked, setPicked] = useState<BankItem[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const { error, isPending, run } = useAction();

  // A slow earlier response must not overwrite a newer search.
  const latestSearch = useRef(0);
  async function search() {
    const id = ++latestSearch.current;
    setSearching(true);
    setSearchError(null);
    try {
      const res = await searchBankAction(filters);
      if (id !== latestSearch.current) return;
      if ("error" in res) setSearchError(res.error);
      else setResults(res.items);
    } catch {
      if (id !== latestSearch.current) return;
      setSearchError("Qidirib bo'lmadi. Qayta urinib ko'ring.");
      setResults((prev) => prev ?? []);
    } finally {
      if (id === latestSearch.current) setSearching(false);
    }
  }
  const key = (i: BankItem) => `${i.kind}:${i.id}`;
  const isPicked = (i: BankItem) => picked.some((p) => key(p) === key(i));
  const toggle = (i: BankItem) =>
    setPicked((prev) => (isPicked(i) ? prev.filter((p) => key(p) !== key(i)) : [...prev, i]));
  const close = () => {
    setOpen(false);
    setPicked([]);
  };

  return (
    <>
      <Button
        variant={label ? "outline" : "ghost"}
        size={label ? "sm" : "icon-sm"}
        className={cn(label ? TOUCH_BTN : "max-sm:size-11", className)}
        aria-label={label ?? "Shu matndan keyin bankdan qo'shish"}
        title={label ? undefined : "Shu matndan keyin bankdan qo'shish"}
        onClick={() => {
          setOpen(true);
          if (results === null) void search();
        }}
      >
        {label ? <Library data-icon="inline-start" /> : <Plus />}
        {label}
      </Button>
      {open && (
        <Dialog open onOpenChange={(o) => !o && close()}>
          <DialogContent className="sm:max-w-[720px]">
            <DialogHeader>
              <DialogTitle>Bankdan qo&apos;shish</DialogTitle>
              <DialogDescription>
                Har bir tanlangan masala yoki test alohida step bo&apos;ladi.
              </DialogDescription>
            </DialogHeader>
            <form
              className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap"
              role="search"
              onSubmit={(e) => {
                e.preventDefault();
                void search();
              }}
            >
              <div className="relative col-span-2 sm:min-w-[200px] sm:flex-1">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink3"
                  aria-hidden
                />
                <Input
                  type="search"
                  aria-label="Qidirish"
                  placeholder="Qidirish…"
                  className={cn("pl-9", TOUCH_INPUT)}
                  value={filters.q}
                  onChange={(e) => setFilters({ ...filters, q: e.target.value })}
                />
              </div>
              <select
                aria-label="Turi"
                className={SELECT_CLASS}
                value={filters.kind}
                onChange={(e) => setFilters({ ...filters, kind: e.target.value })}
              >
                <option value="all">Masala va testlar</option>
                <option value="problem">Faqat masalalar</option>
                <option value="test">Faqat testlar</option>
              </select>
              <select
                aria-label="Mavzu"
                className={SELECT_CLASS}
                value={filters.topic}
                onChange={(e) => setFilters({ ...filters, topic: e.target.value })}
              >
                <option value="">Barcha mavzular</option>
                {taxonomy.topics.map((t) => (
                  <option key={t.code} value={t.code}>
                    {t.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Yosh toifasi"
                className={SELECT_CLASS}
                value={filters.age}
                onChange={(e) => setFilters({ ...filters, age: e.target.value })}
              >
                <option value="">Barcha yoshlar</option>
                {taxonomy.ageCategories.map((a) => (
                  <option key={a.code} value={a.code}>
                    {a.name}
                  </option>
                ))}
              </select>
              <Button type="submit" variant="outline" className={TOUCH_BTN} disabled={searching}>
                Izlash
              </Button>
            </form>
            <ErrorText error={searchError} />
            <ul
              className="max-h-[50dvh] overflow-y-auto rounded-[10px] border border-line"
              aria-busy={searching || undefined}
              aria-label="Natijalar"
            >
              {results === null || searching ? (
                Array.from({ length: 4 }, (_, i) => (
                  <li key={i} className="flex items-center gap-3 border-b border-line px-3 py-3 last:border-b-0">
                    <span className="skel size-4" />
                    <span className="skel h-3 w-16" />
                    <span className="skel h-3 flex-1" />
                  </li>
                ))
              ) : results.length === 0 ? (
                <li className="flex flex-col items-center gap-1 px-4 py-8 text-center">
                  <span className="math text-[28px] leading-none text-ink3" aria-hidden>
                    ∅
                  </span>
                  <span className="text-[13.5px] text-ink2">Hech narsa topilmadi.</span>
                </li>
              ) : (
                results.map((item) => {
                  const on = isPicked(item);
                  return (
                    <li key={key(item)} className="border-b border-line last:border-b-0">
                      <label
                        className={cn(
                          "flex min-h-11 cursor-pointer items-start gap-3 px-3 py-2.5 text-[13.5px] transition-colors hover:bg-s2",
                          on && "bg-acc-soft hover:bg-acc-soft"
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={() => toggle(item)}
                          className="mt-0.5 size-4 shrink-0"
                        />
                        <span className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-start sm:gap-3">
                          <span className="flex shrink-0 items-center gap-2 sm:w-[150px]">
                            <span className={cn("chip h-5 px-1.5 text-[11px]", item.kind === "problem" ? "a" : "i")}>
                              {item.kind === "problem" ? "Masala" : "Test"}
                            </span>
                            <code className={cn("mono text-[12px] tabular-nums", on ? "text-acc-ink" : "text-ink2")}>
                              {item.code}
                            </code>
                          </span>
                          {/* Escaped + KaTeX-rendered server-side (stripMarkdownToPreview). */}
                          <span
                            className="line-clamp-2 min-w-0 flex-1 text-ink"
                            dangerouslySetInnerHTML={{ __html: item.preview }}
                          />
                        </span>
                        {item.courseCount > 0 && (
                          <span className="chip ok shrink-0 text-[11px]">{item.courseCount} ta kursda</span>
                        )}
                      </label>
                    </li>
                  );
                })
              )}
            </ul>
            <ErrorText error={error} />
            <DialogFooter className="sm:items-center">
              <span className="mr-auto hidden text-[12.5px] text-ink3 sm:inline">
                {picked.length} tanlandi
                {results && !searching ? ` · ${results.length} natija` : ""}
              </span>
              <Button variant="outline" onClick={close} disabled={isPending}>
                Bekor qilish
              </Button>
              <Button
                disabled={isPending || picked.length === 0}
                onClick={() =>
                  run(
                    () =>
                      addStepsAction({
                        pointId,
                        afterStepId,
                        items: picked.map((p) =>
                          p.kind === "problem"
                            ? { kind: "problem", problemId: p.id }
                            : { kind: "test", testQuestionId: p.id }
                        ),
                      }),
                    close,
                    "Qo'shildi"
                  )
                }
              >
                {picked.length > 0 ? `${picked.length} tasini qo'shish` : "Qo'shish"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
