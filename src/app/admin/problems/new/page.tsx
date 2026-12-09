import type { Metadata } from "next";
import { Download, FileArchive, PenLine } from "lucide-react";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { topics, ageCategories, methods } from "@/db/schema";
import { getOwnerScope } from "@/lib/auth/scope";
import { listSourcesWithCounts } from "@/lib/taxonomy/queries";
import { getR2PublicUrlOrEmpty } from "@/lib/storage/r2";
import { ProblemForm } from "@/components/problem-form";
import { PageHeader } from "@/app/admin/_components/page-header";
import { ImportUploader } from "./import-uploader";

export const metadata: Metadata = {
  title: "Yangi masala — Admin",
  description: "Yangi masala yaratish yoki ZIP arxivdan import qilish.",
};

export default async function NewProblemPage() {
  const { ownerId } = await getOwnerScope();
  const [
    topicsAvailable,
    sourcesAvailable,
    ageCategoriesAvailable,
    methodsAvailable,
  ] = await Promise.all([
    db.select().from(topics).where(eq(topics.ownerId, ownerId)).orderBy(topics.name),
    // Sources go through the same query the /admin/sources page uses
    // so the picker shows logo URLs already resolved against R2.
    listSourcesWithCounts(ownerId),
    db
      .select()
      .from(ageCategories)
      .where(eq(ageCategories.ownerId, ownerId))
      .orderBy(ageCategories.code),
    db.select().from(methods).where(eq(methods.ownerId, ownerId)).orderBy(methods.code),
  ]);

  return (
    <div className="flex flex-col gap-6 sm:gap-8">
      <PageHeader
        crumbs={[
          { label: "Masalalar", href: "/admin/problems" },
          { label: "Yangi masala" },
        ]}
        title="Yangi masala"
        subtitle="Bitta masalani qo'lda yozing yoki ZIP arxivdan bir nechtasini import qiling."
        actions={
          <nav aria-label="Yaratish usuli" className="seg">
            <a href="#masala" data-active="true">
              <PenLine className="size-3.5" aria-hidden />
              Bitta masala
            </a>
            <a href="#import">
              <FileArchive className="size-3.5" aria-hidden />
              ZIP arxivdan
            </a>
          </nav>
        }
      />

      <div className="grid grid-cols-1 items-start gap-8 xl:grid-cols-[minmax(0,1fr)_360px] xl:gap-10">
        <div id="masala" className="min-w-0 scroll-mt-20">
          <ProblemForm
            mode="create"
            defaultValues={{
              bodyMd: "",
              sourceId: "",
              topicIds: [],
              ageCategoryIds: [],
              methodIds: [],
              image: null,
            }}
            topicsAvailable={topicsAvailable}
            sourcesAvailable={sourcesAvailable}
            ageCategoriesAvailable={ageCategoriesAvailable}
            methodsAvailable={methodsAvailable}
            uploadPrefix="problems/draft"
            r2PublicUrl={getR2PublicUrlOrEmpty()}
          />
        </div>

        <ImportSidebar />
      </div>
    </div>
  );
}

/**
 * Right-side import panel (below the form on phones/tablets). Uploader
 * and archive format reference live in one card — they belong to the
 * same bulk-import workflow. Sticky on xl so the spec stays visible while
 * the writer scrolls the long form.
 */
function ImportSidebar() {
  return (
    <aside
      id="import"
      aria-labelledby="import-title"
      className="scroll-mt-20 xl:sticky xl:top-6 xl:self-start"
    >
      <div className="card overflow-hidden">
        <div className="flex flex-col gap-4 p-4 sm:p-5">
          <div className="flex flex-col gap-1.5">
            <p className="cap">ZIP arxivdan import</p>
            <h2 id="import-title" className="disp text-[18px] leading-6 text-ink">
              {"Bir nechta masalani birdaniga qo'shing"}
            </h2>
            <p className="muted text-[13px] leading-5">
              {"Arxivni yuklang, tekshiruvdan o'tkazing, so'ng tasdiqlang."}
            </p>
          </div>
          <ImportUploader />
        </div>

        <div className="flex flex-col gap-3 border-t border-line bg-bg p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="cap">Arxiv tuzilishi</p>
            <a
              href="/api/import-template"
              download
              className="btn sm g -mr-2 max-sm:h-11 text-acc-ink"
            >
              <Download aria-hidden />
              Andoza
            </a>
          </div>

          <pre className="mono overflow-x-auto rounded-[8px] border border-line bg-s1 px-3 py-2.5 text-[12px] leading-relaxed text-ink2">
{`my-batch.zip
├── problems.md     (yoki problems/*.md)
└── images/
    └── rasm.png`}
          </pre>

          <dl className="flex flex-col gap-2 text-[12.5px]">
            <SpecRow label="Frontmatter">
              <span className="mono text-acc-ink">source</span> (S######),{" "}
              <span className="mono text-acc-ink">age_categories</span> (A######),{" "}
              <span className="mono text-acc-ink">topics</span> (T######) — kod yoki slug;
              ixtiyoriy <span className="mono text-acc-ink">external_id</span> (bor bo&apos;lsa
              yangilanadi), <span className="mono text-acc-ink">level</span> (0–5),{" "}
              <span className="mono text-acc-ink">original_lang</span>
            </SpecRow>
            <SpecRow label="Sarlavha">
              <code className="mono text-acc-ink">{`# Shart`}</code>
              {" majburiy; ixtiyoriy "}
              <code className="mono text-acc-ink">{`# Javob`}</code>,{" "}
              <code className="mono text-acc-ink">{`# Yechim`}</code>,{" "}
              <code className="mono text-acc-ink">{`# Asl matn`}</code>
            </SpecRow>
            <SpecRow label="Rasm">
              har bir masalada 10 tagacha · PNG, JPG, GIF, SVG
            </SpecRow>
            <SpecRow label="Cheklov">25 MB ZIP · 500 ta masala</SpecRow>
          </dl>
        </div>
      </div>
    </aside>
  );
}

function SpecRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-[92px_minmax(0,1fr)] gap-3">
      <dt className="cap pt-[3px] text-[10.5px]">{label}</dt>
      <dd className="muted leading-5">{children}</dd>
    </div>
  );
}
