import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Plus } from "lucide-react";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { ageCategories, sources, topics, methods } from "@/db/schema";
import { getOwnerScope } from "@/lib/auth/scope";
import { listProblems } from "@/lib/problems/queries";
import { parseSearchParams } from "./_url-state";
import { ProblemsList } from "./problems-list";
import { ProblemsFilterBar } from "./filters";
import { PageHeader } from "../_components/page-header";
import { VisibilityBar } from "../_components/visibility-bar";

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

  // A page past the end (rows deleted since, or a stale ?page=9) would show
  // "nothing found" with no pagination to escape by — go to the last page.
  if (page > 1 && rows.length === 0) {
    const lastPage = Math.max(1, Math.ceil(total / pageSize));
    if (lastPage > 1) usp.set("page", String(lastPage));
    else usp.delete("page");
    const qs = usp.toString();
    redirect(qs ? `/admin/problems?${qs}` : "/admin/problems");
  }
  const totalLabel = total.toLocaleString("en-US").replace(/,/g, " ");

  return (
    <div className="flex flex-col gap-5 sm:gap-6">
      <PageHeader
        eyebrow="Kontent"
        title="Masalalar"
        meta={
          <span className="mono subtle text-[12px]">
            Jami {totalLabel} ta masala
          </span>
        }
        actions={
          <Link
            href="/admin/problems/new"
            className="btn p h-11 w-full sm:h-9 sm:w-auto"
          >
            <Plus aria-hidden />
            Yangi masala
          </Link>
        }
      />

      <VisibilityBar kind="problem" pathname="/admin/problems" query={usp.toString()} total={total} />

      <ProblemsFilterBar
        sourcesAvailable={sourcesAvailable}
        ageCategoriesAvailable={ageCategoriesAvailable}
        topicsAvailable={topicsAvailable}
        methodsAvailable={methodsAvailable}
        sort={sort}
        total={total}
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
