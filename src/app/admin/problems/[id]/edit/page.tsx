import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { topics, ageCategories, methods } from "@/db/schema";
import { getOwnerScope } from "@/lib/auth/scope";
import { getProblemByCode } from "@/lib/problems/queries";
import { listSourcesWithCounts } from "@/lib/taxonomy/queries";
import { getPublicUrl, getR2PublicUrlOrEmpty } from "@/lib/storage/r2";
import { ProblemForm } from "@/components/problem-form";
import { PageHeader } from "@/app/admin/_components/page-header";
import { Code } from "@/components/grafit";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id: code } = await params;
  return {
    title: `${code} tahrirlash — Admin`,
  };
}

export default async function EditProblemPage({
  params,
}: {
  // The dynamic segment is the problem's P####### code.
  params: Promise<{ id: string }>;
}) {
  const { ownerId } = await getOwnerScope();
  const { id: code } = await params;

  const [
    p,
    topicsAvailable,
    sourcesAvailable,
    ageCategoriesAvailable,
    methodsAvailable,
  ] = await Promise.all([
    getProblemByCode(ownerId, code),
    db.select().from(topics).where(eq(topics.ownerId, ownerId)).orderBy(topics.name),
    listSourcesWithCounts(ownerId),
    db
      .select()
      .from(ageCategories)
      .where(eq(ageCategories.ownerId, ownerId))
      .orderBy(ageCategories.code),
    db.select().from(methods).where(eq(methods.ownerId, ownerId)).orderBy(methods.code),
  ]);
  if (!p) notFound();

  return (
    <div className="flex max-w-5xl flex-col gap-6 sm:gap-8">
      <PageHeader
        crumbs={[
          { label: "Masalalar", href: "/admin/problems" },
          { label: p.code, href: `/admin/problems/${p.code}` },
          { label: "Tahrirlash" },
        ]}
        title="Masalani tahrirlash"
        meta={
          <>
            <Code href={`/admin/problems/${p.code}`}>{p.code}</Code>
            {p.source?.name && (
              <span className="subtle truncate text-[12.5px]">{p.source.name}</span>
            )}
          </>
        }
      />

      <ProblemForm
        mode="edit"
        problemId={p.code}
        defaultValues={{
          bodyMd: p.bodyMd,
          // Empty when the source was deleted: the form asks for one again.
          sourceId: p.sourceId ?? "",
          topicIds: p.topics.map((t) => t.id),
          ageCategoryIds: p.ageCategories.map((c) => c.id),
          methodIds: p.methods.map((m) => m.id),
          image: p.images[0]
            ? {
                storageKey: p.images[0].storageKey,
                publicUrl: getPublicUrl(p.images[0].storageKey),
                originalFilename: p.images[0].originalFilename,
                sizeBytes: p.images[0].sizeBytes,
                mimeType: p.images[0].mimeType,
              }
            : null,
        }}
        topicsAvailable={topicsAvailable}
        sourcesAvailable={sourcesAvailable}
        ageCategoriesAvailable={ageCategoriesAvailable}
        methodsAvailable={methodsAvailable}
        // R2 storage paths stay UUID-keyed — they're internal storage
        // keys, not URLs, so the human-facing code rename doesn't apply.
        uploadPrefix={`problems/${p.id}`}
        r2PublicUrl={getR2PublicUrlOrEmpty()}
      />
    </div>
  );
}
