"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Plus, X } from "lucide-react";
import { TopicTreePicker } from "@/components/problem-form-pickers/topic-tree-picker";
import { AgeCategoryGridPicker } from "@/components/problem-form-pickers/age-category-grid-picker";
import { cn } from "@/lib/utils";
import { toast } from "@/components/toast";
import { useUnsavedGuard } from "@/components/use-unsaved-guard";
import { actionErrorMessage } from "@/components/action-error";
import type { Topic, AgeCategory } from "@/db/schema";
import type { TestInputRaw } from "@/lib/tests/validate";
import { createTestAction, updateTestAction } from "./_actions";

// Same lazy, client-only editor the problem form uses.
const ProblemBodyEditor = dynamic(
  () => import("@/components/problem-body-editor").then((m) => m.ProblemBodyEditor),
  {
    ssr: false,
    loading: () => (
      <div className="flex min-h-[96px] items-center gap-2 rounded-lg border border-line2 bg-bg p-4 text-[13px] text-ink3">
        <span className="spin" aria-hidden />
        Muharrir yuklanmoqda…
      </div>
    ),
  }
);

type Kind = "closed" | "open";
type MatchMode = "text" | "number";
interface OptionRow { key: string; id?: string; bodyMd: string; isCorrect: boolean }
interface AnswerRow { key: string; text: string; matchMode: MatchMode; tolerance: string }

export interface TestFormValues {
  kind: Kind;
  bodyMd: string;
  explanationMd: string;
  topicIds: string[];
  ageCategoryIds: string[];
  options: { id?: string; bodyMd: string; isCorrect: boolean }[];
  answers: { text: string; matchMode: MatchMode; tolerance: number | null }[];
}

const newKey = () => crypto.randomUUID();
const MAX_OPTIONS = 8;

export function TestForm({
  code,
  defaultValues,
  topicsAvailable,
  ageCategoriesAvailable,
  readOnly = false,
}: {
  /** Set when editing. */
  code?: string;
  defaultValues: TestFormValues;
  topicsAvailable: Topic[];
  ageCategoriesAvailable: AgeCategory[];
  readOnly?: boolean;
}) {
  const router = useRouter();
  const [kind, setKind] = useState<Kind>(defaultValues.kind);
  const [bodyMd, setBodyMd] = useState(defaultValues.bodyMd);
  const [explanationMd, setExplanationMd] = useState(defaultValues.explanationMd);
  const [topicIds, setTopicIds] = useState(defaultValues.topicIds);
  const [ageCategoryIds, setAgeCategoryIds] = useState(defaultValues.ageCategoryIds);
  const [options, setOptions] = useState<OptionRow[]>(() =>
    (defaultValues.options.length
      ? defaultValues.options
      : [{ bodyMd: "", isCorrect: true }, { bodyMd: "", isCorrect: false }]
    ).map((o) => ({ ...o, key: newKey() }))
  );
  const [answers, setAnswers] = useState<AnswerRow[]>(() =>
    (defaultValues.answers.length
      ? defaultValues.answers
      : [{ text: "", matchMode: "text" as const, tolerance: null }]
    ).map((a) => ({ ...a, tolerance: a.tolerance?.toString() ?? "", key: newKey() }))
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  // Unsaved-changes guard: compare the editable state with what was last
  // loaded or saved (row keys are client-only and excluded).
  const snapshot = JSON.stringify([
    kind,
    bodyMd,
    explanationMd,
    topicIds,
    ageCategoryIds,
    options.map((o) => [o.bodyMd, o.isCorrect]),
    answers.map((a) => [a.text, a.matchMode, a.tolerance]),
  ]);
  const [cleanSnapshot, setCleanSnapshot] = useState(snapshot);
  const dirty = snapshot !== cleanSnapshot;
  // Creating ends in a redirect; stand down while that save is in flight.
  useUnsavedGuard(dirty && !readOnly && !saving);

  const patchOption = (key: string, patch: Partial<OptionRow>) =>
    setOptions((xs) => xs.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const patchAnswer = (key: string, patch: Partial<AnswerRow>) =>
    setAnswers((xs) => xs.map((x) => (x.key === key ? { ...x, ...patch } : x)));

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const common = { bodyMd, explanationMd, topicIds, ageCategoryIds };
    const input: TestInputRaw =
      kind === "closed"
        ? {
            kind,
            ...common,
            options: options.map(({ id, bodyMd, isCorrect }) => ({ id, bodyMd, isCorrect })),
          }
        : {
            kind,
            ...common,
            answers: answers.map((a) => ({
              text: a.text,
              matchMode: a.matchMode,
              tolerance:
                a.matchMode === "number" && a.tolerance.trim()
                  ? Number(a.tolerance.replace(",", "."))
                  : null,
            })),
          };
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const res = code ? await updateTestAction(code, input) : await createTestAction(input);
      if (res && "error" in res) setError(res.error);
      else if (code) {
        // Options were sent in state order; adopt their ids (new ones got one).
        const ids = res?.optionIds ?? [];
        setOptions((xs) => xs.map((x, i) => ({ ...x, id: ids[i] ?? x.id })));
        setSaved(true);
        setCleanSnapshot(snapshot);
        toast("Saqlandi");
        router.refresh();
      }
    } catch (err) {
      // redirect() after create surfaces as a thrown NEXT_REDIRECT.
      if ((err as { digest?: unknown })?.digest?.toString().startsWith("NEXT_REDIRECT")) throw err;
      setError(actionErrorMessage(err, "Saqlab bo'lmadi"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex min-w-0 flex-col gap-4" aria-busy={saving}>
      <section className="card flex flex-col gap-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SectionLabel>Turi</SectionLabel>
          <div role="radiogroup" aria-label="Test turi" className="seg max-sm:w-full">
            {(["closed", "open"] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={kind === k}
                data-active={kind === k}
                onClick={() => setKind(k)}
                className="max-sm:h-10! max-sm:flex-1 max-sm:justify-center"
              >
                {k === "closed" ? "Yopiq (variantli)" : "Ochiq (javob yoziladi)"}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <SectionLabel>Savol matni</SectionLabel>
          <ProblemBodyEditor
            value={bodyMd}
            onChange={setBodyMd}
            uploadPrefix="problems/draft"
            minHeight="160px"
            enableImageInsertion={false}
          />
        </div>
      </section>

      {kind === "closed" ? (
        <section className="card flex flex-col gap-3 p-4 sm:p-5">
          <SectionLabel>Variantlar · to&apos;g&apos;risini belgilang</SectionLabel>
          <div role="radiogroup" aria-label="To'g'ri variant" className="flex flex-col gap-2">
            {options.map((o, i) => {
              const letter = String.fromCharCode(65 + i);
              return (
                <div
                  key={o.key}
                  className={cn(
                    "flex items-start gap-2 rounded-[10px] border p-2 transition-colors sm:gap-3",
                    o.isCorrect ? "border-ok bg-ok-soft" : "border-line2"
                  )}
                >
                  <label
                    className="flex min-h-11 shrink-0 cursor-pointer items-center gap-2 pl-1 has-focus-visible:rounded-md has-focus-visible:outline-2 has-focus-visible:outline-acc-ink sm:min-h-10"
                    title="To'g'ri javob sifatida belgilash"
                  >
                    <input
                      type="radio"
                      name="correct-option"
                      checked={o.isCorrect}
                      onChange={() =>
                        setOptions((xs) => xs.map((x) => ({ ...x, isCorrect: x.key === o.key })))
                      }
                      className="sr-only"
                    />
                    <span
                      aria-hidden
                      className={cn(
                        "mono flex size-6 items-center justify-center rounded-md border text-[12px]",
                        o.isCorrect ? "border-ok bg-ok text-bg" : "border-line2 text-ink3"
                      )}
                    >
                      {letter}
                    </span>
                    <span className="sr-only">
                      {letter} variant{o.isCorrect ? " — to'g'ri" : ""}
                    </span>
                  </label>
                  <div className="min-w-0 flex-1">
                    <ProblemBodyEditor
                      value={o.bodyMd}
                      onChange={(v) => patchOption(o.key, { bodyMd: v })}
                      uploadPrefix="problems/draft"
                      minHeight="48px"
                      enableImageInsertion={false}
                    />
                    {o.isCorrect && (
                      <span className="chip ok mt-1.5">
                        <span className="dot" aria-hidden />
                        To&apos;g&apos;ri
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    className="btn g ic max-sm:size-11 sm:mt-0.5"
                    aria-label={`${letter} variantni o'chirish`}
                    disabled={options.length <= 2}
                    onClick={() => setOptions((xs) => xs.filter((x) => x.key !== o.key))}
                  >
                    <X aria-hidden />
                  </button>
                </div>
              );
            })}
          </div>
          <button
            type="button"
            className="btn sm g self-start max-sm:h-11"
            disabled={options.length >= MAX_OPTIONS}
            onClick={() => setOptions((xs) => [...xs, { key: newKey(), bodyMd: "", isCorrect: false }])}
          >
            <Plus aria-hidden />
            Variant qo&apos;shish
          </button>
        </section>
      ) : (
        <section className="card flex flex-col gap-3 p-4 sm:p-5">
          <SectionLabel>Qabul qilinadigan javoblar</SectionLabel>
          <div className="flex flex-col gap-2">
            {answers.map((a, i) => (
              <div
                key={a.key}
                className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 rounded-[10px] border border-dashed border-line2 p-2.5 sm:flex sm:flex-wrap sm:items-center sm:border-0 sm:p-0"
              >
                <input
                  aria-label={`${i + 1}-javob`}
                  value={a.text}
                  onChange={(e) => patchAnswer(a.key, { text: e.target.value })}
                  placeholder={a.matchMode === "number" ? "masalan 0.5 yoki 1/2" : "Javob"}
                  className="inp mono col-span-2 h-11 text-base sm:h-9 sm:min-w-[180px] sm:flex-1 md:text-sm"
                />
                <div className="flex min-w-0 gap-2">
                  <select
                    aria-label="Tekshirish rejimi"
                    value={a.matchMode}
                    onChange={(e) => patchAnswer(a.key, { matchMode: e.target.value as MatchMode })}
                    className="inp h-11 w-auto text-base sm:h-9 md:text-sm"
                  >
                    <option value="text">Matn</option>
                    <option value="number">Son</option>
                  </select>
                  {a.matchMode === "number" && (
                    <input
                      aria-label="Ruxsat etilgan xatolik"
                      inputMode="decimal"
                      value={a.tolerance}
                      onChange={(e) => patchAnswer(a.key, { tolerance: e.target.value })}
                      placeholder="± xatolik"
                      className="inp mono h-11 w-28 min-w-0 text-base sm:h-9 md:text-sm"
                    />
                  )}
                </div>
                <button
                  type="button"
                  className="btn g ic justify-self-end max-sm:size-11"
                  aria-label={`${i + 1}-javobni o'chirish`}
                  disabled={answers.length <= 1}
                  onClick={() => setAnswers((xs) => xs.filter((x) => x.key !== a.key))}
                >
                  <X aria-hidden />
                </button>
              </div>
            ))}
          </div>
          <p className="text-[12.5px] text-ink3">
            Matn: katta-kichik harf va ortiqcha bo&apos;shliqlar farqlanmaydi. Son:{" "}
            <span className="mono">0,5 = 0.5 = 1/2</span>.
          </p>
          <button
            type="button"
            className="btn sm g self-start max-sm:h-11"
            onClick={() =>
              setAnswers((xs) => [...xs, { key: newKey(), text: "", matchMode: "text", tolerance: "" }])
            }
          >
            <Plus aria-hidden />
            Javob qo&apos;shish
          </button>
        </section>
      )}

      <section className="card flex flex-col gap-2 p-4 sm:p-5">
        <div className="flex items-baseline gap-2">
          <SectionLabel>Izoh</SectionLabel>
          <span className="text-[12px] text-ink3">ixtiyoriy</span>
        </div>
        <ProblemBodyEditor
          value={explanationMd}
          onChange={setExplanationMd}
          uploadPrefix="problems/draft"
          minHeight="80px"
          enableImageInsertion={false}
        />
      </section>

      <section className="card flex flex-col gap-5 p-4 sm:p-5">
        <div className="flex flex-col gap-2">
          <SectionLabel htmlFor="test-topics">Mavzular</SectionLabel>
          <TopicTreePicker
            id="test-topics"
            available={topicsAvailable}
            value={topicIds}
            onChange={setTopicIds}
          />
        </div>
        <div className="flex flex-col gap-2">
          <SectionLabel id="test-age-categories-label">Yosh toifasi</SectionLabel>
          <AgeCategoryGridPicker
            labelledBy="test-age-categories-label"
            available={ageCategoriesAvailable}
            value={ageCategoryIds}
            onChange={setAgeCategoryIds}
          />
        </div>
      </section>

      <footer className="flex flex-col gap-2 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        <div className="min-w-0 flex-1 text-[13px]" aria-live="polite">
          {error && (
            <p role="alert" className="text-err">
              {error}
            </p>
          )}
          {saved && !dirty && !error && (
            <span className="chip ok">
              <span className="dot" aria-hidden />
              Saqlandi
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            className="btn g max-sm:h-11 max-sm:flex-1"
            onClick={() => {
              if (
                dirty &&
                !readOnly &&
                !window.confirm("Saqlanmagan o'zgarishlar bor. Sahifadan chiqilsinmi?")
              ) {
                return;
              }
              router.back();
            }}
            disabled={saving}
          >
            Bekor qilish
          </button>
          <button
            type="submit"
            className="btn p min-w-32 max-sm:h-11 max-sm:flex-1"
            disabled={saving || readOnly}
          >
            {saving && <span className="spin border-white/35 border-t-white" aria-hidden />}
            {saving ? "Saqlanmoqda" : code ? "Saqlash" : "Yaratish"}
          </button>
        </div>
      </footer>
    </form>
  );
}

function SectionLabel({
  children,
  id,
  htmlFor,
}: {
  children: React.ReactNode;
  id?: string;
  /** Pairs the label with a control (a picker's trigger button). */
  htmlFor?: string;
}) {
  if (htmlFor) {
    return (
      <label id={id} htmlFor={htmlFor} className="cap">
        {children}
      </label>
    );
  }
  return (
    <h3 id={id} className="cap">
      {children}
    </h3>
  );
}
