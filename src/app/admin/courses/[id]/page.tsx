import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { sources } from "@/db/schema";
import { getOwnerScope } from "@/lib/auth/scope";
import { getCourseDoc } from "@/lib/courses/doc-ops";
import { getR2PublicUrlOrEmpty } from "@/lib/storage/r2";
import { loadTestTaxonomy } from "../../tests/_taxonomy";
import type { Taxonomy } from "./_editor/controls";
import { CourseDoc } from "./_editor/course-doc";

export const metadata: Metadata = { title: "Kurs tuzilmasi — Admin" };

/** Groups can't hold problems, only their leaves can. */
function withLeaf<T extends { id: string; parentId: string | null }>(rows: T[]) {
  const parents = new Set(rows.map((r) => r.parentId));
  return rows.map((r) => ({ ...r, leaf: !parents.has(r.id) }));
}

export default async function CourseEditorPage({ params }: { params: Promise<{ id: string }> }) {
  const { ownerId } = await getOwnerScope();
  const { id } = await params;
  const [course, { topicsAvailable, ageCategoriesAvailable }, sourceRows] = await Promise.all([
    getCourseDoc(ownerId, id),
    loadTestTaxonomy(ownerId),
    db
      .select({ id: sources.id, name: sources.name, parentId: sources.parentId })
      .from(sources)
      .where(eq(sources.ownerId, ownerId))
      .orderBy(sources.name),
  ]);
  if (!course) notFound();
  const taxonomy: Taxonomy = {
    topics: withLeaf(topicsAvailable).map((t) => ({ id: t.id, code: t.code, name: t.name, leaf: t.leaf })),
    ages: ageCategoriesAvailable.map((a) => ({ id: a.id, code: a.code, name: a.name })),
    sources: withLeaf(sourceRows).map((s) => ({ id: s.id, name: s.name, leaf: s.leaf })),
  };
  return <CourseDoc key={id} course={course} r2Base={getR2PublicUrlOrEmpty()} taxonomy={taxonomy} />;
}
