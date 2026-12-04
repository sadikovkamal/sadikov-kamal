import { MarkdownPreview } from "@/components/markdown-preview";
import type { getTestByCode } from "@/lib/tests/queries";
import type { AgeCategory, Topic } from "@/db/schema";
import { TestForm } from "../test-form";
import { TryPanel } from "./try-panel";

type Test = NonNullable<Awaited<ReturnType<typeof getTestByCode>>>;

/** The saved test's edit form. Shared by the full page and the list's split pane. */
export function TestEditorForm({
  q,
  readOnly,
  topicsAvailable,
  ageCategoriesAvailable,
}: {
  q: Test;
  readOnly: boolean;
  topicsAvailable: Topic[];
  ageCategoriesAvailable: AgeCategory[];
}) {
  return (
    <TestForm
      // Remount when another test is selected in the split view.
      key={q.code}
      code={q.code}
      readOnly={readOnly}
      defaultValues={{
        kind: q.kind,
        bodyMd: q.bodyMd,
        explanationMd: q.explanationMd ?? "",
        topicIds: q.topicIds,
        ageCategoryIds: q.ageCategoryIds,
        options: q.options.map((o) => ({ id: o.id, bodyMd: o.bodyMd, isCorrect: o.isCorrect })),
        answers: q.answers.map((a) => ({
          text: a.answerText,
          matchMode: a.matchMode,
          tolerance: a.tolerance,
        })),
      }}
      topicsAvailable={topicsAvailable}
      ageCategoriesAvailable={ageCategoriesAvailable}
    />
  );
}

/** "Sinab ko'rish": the saved question answered as a student would. */
export function TestTryCard({ q, className }: { q: Test; className?: string }) {
  return (
    <div className={className}>
      <div>
        <h2 className="font-mono text-[11px] tracking-[0.14em] text-gold-strong uppercase">Sinab ko&apos;rish</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Saqlangan savolga o&apos;quvchi kabi javob bering.
        </p>
      </div>
      <MarkdownPreview source={q.bodyMd} className="text-sm" />
      <TryPanel
        key={q.code}
        code={q.code}
        options={
          q.kind === "closed"
            ? q.options.map((o) => ({
                id: o.id,
                label: <MarkdownPreview source={o.bodyMd} className="text-sm [&_p]:my-0" />,
              }))
            : null
        }
      />
    </div>
  );
}
