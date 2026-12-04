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
import { isReadOnlyError, READ_ONLY_MESSAGE } from "@/lib/auth/read-only";
import type { Topic, AgeCategory } from "@/db/schema";
import type { TestInputRaw } from "@/lib/tests/validate";
import { createTestAction, updateTestAction } from "./_actions";

// Same lazy, client-only editor the problem form uses.
const ProblemBodyEditor = dynamic(
  () => import("@/components/problem-body-editor").then((m) => m.ProblemBodyEditor),
  {
    ssr: false,
    loading: () => (
      <div className="rounded-2xl ring-1 ring-foreground/10 bg-card p-4 min-h-[96px] text-muted-foreground text-sm">
        Loading editor…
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
        router.refresh();
      }
    } catch (err) {
      // redirect() after create surfaces as a thrown NEXT_REDIRECT.
      if ((err as { digest?: unknown })?.digest?.toString().startsWith("NEXT_REDIRECT")) throw err;
      setError(
        isReadOnlyError(err)
          ? READ_ONLY_MESSAGE
          : err instanceof Error
            ? err.message
            : "Saqlab bo'lmadi"
      );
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
          <div role="radiogroup" aria-label="To'g'ri variant" className="space-y-2">
            {options.map((o, i) => (
              <div
                key={o.key}
                className={cn(
                  "group/opt flex items-start gap-3 rounded-xl px-3 py-1.5 ring-1 transition-colors",
                  o.isCorrect
                    ? "bg-success-soft/70 ring-success/40"
                    : "bg-card ring-foreground/10 focus-within:ring-accent-brand/40"
                )}
              >
                <label className="flex shrink-0 cursor-pointer items-center gap-2 pt-2">
                  <input
                    type="radio"
                    name="correct-option"
                    checked={o.isCorrect}
                    onChange={() =>
                      setOptions((xs) => xs.map((x) => ({ ...x, isCorrect: x.key === o.key })))
                    }
                    className="size-4 accent-[var(--success)]"
                    aria-label={`${String.fromCharCode(65 + i)} — to'g'ri javob`}
                  />
                  <span
                    className={cn(
                      "flex size-6 items-center justify-center rounded-md text-xs font-semibold",
                      o.isCorrect ? "bg-success text-white" : "bg-muted text-foreground"
                    )}
                    aria-hidden
                  >
                    {String.fromCharCode(65 + i)}
                  </span>
                </label>
                <div className="min-w-0 flex-1">
                  <ProblemBodyEditor
                    value={o.bodyMd}
                    onChange={(v) => patchOption(o.key, { bodyMd: v })}
                    uploadPrefix="problems/draft"
                    minHeight="36px"
                    variant="inline"
                    ariaLabel={`${String.fromCharCode(65 + i)} variant`}
                    enableImageInsertion={false}
                  />
                </div>
                {o.isCorrect && <span className="shrink-0 pt-2.5 text-xs font-medium text-success">To&apos;g&apos;ri</span>}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`${String.fromCharCode(65 + i)} variantni o'chirish`}
                  disabled={options.length <= 2}
                  onClick={() => setOptions((xs) => xs.filter((x) => x.key !== o.key))}
                  className="mt-1.5 shrink-0 opacity-60 group-hover/opt:opacity-100"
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
          <Label>Mavzular</Label>
          <TopicTreePicker available={topicsAvailable} value={topicIds} onChange={setTopicIds} />
        </div>
        <div className="space-y-2">
          <Label>Yosh toifasi</Label>
          <AgeCategoryGridPicker
            available={ageCategoriesAvailable}
            value={ageCategoryIds}
            onChange={setAgeCategoryIds}
          />
        </div>
      </section>

      <footer className="pt-4 border-t flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1 text-sm" aria-live="polite">
          {error && <p className="text-destructive">{error}</p>}
          {saved && <p className="text-muted-foreground">Saqlandi</p>}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button type="button" variant="ghost" onClick={() => router.back()} disabled={saving}>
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
