"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
      <div className="rounded-xl ring-1 ring-foreground/10 bg-card p-4 min-h-[96px] text-muted-foreground text-sm">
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
    <form onSubmit={onSubmit} className="space-y-6">
      <section className="space-y-3">
        <SectionLabel>Turi</SectionLabel>
        <div role="radiogroup" aria-label="Test turi" className="inline-flex rounded-lg ring-1 ring-foreground/10 p-0.5">
          {(["closed", "open"] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              onClick={() => setKind(k)}
              className={cn(
                "h-7 px-3 rounded-md text-[13px] transition-colors",
                kind === k
                  ? "bg-[var(--accent-brand)]/10 text-[var(--accent-brand-strong)] font-medium"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {k === "closed" ? "Yopiq (variantli)" : "Ochiq (javob yoziladi)"}
            </button>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <SectionLabel>Savol matni</SectionLabel>
        <ProblemBodyEditor
          value={bodyMd}
          onChange={setBodyMd}
          uploadPrefix="problems/draft"
          minHeight="160px"
          enableImageInsertion={false}
        />
      </section>

      {kind === "closed" ? (
        <section className="space-y-3">
          <SectionLabel>Variantlar (to&apos;g&apos;risini belgilang)</SectionLabel>
          <div role="radiogroup" aria-label="To'g'ri variant" className="space-y-3">
            {options.map((o, i) => (
              <div key={o.key} className="flex items-start gap-3">
                <label className="flex items-center gap-1.5 pt-3 text-xs font-medium shrink-0 cursor-pointer">
                  <input
                    type="radio"
                    name="correct-option"
                    checked={o.isCorrect}
                    onChange={() =>
                      setOptions((xs) => xs.map((x) => ({ ...x, isCorrect: x.key === o.key })))
                    }
                    className="accent-[var(--accent-brand)]"
                  />
                  {String.fromCharCode(65 + i)}
                </label>
                <div className="flex-1 min-w-0">
                  <ProblemBodyEditor
                    value={o.bodyMd}
                    onChange={(v) => patchOption(o.key, { bodyMd: v })}
                    uploadPrefix="problems/draft"
                    minHeight="48px"
                    enableImageInsertion={false}
                  />
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`${String.fromCharCode(65 + i)} variantni o'chirish`}
                  disabled={options.length <= 2}
                  onClick={() => setOptions((xs) => xs.filter((x) => x.key !== o.key))}
                  className="mt-2"
                >
                  <X />
                </Button>
              </div>
            ))}
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={options.length >= MAX_OPTIONS}
            onClick={() => setOptions((xs) => [...xs, { key: newKey(), bodyMd: "", isCorrect: false }])}
          >
            <Plus data-icon="inline-start" />
            Variant qo&apos;shish
          </Button>
        </section>
      ) : (
        <section className="space-y-3">
          <SectionLabel>Qabul qilinadigan javoblar</SectionLabel>
          <div className="space-y-2">
            {answers.map((a, i) => (
              <div key={a.key} className="flex flex-wrap items-center gap-2">
                <Input
                  aria-label={`${i + 1}-javob`}
                  value={a.text}
                  onChange={(e) => patchAnswer(a.key, { text: e.target.value })}
                  placeholder={a.matchMode === "number" ? "masalan 0.5 yoki 1/2" : "Javob"}
                  className="flex-1 min-w-[180px]"
                />
                <select
                  aria-label="Tekshirish rejimi"
                  value={a.matchMode}
                  onChange={(e) => patchAnswer(a.key, { matchMode: e.target.value as MatchMode })}
                  className="h-8 rounded-lg border border-input bg-transparent px-2 text-sm"
                >
                  <option value="text">Matn</option>
                  <option value="number">Son</option>
                </select>
                {a.matchMode === "number" && (
                  <Input
                    aria-label="Ruxsat etilgan xatolik"
                    inputMode="decimal"
                    value={a.tolerance}
                    onChange={(e) => patchAnswer(a.key, { tolerance: e.target.value })}
                    placeholder="± xatolik"
                    className="w-28"
                  />
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`${i + 1}-javobni o'chirish`}
                  disabled={answers.length <= 1}
                  onClick={() => setAnswers((xs) => xs.filter((x) => x.key !== a.key))}
                >
                  <X />
                </Button>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            Matn: katta-kichik harf va ortiqcha bo&apos;shliqlar farqlanmaydi. Son: 0,5 = 0.5 = 1/2.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              setAnswers((xs) => [...xs, { key: newKey(), text: "", matchMode: "text", tolerance: "" }])
            }
          >
            <Plus data-icon="inline-start" />
            Javob qo&apos;shish
          </Button>
        </section>
      )}

      <section className="space-y-3">
        <div className="flex items-baseline gap-2">
          <SectionLabel>Izoh</SectionLabel>
          <span className="text-[11px] text-muted-foreground italic">ixtiyoriy</span>
        </div>
        <ProblemBodyEditor
          value={explanationMd}
          onChange={setExplanationMd}
          uploadPrefix="problems/draft"
          minHeight="80px"
          enableImageInsertion={false}
        />
      </section>

      <section className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="test-topics">Mavzular</Label>
          <TopicTreePicker
            id="test-topics"
            available={topicsAvailable}
            value={topicIds}
            onChange={setTopicIds}
          />
        </div>
        <div className="space-y-2">
          <Label id="test-age-categories-label">Yosh toifasi</Label>
          <AgeCategoryGridPicker
            labelledBy="test-age-categories-label"
            available={ageCategoriesAvailable}
            value={ageCategoryIds}
            onChange={setAgeCategoryIds}
          />
        </div>
      </section>

      <footer className="pt-4 border-t flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 text-sm">
          {error && (
            <p role="alert" className="text-destructive break-words">
              {error}
            </p>
          )}
          {saved && !dirty && !error && (
            <p className="text-muted-foreground">Saqlandi</p>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="ghost"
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
          </Button>
          <Button type="submit" disabled={saving || readOnly}>
            {saving ? "Saqlanmoqda…" : code ? "Saqlash" : "Yaratish"}
          </Button>
        </div>
      </footer>
    </form>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="text-[10px] uppercase tracking-wider font-medium text-muted-foreground">
      {children}
    </h3>
  );
}
