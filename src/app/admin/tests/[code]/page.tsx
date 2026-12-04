import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { getOwnerScope } from "@/lib/auth/scope";
import { getTestByCode } from "@/lib/tests/queries";
import { loadTestTaxonomy } from "../_taxonomy";
import { TestEditorForm, TestTryCard } from "./test-editor";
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
        <TestEditorForm
          q={q}
          readOnly={readOnly}
          topicsAvailable={topicsAvailable}
          ageCategoriesAvailable={ageCategoriesAvailable}
        />
        <aside className="xl:sticky xl:top-6 xl:self-start">
          <TestTryCard q={q} className="space-y-4 rounded-2xl bg-card p-5 shadow-sm ring-1 ring-foreground/10" />
        </aside>
      </div>
    </div>
  );
}
