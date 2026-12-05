"use client";

import { useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
      <div className="rounded-xl ring-1 ring-foreground/10 bg-card p-4 min-h-[240px] text-muted-foreground text-sm">
        Muharrir yuklanmoqda…
      </div>
    ),
  }
);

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
  useUnsavedGuard(value !== saved);
  return (
    <div className="space-y-2">
      <ProblemBodyEditor
        value={value}
        onChange={setValue}
        uploadPrefix={uploadPrefix}
        r2PublicUrl={r2PublicUrl}
      />
      <div className="flex items-center gap-3">
        <Button
          disabled={isPending || value === saved}
          onClick={() => run(() => updateStepAction({ stepId, bodyMd: value }), () => setSaved(value), "Saqlandi")}
        >
          {isPending ? "Saqlanmoqda…" : "Saqlash"}
        </Button>
        {value !== saved && <span className="text-xs text-muted-foreground">Saqlanmagan o&apos;zgarishlar bor</span>}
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
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => updateStepAction({ stepId, maxPoints: points, dueAt: due }), null, "Saqlandi");
      }}
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label htmlFor="step-points">Maksimal ball</Label>
          <Input
            id="step-points"
            type="number"
            min={0}
            max={1000}
            value={points}
            onChange={(e) => setPoints(e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="step-due">Muddat (Toshkent vaqti)</Label>
          <Input id="step-due" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
        </div>
      </div>
      <Button type="submit" variant="outline" disabled={isPending}>
        Saqlash
      </Button>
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
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => updateStepAction({ stepId, videoUrl: url }), null, "Saqlandi");
      }}
    >
      <Label htmlFor="step-video">YouTube havolasi</Label>
      <div className="flex gap-2">
        <Input id="step-video" value={url} onChange={(e) => setUrl(e.target.value)} aria-invalid={!valid} />
        <Button type="submit" variant="outline" disabled={isPending || !valid || url === videoUrl}>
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
    <div className="space-y-1 border-t pt-3">
      <div className="flex gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={isPending}
          onClick={() => run(() => setStepHiddenAction({ stepId, hidden: !hidden }))}
        >
          {hidden ? "O'quvchilarga ko'rsatish" : "Yashirish"}
        </Button>
        <Button
          variant="ghost"
          size="sm"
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
      className="space-y-1"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => setPointDueDateAction({ pointId, dueAt: due }), null, "Muddat qo'llandi");
      }}
    >
      <Label htmlFor="point-due">Barcha masala va test steplariga muddat (bo&apos;sh = muddatsiz)</Label>
      <div className="flex gap-2">
        <Input id="point-due" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
        <Button type="submit" variant="outline" disabled={isPending}>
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
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={isPending}
          onClick={() => run(() => addStepsAction({ pointId, items: [{ kind: "text", bodyMd: "" }] }))}
        >
          <Plus data-icon="inline-start" />
          Matn
        </Button>
        <Button variant="outline" size="sm" disabled={isPending} onClick={() => setVideo("")}>
          <Plus data-icon="inline-start" />
          Video
        </Button>
        <BankPickerButton pointId={pointId} afterStepId={null} taxonomy={taxonomy} label="Bankdan (masala / test)" />
      </div>
      {video !== null && (
        <form
          className="flex gap-2"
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
            autoFocus
          />
          <Button type="submit" variant="outline" disabled={isPending || !parseYouTubeId(video)}>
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

const SELECT_CLASS = "h-8 rounded-lg border border-input bg-transparent px-2 text-sm max-w-[200px]";

/**
 * 5.2.2: search problems and tests, multi-select; each selection becomes
 * its own step, inserted after `afterStepId` (or at the end).
 */
export function BankPickerButton({
  pointId,
  afterStepId,
  taxonomy,
  label,
}: {
  pointId: string;
  afterStepId: string | null;
  taxonomy: Taxonomy;
  label?: string;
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
        aria-label={label ?? "Shu matndan keyin bankdan qo'shish"}
        title={label ? undefined : "Shu matndan keyin bankdan qo'shish"}
        onClick={() => {
          setOpen(true);
          if (results === null) void search();
        }}
      >
        <Plus data-icon={label ? "inline-start" : undefined} />
        {label}
      </Button>
      {open && (
        <Dialog open onOpenChange={(o) => !o && close()}>
          <DialogContent className="sm:max-w-3xl">
            <DialogHeader>
              <DialogTitle>Bankdan qo&apos;shish</DialogTitle>
            </DialogHeader>
            <form
              className="flex flex-wrap gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void search();
              }}
            >
              <Input
                type="search"
                aria-label="Qidirish"
                placeholder="Qidirish…"
                className="w-48"
                value={filters.q}
                onChange={(e) => setFilters({ ...filters, q: e.target.value })}
              />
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
              <Button type="submit" size="sm" variant="outline" disabled={searching}>
                Izlash
              </Button>
            </form>
            <ErrorText error={searchError} />
            <ul className="max-h-[50vh] overflow-y-auto divide-y rounded-lg ring-1 ring-foreground/10">
              {results === null || searching ? (
                <li className="p-4 text-sm text-muted-foreground">Qidirilmoqda…</li>
              ) : results.length === 0 ? (
                <li className="p-4 text-sm text-muted-foreground">Hech narsa topilmadi.</li>
              ) : (
                results.map((item) => (
                  <li key={key(item)}>
                    <label className="flex items-start gap-3 px-3 py-2 text-sm cursor-pointer hover:bg-muted/50">
                      <input
                        type="checkbox"
                        checked={isPicked(item)}
                        onChange={() => toggle(item)}
                        className="mt-0.5 size-4 accent-primary"
                      />
                      <span className="shrink-0 text-xs text-muted-foreground w-16">
                        {item.kind === "problem" ? "Masala" : "Test"}
                      </span>
                      <code className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">{item.code}</code>
                      {/* Escaped + KaTeX-rendered server-side (stripMarkdownToPreview). */}
                      <span className="min-w-0 flex-1 line-clamp-2" dangerouslySetInnerHTML={{ __html: item.preview }} />
                      {item.courseCount > 0 && (
                        <span className="shrink-0 text-[11px] text-muted-foreground">{item.courseCount} ta kursda</span>
                      )}
                    </label>
                  </li>
                ))
              )}
            </ul>
            <ErrorText error={error} />
            <DialogFooter>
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
                {picked.length > 0 ? `${picked.length} ta qo'shish` : "Qo'shish"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
