import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getOwnerScope } from "@/lib/auth/scope";
import { getTestByCode } from "@/lib/tests/queries";
import { MarkdownPreview } from "@/components/markdown-preview";
import { Code } from "@/components/grafit";
import { PageHeader } from "../../_components/page-header";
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
    <div className="flex flex-col gap-6">
      <PageHeader
        crumbs={[{ label: "Testlar", href: "/admin/tests" }, { label: q.code }]}
        title="Testni tahrirlash"
        meta={
          <>
            <Code>{q.code}</Code>
            <span className={q.kind === "closed" ? "chip" : "chip a"}>
              {q.kind === "closed" ? "Yopiq · variantli" : "Ochiq · javob yoziladi"}
            </span>
          </>
        }
        actions={!readOnly ? <DeleteTestButton code={q.code} /> : undefined}
      />

      <div className="rise d1 grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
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

        <aside
          aria-label="Sinab ko'rish"
          className="card flex flex-col gap-4 p-4 sm:p-5 xl:sticky xl:top-6 xl:self-start"
        >
          <div className="flex flex-col gap-1">
            <p className="cap">Sinab ko&apos;rish</p>
            <p className="text-[12.5px] text-ink3">
              Saqlangan savolga o&apos;quvchi kabi javob bering.
            </p>
          </div>
          <div className="rounded-lg border border-line bg-bg p-3">
            <MarkdownPreview source={q.bodyMd} className="text-[14px]" />
          </div>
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
