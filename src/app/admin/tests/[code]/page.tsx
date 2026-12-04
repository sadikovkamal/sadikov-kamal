import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { getOwnerScope } from "@/lib/auth/scope";
import { getTestByCode } from "@/lib/tests/queries";
import { MarkdownPreview } from "@/components/markdown-preview";
import { TestForm } from "../test-form";
import { loadTestTaxonomy } from "../_taxonomy";
import { TryPanel } from "./try-panel";
import { DeleteTestButton } from "./delete-button";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ code: string }>;
}): Promise<Metadata> {
  const { code } = await params;
  return { title: `${code} — Testlar` };
}

export default async function EditTestPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { ownerId, readOnly } = await getOwnerScope();
  const { code } = await params;
  const [q, { topicsAvailable, ageCategoriesAvailable }] = await Promise.all([
    getTestByCode(ownerId, code),
    loadTestTaxonomy(ownerId),
  ]);
  if (!q) notFound();

  return (
    <div className="space-y-6">
      <header className="space-y-2 pb-5 border-b">
        <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-[11px] text-muted-foreground">
          <Link href="/admin/tests" className="hover:text-foreground transition-colors">
            Testlar
          </Link>
          <ChevronRight className="size-3" aria-hidden />
          <span className="font-mono tabular-nums text-foreground/80">{q.code}</span>
        </nav>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h1 className="font-display text-[34px] leading-[1.05] tracking-tight sm:text-[38px]">Testni tahrirlash</h1>
          {!readOnly && <DeleteTestButton code={q.code} />}
        </div>
      </header>

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_340px] gap-6">
        <TestForm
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

        <aside className="xl:sticky xl:top-6 xl:self-start rounded-2xl ring-1 ring-foreground/10 bg-card shadow-sm p-5 space-y-4">
          <div>
            <h2 className="text-sm font-semibold tracking-tight">Sinab ko&apos;rish</h2>
            <p className="text-xs text-muted-foreground mt-1">
              Saqlangan savolga o&apos;quvchi kabi javob bering.
            </p>
          </div>
          <MarkdownPreview source={q.bodyMd} className="text-sm" />
          <TryPanel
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
        </aside>
      </div>
    </div>
  );
}
