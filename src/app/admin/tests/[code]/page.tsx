import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getOwnerScope } from "@/lib/auth/scope";
import { getTestByCode } from "@/lib/tests/queries";
import { MarkdownPreview } from "@/components/markdown-preview";
import { getR2PublicUrlOrEmpty } from "@/lib/storage/r2";
import { resolveImageRefs } from "@/lib/storage/image-ref";
import { Code } from "@/components/grafit";
import { PageHeader } from "../../_components/page-header";
import { VisibilityButton } from "../../_components/visibility";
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
  const { ownerId } = await getOwnerScope();
  const { code } = await params;
  const [q, { topicsAvailable, ageCategoriesAvailable }] = await Promise.all([
    getTestByCode(ownerId, code),
    loadTestTaxonomy(ownerId),
  ]);
  if (!q) notFound();
  // Imported questions may hold `r2:` image refs (tests ZIP import).
  const r2Base = getR2PublicUrlOrEmpty();
  const md = (s: string) => resolveImageRefs(s, r2Base);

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
        actions={
          <>
            <VisibilityButton kind="test" id={q.id} code={q.code} isPublic={q.isPublic} />
            <DeleteTestButton code={q.code} />
          </>
        }
      />

      <div className="rise d1 grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <TestForm
          code={q.code}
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
            <MarkdownPreview source={md(q.bodyMd)} className="text-[14px]" />
          </div>
          {(q.source || q.level !== null || q.externalId) && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12.5px]">
              {q.source && (
                <>
                  <dt className="subtle">Manba</dt>
                  <dd className="text-ink2">
                    <span className="mono">{q.source.code}</span> · {q.source.name}
                  </dd>
                </>
              )}
              {q.level !== null && (
                <>
                  <dt className="subtle">Daraja</dt>
                  <dd className="mono text-ink2">{q.level}</dd>
                </>
              )}
              {q.externalId && (
                <>
                  <dt className="subtle">Tashqi ID</dt>
                  <dd className="mono break-all text-ink2">{q.externalId}</dd>
                </>
              )}
            </dl>
          )}
          {q.originalMd && (
            <details className="rounded-lg border border-line px-3 py-2">
              <summary className="cap cursor-pointer select-none">
                Asl matn{q.originalLang && <span className="mono ml-2 normal-case text-ink3">{q.originalLang}</span>}
              </summary>
              <MarkdownPreview source={md(q.originalMd)} className="mt-2 text-[14px]" />
            </details>
          )}
          <TryPanel
            code={q.code}
            options={
              q.kind === "closed"
                ? q.options.map((o) => ({
                    id: o.id,
                    label: <MarkdownPreview source={md(o.bodyMd)} className="text-sm [&_p]:my-0" />,
                  }))
                : null
            }
          />
        </aside>
      </div>
    </div>
  );
}
