import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { ageCategories, sources, topics, methods } from "@/db/schema";
import { getOwnerScope } from "@/lib/auth/scope";
import { listProblems } from "@/lib/problems/queries";
import { Button } from "@/components/ui/button";
import { parseSearchParams } from "./_url-state";
import { ProblemsList } from "./problems-list";
import { ProblemsFilterBar } from "./filters";
import { PageHeader } from "../_components/page-header";

export const metadata: Metadata = {
  title: "Masalalar — Admin",
  description: "Masalalar ro'yxati va filtrlash.",
};

export default async function ProblemsListPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { ownerId } = await getOwnerScope();
  const sp = await searchParams;

  const usp = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    if (v === undefined) continue;
    if (Array.isArray(v)) {
      v.forEach((x) => {
        const existing = usp.get(k);
        usp.set(k, existing ? `${existing},${x}` : x);
      });
    } else {
      usp.set(k, v);
    }
  }
  const { filters, sort, page, pageSize } = parseSearchParams(usp);

  // Fetch the filter dictionaries alongside the page rows. All three
  // taxonomies are small (low hundreds of rows), so it's cheaper to
  // ship the full list to the client and filter in-memory than to
  // round-trip per popover open.
  const [
    { rows, total },
    sourcesAvailable,
    ageCategoriesAvailable,
    topicsAvailable,
    methodsAvailable,
  ] = await Promise.all([
    listProblems(ownerId, filters, sort, page, pageSize),
    db
      .select({
        id: sources.id,
        code: sources.code,
        name: sources.name,
        parentId: sources.parentId,
      })
      .from(sources)
      .where(eq(sources.ownerId, ownerId))
      .orderBy(sources.code),
    db
      .select({
        id: ageCategories.id,
        code: ageCategories.code,
        name: ageCategories.name,
      })
      .from(ageCategories)
      .where(eq(ageCategories.ownerId, ownerId))
      .orderBy(ageCategories.code),
    db
      .select({
        id: topics.id,
        code: topics.code,
        name: topics.name,
        parentId: topics.parentId,
      })
      .from(topics)
      .where(eq(topics.ownerId, ownerId))
      .orderBy(topics.name),
    db
      .select({
        id: methods.id,
        code: methods.code,
        name: methods.name,
        parentId: methods.parentId,
      })
      .from(methods)
      .where(eq(methods.ownerId, ownerId))
      .orderBy(methods.name),
  ]);

  return (
    // Pin the whole page to the viewport so internal scroll lives inside
    // the cards list, not the document. The height calc subtracts the
    // admin layout's vertical padding (py-6 = 3rem, lg:py-8 = 4rem).
    <div className="flex flex-col gap-5 h-[calc(100dvh-3rem)] lg:h-[calc(100dvh-4rem)] min-h-0">
      <PageHeader
        eyebrow="Kontent"
        title="Masalalar"
        subtitle={`Jami ${total.toLocaleString("en-US").replace(/,/g, " ")} ta`}
        actions={
          <Button
            size="sm"
            nativeButton={false}
            render={
              <Link href="/admin/problems/new">
                <Plus data-icon="inline-start" />
                Yangi masala
              </Link>
            }
          />
        }
      />

      <ProblemsFilterBar
        sourcesAvailable={sourcesAvailable}
        ageCategoriesAvailable={ageCategoriesAvailable}
        topicsAvailable={topicsAvailable}
        methodsAvailable={methodsAvailable}
        sort={sort}
      />

      <ProblemsList
        rows={rows}
        total={total}
        page={page}
        pageSize={pageSize}
        sourcesAvailable={sourcesAvailable}
        ageCategoriesAvailable={ageCategoriesAvailable}
        topicsAvailable={topicsAvailable}
        methodsAvailable={methodsAvailable}
      />
    </div>
  );
}
