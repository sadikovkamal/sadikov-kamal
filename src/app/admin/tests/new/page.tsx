import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { getOwnerScope } from "@/lib/auth/scope";
import { TestForm } from "../test-form";
import { loadTestTaxonomy } from "../_taxonomy";

export const metadata: Metadata = { title: "Yangi test — Admin" };

export default async function NewTestPage() {
  const { ownerId, readOnly } = await getOwnerScope();
  const { topicsAvailable, ageCategoriesAvailable } = await loadTestTaxonomy(ownerId);

  return (
    <div className="space-y-6 max-w-5xl">
      <header className="space-y-2 pb-5 border-b">
        <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-[11px] text-muted-foreground">
          <Link href="/admin/tests" className="hover:text-foreground transition-colors">
            Testlar
          </Link>
          <ChevronRight className="size-3" aria-hidden />
          <span className="text-foreground/80">Yangi test</span>
        </nav>
        <h1 className="font-display text-[34px] leading-[1.05] tracking-tight sm:text-[38px]">Yangi test</h1>
      </header>
      <TestForm
        readOnly={readOnly}
        defaultValues={{
          kind: "closed",
          bodyMd: "",
          explanationMd: "",
          topicIds: [],
          ageCategoryIds: [],
          options: [],
          answers: [],
        }}
        topicsAvailable={topicsAvailable}
        ageCategoriesAvailable={ageCategoriesAvailable}
      />
    </div>
  );
}
