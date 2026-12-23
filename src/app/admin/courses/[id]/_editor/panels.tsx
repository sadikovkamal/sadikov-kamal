"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Check, Plus, Search, X } from "lucide-react";
import { actionErrorMessage } from "@/components/action-error";
import { MarkdownPreview } from "@/components/markdown-preview";
import type { BankView, Place } from "@/lib/courses/doc";
import type { TestInputRaw } from "@/lib/tests/validate";
import { cn } from "@/lib/utils";
import { searchBankAction, type BankItem } from "../../_actions";
import { createCourseProblemAction, loadBankAction, saveTestAction } from "./actions";
import { videoFrom } from "./block-items";
import { useEnv } from "./controls";
import { useStore, type PanelKind } from "./store";

const BodyEditor = dynamic(() => import("@/components/problem-body-editor").then((m) => m.ProblemBodyEditor), {
  ssr: false,
  loading: () => <div className="skel h-[150px] w-full" />,
});

const SELECT = "inp h-9! min-w-0 max-md:h-11! max-md:text-base";

/** The frame of a form opened between two blocks. */
function Frame({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, []);
  return (
    <section
      ref={ref}
      aria-label={title}
      className="popin my-2 flex scroll-my-24 flex-col gap-3 rounded-[12px] border border-line2 bg-s1 p-3 shadow-[var(--g-sh)] sm:p-4"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented) onClose();
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-[13.5px] font-semibold text-ink">{title}</h4>
        <button type="button" className="btn g ic sm max-md:size-10!" aria-label="Yopish" onClick={onClose}>
          <X aria-hidden />
        </button>
      </div>
      {children}
    </section>
  );
}

const Problem = ({ error }: { error: string | null }) =>
  error && (
    <p role="alert" className="text-[13px] text-err">
      {error}
    </p>
  );

export function InsertPanel({ kind, pointId, after }: { kind: PanelKind; pointId: string; after: Place }) {
  const store = useStore();
  const close = () => store.setPanel(null);
  const add = (items: BankView[]) => store.addBank(pointId, after, items);
  if (kind === "video") return <VideoPanel onClose={close} onAdd={(url) => store.addVideo(pointId, after, url)} />;
  if (kind === "bank") return <BankPanel onClose={close} onAdd={add} />;
  if (kind === "test") return <TestPanel onClose={close} onSaved={(t) => add([t])} />;
  return <ProblemPanel onClose={close} onSaved={(p) => add([p])} />;
}

function VideoPanel({ onClose, onAdd }: { onClose: () => void; onAdd: (url: string) => void }) {
  const [text, setText] = useState("");
  const url = videoFrom(text.trim());
  return (
    <Frame title="Video" onClose={onClose}>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (url) onAdd(url);
        }}
      >
        <input
          autoFocus
          aria-label="YouTube havolasi"
          placeholder="YouTube havolasini qo'ying"
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="inp max-md:h-11! max-md:text-base"
        />
        <button type="submit" className="btn p max-md:h-11!" disabled={!url}>
          Qo&apos;shish
        </button>
      </form>
      <Problem error={text.trim() && !url ? "Bu YouTube havolasi emas" : null} />
    </Frame>
  );
}

/** Search the bank as you type; everything ticked is added in one go. */
function BankPanel({ onClose, onAdd }: { onClose: () => void; onAdd: (items: BankView[]) => void }) {
  const { taxonomy } = useEnv();
  const [filters, setFilters] = useState({ q: "", kind: "all", topic: "", age: "" });
  const [results, setResults] = useState<BankItem[] | null>(null);
  const [picked, setPicked] = useState<BankItem[]>([]);
  const [searching, setSearching] = useState(true);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await searchBankAction(filters);
        if (stale) return;
        if ("error" in res) setError(res.error);
        else {
          setError(null);
          setResults(res.items);
        }
      } catch {
        if (!stale) setError("Qidirib bo'lmadi. Qayta urinib ko'ring.");
      } finally {
        if (!stale) setSearching(false);
      }
    }, 250);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [filters]);

  const isPicked = (i: BankItem) => picked.some((p) => p.id === i.id);
  const set = (patch: Partial<typeof filters>) => setFilters((f) => ({ ...f, ...patch }));
  async function add() {
    setAdding(true);
    setError(null);
    try {
      const items = await loadBankAction(picked.map(({ kind, id }) => ({ kind, id })));
      if (items.length) return onAdd(items);
      setError("Tanlanganlar bankda topilmadi");
    } catch (e) {
      setError(actionErrorMessage(e));
    }
    setAdding(false);
  }

  return (
    <Frame title="Bankdan masala yoki test" onClose={onClose}>
      <div className="flex flex-wrap gap-2">
        <label className="relative min-w-0 flex-1 basis-[220px]">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink3" aria-hidden />
          <input
            autoFocus
            type="search"
            aria-label="Bankdan qidirish"
            placeholder="Matn yoki kod"
            value={filters.q}
            onChange={(e) => set({ q: e.target.value })}
            className="inp pl-9! max-md:h-11! max-md:text-base"
          />
        </label>
        <select aria-label="Turi" className={cn(SELECT, "w-auto! max-md:flex-1")} value={filters.kind} onChange={(e) => set({ kind: e.target.value })}>
          <option value="all">Hammasi</option>
          <option value="problem">Masalalar</option>
          <option value="test">Testlar</option>
        </select>
        {taxonomy.topics.length > 0 && (
          <select aria-label="Mavzu" className={cn(SELECT, "w-auto! max-w-[180px] max-md:flex-1")} value={filters.topic} onChange={(e) => set({ topic: e.target.value })}>
            <option value="">Barcha mavzular</option>
            {taxonomy.topics.map((t) => (
              <option key={t.id} value={t.code}>
                {t.name}
              </option>
            ))}
          </select>
        )}
        {taxonomy.ages.length > 0 && (
          <select aria-label="Yosh toifasi" className={cn(SELECT, "w-auto! max-w-[160px] max-md:flex-1")} value={filters.age} onChange={(e) => set({ age: e.target.value })}>
            <option value="">Barcha yoshlar</option>
            {taxonomy.ages.map((a) => (
              <option key={a.id} value={a.code}>
                {a.name}
              </option>
            ))}
          </select>
        )}
      </div>
      <div className={cn("max-h-[320px] overflow-y-auto rounded-[10px] border border-line bg-bg", searching && results && "opacity-60")} aria-busy={searching}>
        {results === null ? (
          <div className="flex flex-col gap-3 p-4">
            <span className="skel h-4 w-4/5" />
            <span className="skel h-4 w-3/5" />
            <span className="skel h-4 w-2/3" />
          </div>
        ) : results.length === 0 ? (
          <p className="p-6 text-center text-[13px] text-ink3">Hech narsa topilmadi</p>
        ) : (
          results.map((i) => (
            <button
              key={i.id}
              type="button"
              aria-pressed={isPicked(i)}
              onClick={() => setPicked((p) => (isPicked(i) ? p.filter((x) => x.id !== i.id) : [...p, i]))}
              className={cn(
                "flex w-full items-start gap-2.5 border-b border-line px-3 py-2.5 text-left last:border-b-0 hover:bg-s2 max-md:min-h-11",
                isPicked(i) && "bg-acc-soft hover:bg-acc-soft"
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "mt-0.5 flex size-[18px] shrink-0 items-center justify-center rounded-[5px] border [&_svg]:size-3",
                  isPicked(i) ? "border-acc bg-acc text-white" : "border-line2"
                )}
              >
                {isPicked(i) && <Check strokeWidth={3} />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 text-[13.5px] text-ink" dangerouslySetInnerHTML={{ __html: i.preview }} />
                <span className="mono mt-0.5 block text-[11.5px] text-ink3">
                  {i.kind === "problem" ? "Masala" : "Test"} {i.code}
                  {i.courseCount > 0 && ` · ${i.courseCount} ta kursda`}
                </span>
              </span>
            </button>
          ))
        )}
      </div>
      <Problem error={error} />
      <div className="flex justify-end">
        <button type="button" className="btn p max-md:h-11! max-md:flex-1" disabled={picked.length === 0 || adding} onClick={add}>
          {adding ? "Qo'shilmoqda…" : picked.length ? `${picked.length} tasini qo'shish` : "Tanlanganini qo'shish"}
        </button>
      </div>
    </Frame>
  );
}

/** Save a new or edited bank item, keeping the form open on an error. */
function useSave(save: () => Promise<{ item: BankView } | { error: string }>, onSaved: (item: BankView) => void) {
  const [state, setState] = useState<{ saving: boolean; error: string | null }>({ saving: false, error: null });
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState({ saving: true, error: null });
    try {
      const res = await save();
      if ("item" in res) return onSaved(res.item);
      setState({ saving: false, error: res.error });
    } catch (err) {
      setState({ saving: false, error: actionErrorMessage(err, "Saqlab bo'lmadi") });
    }
  }
  return { ...state, submit };
}

function SaveRow({ saving, error, label }: { saving: boolean; error: string | null; label: string }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-3">
      <div className="min-w-0 flex-1">
        <Problem error={error} />
      </div>
      <button type="submit" className="btn p max-md:h-11! max-md:w-full" disabled={saving}>
        {saving ? "Saqlanmoqda…" : label}
      </button>
    </div>
  );
}

interface Row {
  key: number;
  id?: string;
  text: string;
  correct: boolean;
}
interface Answer {
  key: number;
  text: string;
  matchMode: "text" | "number";
  tolerance: string;
}

/** Write a test on the spot (or edit one of the bank's, `edit`). */
export function TestPanel({
  edit,
  onClose,
  onSaved,
}: {
  edit?: BankView;
  onClose: () => void;
  onSaved: (item: BankView) => void;
}) {
  const { r2Base } = useEnv();
  const key = useRef(100);
  const nextKey = () => ++key.current;
  const old = edit?.test;
  const [kind, setKind] = useState(old?.kind ?? "closed");
  const [body, setBody] = useState(edit?.bodyMd ?? "");
  const [explanation, setExplanation] = useState<string | null>(old?.explanationMd ?? null);
  const [rows, setRows] = useState<Row[]>(() =>
    old?.options.length
      ? old.options.map((o, i) => ({ key: i, id: o.id, text: o.bodyMd, correct: o.isCorrect }))
      : [0, 1, 2, 3].map((i) => ({ key: i, text: "", correct: i === 0 }))
  );
  const [answers, setAnswers] = useState<Answer[]>(() =>
    old?.answers.length
      ? old.answers.map((a, i) => ({ ...a, key: i, tolerance: a.tolerance?.toString() ?? "" }))
      : [{ key: 0, text: "", matchMode: "text", tolerance: "" }]
  );
  const patchRow = (k: number, patch: Partial<Row>) => setRows((l) => l.map((r) => (r.key === k ? { ...r, ...patch } : r)));
  const patchAnswer = (k: number, patch: Partial<Answer>) =>
    setAnswers((l) => l.map((a) => (a.key === k ? { ...a, ...patch } : a)));

  const { saving, error, submit } = useSave(() => {
    const common = { bodyMd: body, explanationMd: explanation };
    const input: TestInputRaw =
      kind === "closed"
        ? {
            kind,
            ...common,
            // Rows left empty at the end were never meant to be options.
            options: rows
              .filter((r) => r.text.trim() || r.correct)
              .map((r) => ({ id: r.id, bodyMd: r.text, isCorrect: r.correct })),
          }
        : {
            kind,
            ...common,
            answers: answers.map(({ text, matchMode, tolerance }) => ({
              text,
              matchMode,
              tolerance: matchMode === "number" && tolerance.trim() ? Number(tolerance.replace(",", ".")) : null,
            })),
          };
    return saveTestAction({ code: edit?.code ?? null, input });
  }, onSaved);

  return (
    <Frame title={edit ? `Test ${edit.code}` : "Yangi test"} onClose={onClose}>
      <form className="flex flex-col gap-3" onSubmit={submit}>
        <BodyEditor
          value={body}
          onChange={setBody}
          uploadPrefix="problems/draft"
          r2PublicUrl={r2Base}
          minHeight="84px"
          enableImageInsertion={false}
        />
        <div role="radiogroup" aria-label="Test turi" className="seg self-start max-md:w-full">
          {(["closed", "open"] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              data-active={kind === k}
              onClick={() => setKind(k)}
              className="max-md:h-10! max-md:flex-1 max-md:justify-center"
            >
              {k === "closed" ? "Variantli" : "Javob yoziladi"}
            </button>
          ))}
        </div>
        {kind === "closed" ? (
          <div role="radiogroup" aria-label="To'g'ri variant" className="flex flex-col gap-1.5">
            {rows.map((r, i) => {
              const letter = String.fromCharCode(65 + i);
              return (
                <div key={r.key} className="flex items-center gap-2">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={r.correct}
                    aria-label={`${letter} — to'g'ri variant`}
                    title="To'g'ri variant qilib belgilash"
                    onClick={() => setRows((l) => l.map((x) => ({ ...x, correct: x.key === r.key })))}
                    className={cn(
                      "mono flex size-8 shrink-0 items-center justify-center rounded-[8px] border text-[12px] max-md:size-11 [&_svg]:size-4",
                      r.correct ? "border-ok bg-ok text-bg" : "border-line2 text-ink3 hover:border-ok hover:text-ok"
                    )}
                  >
                    {r.correct ? <Check strokeWidth={3} aria-hidden /> : letter}
                  </button>
                  <FormulaInput
                    label={`${letter} variant`}
                    value={r.text}
                    onChange={(text) => patchRow(r.key, { text })}
                    onEnter={rows.length < 8 && i === rows.length - 1 ? () => setRows((l) => [...l, { key: nextKey(), text: "", correct: false }]) : undefined}
                  />
                  <button
                    type="button"
                    className="btn g ic sm shrink-0 max-md:size-11!"
                    aria-label={`${letter} variantni o'chirish`}
                    disabled={rows.length <= 2 || r.correct}
                    onClick={() => setRows((l) => l.filter((x) => x.key !== r.key))}
                  >
                    <X aria-hidden />
                  </button>
                </div>
              );
            })}
            {rows.length < 8 && (
              <button
                type="button"
                className="btn g sm self-start max-md:h-11!"
                onClick={() => setRows((l) => [...l, { key: nextKey(), text: "", correct: false }])}
              >
                <Plus aria-hidden />
                Variant
              </button>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            {answers.map((a, i) => (
              <div key={a.key} className="flex flex-wrap items-center gap-2">
                <input
                  aria-label={`${i + 1}-javob`}
                  placeholder={a.matchMode === "number" ? "0.5 yoki 1/2" : "To'g'ri javob"}
                  value={a.text}
                  onChange={(e) => patchAnswer(a.key, { text: e.target.value })}
                  className="inp min-w-0 flex-1 basis-[160px] max-md:h-11! max-md:text-base"
                />
                <select
                  aria-label="Tekshirish"
                  value={a.matchMode}
                  onChange={(e) => patchAnswer(a.key, { matchMode: e.target.value as Answer["matchMode"] })}
                  className={cn(SELECT, "w-auto!")}
                >
                  <option value="text">Matn</option>
                  <option value="number">Son</option>
                </select>
                {a.matchMode === "number" && (
                  <input
                    aria-label="Ruxsat etilgan xatolik"
                    inputMode="decimal"
                    placeholder="± xatolik"
                    value={a.tolerance}
                    onChange={(e) => patchAnswer(a.key, { tolerance: e.target.value })}
                    className="inp w-24! max-md:h-11! max-md:text-base"
                  />
                )}
                <button
                  type="button"
                  className="btn g ic sm max-md:size-11!"
                  aria-label={`${i + 1}-javobni o'chirish`}
                  disabled={answers.length <= 1}
                  onClick={() => setAnswers((l) => l.filter((x) => x.key !== a.key))}
                >
                  <X aria-hidden />
                </button>
              </div>
            ))}
            <button
              type="button"
              className="btn g sm self-start max-md:h-11!"
              onClick={() => setAnswers((l) => [...l, { key: nextKey(), text: "", matchMode: "text", tolerance: "" }])}
            >
              <Plus aria-hidden />
              Yana bir to&apos;g&apos;ri javob
            </button>
          </div>
        )}
        {explanation === null ? (
          <button type="button" className="btn g sm self-start max-md:h-11!" onClick={() => setExplanation("")}>
            <Plus aria-hidden />
            Izoh
          </button>
        ) : (
          <div className="flex flex-col gap-1.5">
            <p className="cap">Izoh</p>
            <BodyEditor
              value={explanation}
              onChange={setExplanation}
              uploadPrefix="problems/draft"
              r2PublicUrl={r2Base}
              minHeight="64px"
              enableImageInsertion={false}
            />
          </div>
        )}
        <SaveRow saving={saving} error={error} label={edit ? "Saqlash" : "Testni qo'shish"} />
      </form>
    </Frame>
  );
}

/** One line of markdown; its formulas are shown under it. */
function FormulaInput({
  label,
  value,
  onChange,
  onEnter,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  onEnter?: () => void;
}) {
  return (
    <div className="min-w-0 flex-1">
      <input
        aria-label={label}
        placeholder="Variant, formula: $x^2$"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          const inputs = [...e.currentTarget.closest("form")!.querySelectorAll<HTMLInputElement>("[role=radiogroup] input")];
          const next = inputs[inputs.indexOf(e.currentTarget) + 1];
          if (next) next.focus();
          else if (onEnter) {
            const form = e.currentTarget.closest("form")!;
            onEnter();
            requestAnimationFrame(() => [...form.querySelectorAll<HTMLInputElement>("[role=radiogroup] input")].at(-1)?.focus());
          }
        }}
        className="inp max-md:h-11! max-md:text-base"
      />
      {value.includes("$") && (
        <MarkdownPreview source={value} className="mt-1 px-3 text-[14px] [&_p]:my-0" />
      )}
    </div>
  );
}

/** The tags of the last problem written here: a series usually shares them. */
let lastTags = { sourceId: "", topicId: "", ageId: "" };

function ProblemPanel({ onClose, onSaved }: { onClose: () => void; onSaved: (item: BankView) => void }) {
  const { taxonomy, r2Base } = useEnv();
  const [body, setBody] = useState("");
  const [tags, setTags] = useState(lastTags);
  const { saving, error, submit } = useSave(
    () =>
      createCourseProblemAction({
        bodyMd: body,
        sourceId: tags.sourceId,
        topicIds: tags.topicId ? [tags.topicId] : [],
        ageCategoryIds: tags.ageId ? [tags.ageId] : [],
      }),
    (item) => {
      lastTags = tags;
      onSaved(item);
    }
  );
  const selects = [
    { key: "topicId", label: "Mavzu", items: taxonomy.topics.filter((t) => t.leaf) },
    { key: "sourceId", label: "Manba", items: taxonomy.sources.filter((s) => s.leaf) },
    { key: "ageId", label: "Yosh toifasi", items: taxonomy.ages },
  ] as const;
  return (
    <Frame title="Yangi masala" onClose={onClose}>
      <form className="flex flex-col gap-3" onSubmit={submit}>
        <BodyEditor
          value={body}
          onChange={setBody}
          uploadPrefix="problems/draft"
          r2PublicUrl={r2Base}
          minHeight="110px"
          enableImageInsertion={false}
        />
        <div className="grid gap-2 sm:grid-cols-3">
          {selects.map((s) => (
            <select
              key={s.key}
              aria-label={s.label}
              value={tags[s.key]}
              onChange={(e) => setTags((t) => ({ ...t, [s.key]: e.target.value }))}
              className={cn(SELECT, !tags[s.key] && "text-ink3!")}
            >
              <option value="">{s.label}…</option>
              {s.items.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                </option>
              ))}
            </select>
          ))}
        </div>
        <SaveRow saving={saving} error={error} label="Masalani qo'shish" />
      </form>
    </Frame>
  );
}
