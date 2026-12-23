"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Check, Dices, ListChecks, Lock, Plus, Search, X } from "lucide-react";
import { EmptyState, Panel } from "@/components/grafit";
import { toast } from "@/components/toast";
import { useAction } from "@/components/use-action";
import type { AdminExamQuestion } from "@/lib/exams/admin";
import { formatPoints } from "@/lib/exams/rules";
import { cn } from "@/lib/utils";
import { searchBankAction, type BankItem } from "../../courses/_actions";
import { addQuestionsAction, addRandomAction, saveQuestionsAction, type QuestionsResult } from "../_actions";

type Q = AdminExamQuestion;
interface Topic {
  code: string;
  name: string;
}

const Preview = ({ html, className }: { html: string; className?: string }) => (
  // Escaped + KaTeX-rendered on the server (stripMarkdownToPreview).
  <span className={cn("line-clamp-2 text-[13.5px] text-ink", className)} dangerouslySetInnerHTML={{ __html: html }} />
);

/** The exam's questions: order, points, and picking more from the bank. */
export function Questions({
  examId,
  initial,
  frozen,
  topics,
}: {
  examId: string;
  initial: Q[];
  frozen: boolean;
  topics: Topic[];
}) {
  const [list, setList] = useState(initial);
  const { error, isPending, run } = useAction();
  const total = list.reduce((s, q) => s + q.points, 0);

  /** Run a write that answers with the new list; a refused one restores the old. */
  function change(next: Q[] | null, fn: () => Promise<QuestionsResult>) {
    const before = list;
    if (next) setList(next);
    run(async () => {
      const res = await fn();
      if ("error" in res) setList(before);
      else {
        setList(res.questions);
        if (res.added) toast(`${res.added} ta savol qo'shildi`);
      }
      return res;
    });
  }
  const save = (next: Q[]) =>
    change(next, () => saveQuestionsAction(examId, next.map(({ id, points }) => ({ id, points }))));
  const move = (i: number, by: number) => {
    const next = [...list];
    [next[i], next[i + by]] = [next[i + by]!, next[i]!];
    save(next);
  };

  return (
    <Panel
      title="Savollar"
      className="rise d1"
      actions={
        <span className="subtle tnum text-[12.5px]">
          {list.length} ta · {formatPoints(total)} ball
        </span>
      }
    >
      {frozen && (
        <p className="flex items-center gap-2 border-b border-line bg-s2 px-4 py-2.5 text-[13px] text-ink2">
          <Lock className="size-4 shrink-0" aria-hidden />
          O&apos;quvchilar boshlagan: savol va ballar endi o&apos;zgarmaydi.
        </p>
      )}
      {!frozen && list.length > 0 && <PointsForAll disabled={isPending} onApply={(points) => save(list.map((q) => ({ ...q, points })))} />}
      {list.length === 0 ? (
        <EmptyState icon={<ListChecks />} title="Savol qo'shing" className="py-9">
          Pastdan test bankini qidiring yoki mavzu bo&apos;yicha tasodifiy tanlang.
        </EmptyState>
      ) : (
        <ol className={cn("transition-opacity", isPending && "opacity-70")}>
          {list.map((q, i) => (
            <li key={q.id} className="flex items-start gap-3 border-b border-line px-4 py-3">
              <span className="mono subtle w-6 shrink-0 pt-0.5 text-right text-[12.5px]">{i + 1}</span>
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <Preview html={q.preview} />
                <span className="flex flex-wrap items-center gap-2 text-[12px]">
                  <a href={`/admin/tests/${q.code}`} target="_blank" rel="noreferrer" className="mono acc">
                    {q.code}
                  </a>
                  <span className="subtle">{q.kind === "closed" ? "variantli" : "javob yoziladi"}</span>
                  {q.level !== null && <span className="subtle">daraja {q.level}</span>}
                  {q.isPublic && (
                    <span className="text-warn" title="Ochiq to'plamda ham bor: tugaguncha u yerda yashirib turiladi">
                      public
                    </span>
                  )}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1 max-sm:flex-col max-sm:items-end">
                <PointsInput key={q.points} value={q.points} disabled={frozen || isPending} label={`${i + 1}-savol bali`} onSave={(points) => save(list.map((x) => (x.id === q.id ? { ...x, points } : x)))} />
                {!frozen && (
                  <span className="flex">
                    <IconButton label={`${i + 1}-savolni yuqoriga`} disabled={isPending || i === 0} onClick={() => move(i, -1)}>
                      <ArrowUp aria-hidden />
                    </IconButton>
                    <IconButton label={`${i + 1}-savolni pastga`} disabled={isPending || i === list.length - 1} onClick={() => move(i, 1)}>
                      <ArrowDown aria-hidden />
                    </IconButton>
                    <IconButton label={`${i + 1}-savolni olib tashlash`} disabled={isPending} onClick={() => save(list.filter((x) => x.id !== q.id))}>
                      <X aria-hidden />
                    </IconButton>
                  </span>
                )}
              </span>
            </li>
          ))}
        </ol>
      )}
      {error && (
        <p role="alert" className="border-b border-line px-4 py-2.5 text-[13px] text-err">
          {error}
        </p>
      )}
      {!frozen && (
        <AddQuestions
          known={new Set(list.map((q) => q.id))}
          topics={topics}
          pending={isPending}
          onAdd={(ids) => change(null, () => addQuestionsAction(examId, ids))}
          onRandom={(f) => change(null, () => addRandomAction(examId, f))}
        />
      )}
    </Panel>
  );
}

function IconButton({ label, ...rest }: { label: string } & React.ComponentProps<"button">) {
  return <button type="button" className="btn g ic size-10 sm:size-8" aria-label={label} title={label} {...rest} />;
}

const parsePoints = (s: string) => {
  const n = Number(s.trim().replace(",", "."));
  return s.trim() && Number.isFinite(n) && n > 0 && n <= 1000 ? n : null;
};

function PointsInput({ value, onSave, disabled, label }: { value: number; onSave: (n: number) => void; disabled: boolean; label: string }) {
  const [s, setS] = useState(formatPoints(value));
  const commit = () => {
    const n = parsePoints(s);
    if (n === null) setS(formatPoints(value));
    else if (n !== value) onSave(n);
  };
  return (
    <label className="flex items-center gap-1.5 text-[12.5px] text-ink3">
      <input
        value={s}
        onChange={(e) => setS(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        disabled={disabled}
        inputMode="decimal"
        aria-label={label}
        className="inp mono h-10 w-14 px-1 text-center text-base sm:h-8 sm:text-[13px]"
      />
      ball
    </label>
  );
}

function PointsForAll({ onApply, disabled }: { onApply: (n: number) => void; disabled: boolean }) {
  const [s, setS] = useState("");
  const n = parsePoints(s);
  return (
    <form
      className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5 text-[13px] text-ink2"
      onSubmit={(e) => {
        e.preventDefault();
        if (n === null) return;
        onApply(n);
        setS("");
      }}
    >
      <label className="flex items-center gap-2">
        Hammasiga bir xil ball
        <input value={s} onChange={(e) => setS(e.target.value)} inputMode="decimal" placeholder="1" className="inp mono h-10 w-16 px-1 text-center text-base sm:h-8 sm:text-[13px]" />
      </label>
      <button type="submit" className="btn sm max-sm:h-10" disabled={disabled || n === null}>
        Qo&apos;yish
      </button>
    </form>
  );
}

function AddQuestions({
  known,
  topics,
  pending,
  onAdd,
  onRandom,
}: {
  known: ReadonlySet<string>;
  topics: Topic[];
  pending: boolean;
  onAdd: (ids: string[]) => void;
  onRandom: (f: { count: string; topic: string; level: string }) => void;
}) {
  const [mode, setMode] = useState<"search" | "random">("search");
  const [q, setQ] = useState("");
  const [topic, setTopic] = useState("");
  const [level, setLevel] = useState("");
  const [count, setCount] = useState("10");
  const [items, setItems] = useState<BankItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    if (mode !== "search") return;
    const mine = ++seq.current;
    const t = setTimeout(async () => {
      const res = await searchBankAction({ q, kind: "test", topic }).catch(() => ({ error: "" }));
      if (mine !== seq.current) return;
      setFailed("error" in res);
      if ("items" in res) setItems(res.items);
    }, 300);
    return () => clearTimeout(t);
  }, [mode, q, topic]);

  const topicSelect = (
    <select value={topic} onChange={(e) => setTopic(e.target.value)} aria-label="Mavzu" className="inp h-11 text-base sm:h-9 sm:text-[13px]">
      <option value="">Barcha mavzular</option>
      {topics.map((t) => (
        <option key={t.code} value={t.code}>
          {t.name}
        </option>
      ))}
    </select>
  );
  const fresh = (items ?? []).filter((x) => !known.has(x.id));

  return (
    <section className="flex flex-col gap-3 bg-s2/50 p-4" aria-label="Savol qo'shish">
      <div className="seg max-sm:w-full max-sm:[&>button]:h-10 max-sm:[&>button]:flex-1 max-sm:[&>button]:justify-center" role="group" aria-label="Qo'shish usuli">
        <button type="button" aria-pressed={mode === "search"} data-active={mode === "search"} onClick={() => setMode("search")}>
          <Search className="mr-1.5 size-3.5" aria-hidden />
          Bankdan tanlash
        </button>
        <button type="button" aria-pressed={mode === "random"} data-active={mode === "random"} onClick={() => setMode("random")}>
          <Dices className="mr-1.5 size-3.5" aria-hidden />
          Tasodifiy
        </button>
      </div>
      {mode === "random" ? (
        <form
          className="grid grid-cols-2 gap-3 sm:grid-cols-[90px_minmax(0,1fr)_150px_auto] sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            onRandom({ count, topic, level });
          }}
        >
          <label className="lbl">
            Nechta
            <input type="number" min={1} max={100} required value={count} onChange={(e) => setCount(e.target.value)} className="inp h-11 text-base sm:h-9 sm:text-[13px]" />
          </label>
          <label className="lbl min-w-0 max-sm:order-3 max-sm:col-span-2">
            Mavzu
            {topicSelect}
          </label>
          <label className="lbl">
            Daraja
            <select value={level} onChange={(e) => setLevel(e.target.value)} className="inp h-11 text-base sm:h-9 sm:text-[13px]">
              <option value="">Farqi yo&apos;q</option>
              {[0, 1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="btn p h-11 max-sm:order-4 max-sm:col-span-2 sm:h-9" disabled={pending}>
            <Plus aria-hidden />
            Qo&apos;shish
          </button>
        </form>
      ) : (
        <>
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_220px]">
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Savol matni, kod yoki tashqi ID…"
              aria-label="Test bankidan qidirish"
              maxLength={200}
              className="inp h-11 text-base sm:h-9 sm:text-[13px]"
            />
            {topicSelect}
          </div>
          {failed ? (
            <p role="alert" className="text-[13px] text-err">
              Qidirib bo&apos;lmadi. Qayta urinib ko&apos;ring.
            </p>
          ) : !items ? (
            <div className="skel h-24" aria-label="Yuklanmoqda" />
          ) : items.length === 0 ? (
            <p className="muted py-3 text-center text-[13.5px]">Hech narsa topilmadi.</p>
          ) : (
            <>
              <ul className="card max-h-[380px] overflow-y-auto">
                {items.map((x) => {
                  const has = known.has(x.id);
                  return (
                    <li key={x.id} className="border-b border-line last:border-b-0">
                      <button
                        type="button"
                        disabled={has || pending}
                        onClick={() => onAdd([x.id])}
                        className="row-h flex min-h-12 w-full items-center gap-3 px-3.5 py-2.5 text-left disabled:cursor-default"
                      >
                        <span className="mono acc shrink-0 text-[12px]">{x.code}</span>
                        <Preview html={x.preview} className={cn("min-w-0 flex-1", has && "text-ink3")} />
                        {has ? <Check className="size-4 shrink-0 text-ok" aria-label="Qo'shilgan" /> : <Plus className="size-4 shrink-0 text-ink3" aria-label="Qo'shish" />}
                      </button>
                    </li>
                  );
                })}
              </ul>
              {fresh.length > 1 && (
                <button type="button" className="btn sm self-start max-sm:h-11 max-sm:w-full" disabled={pending} onClick={() => onAdd(fresh.map((x) => x.id))}>
                  <Plus aria-hidden />
                  Ko&apos;rinib turgan {fresh.length} tasini qo&apos;shish
                </button>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
