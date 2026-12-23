import type { Metadata } from "next";
import { formatDateTime } from "@/lib/utils";
import { notFound } from "next/navigation";
import Link from "next/link";
import { Pencil } from "lucide-react";
import { getOwnerScope } from "@/lib/auth/scope";
import { getProblemByCode } from "@/lib/problems/queries";
import { getPublicUrl, getR2PublicUrlOrEmpty } from "@/lib/storage/r2";
import {
  resolveImageRefs,
  bodyReferencesStorageKey,
} from "@/lib/storage/image-ref";
import { MarkdownPreview } from "@/components/markdown-preview";
import { StatusChip } from "@/components/grafit";
import { cn } from "@/lib/utils";
import { PageHeader } from "../../_components/page-header";
import { VisibilityButton } from "../../_components/visibility";
import { DeleteProblemButton } from "./delete-button";
import { AddSolutionButton, SolutionCardActions } from "./solutions";
import { listSolutions } from "@/lib/problems/solutions";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id: code } = await params;
  return {
    title: `${code} — Admin`,
  };
}

export default async function ProblemDetailPage({
  params,
}: {
  // The dynamic segment is the problem's P####### code, not its UUID.
  // We keep the param name `id` so the folder structure stays
  // `app/admin/problems/[id]` — only the value contract changed.
  params: Promise<{ id: string }>;
}) {
  const { ownerId } = await getOwnerScope();
  const { id: code } = await params;
  const p = await getProblemByCode(ownerId, code);
  if (!p) notFound();

  // Images uploaded via the form's "Rasm yuklash" button are saved as a
  // separate `images` row without touching bodyMd, so they wouldn't render
  // through MarkdownPreview. Import-pipeline images, by contrast, are inlined
  // inside bodyMd as portable `r2:<storageKey>` refs — render those only once
  // by filtering out any image whose storage key the body already references.
  const r2Base = getR2PublicUrlOrEmpty();
  const standaloneImages = p.images
    .map((img) => ({ ...img, publicUrl: getPublicUrl(img.storageKey) }))
    .filter((img) => !bodyReferencesStorageKey(p.bodyMd, img.storageKey, r2Base));
  const solutions = await listSolutions(ownerId, p.id);
  const editorTarget = {
    code: p.code,
    // R2 keys stay UUID-keyed, under the problem's own prefix.
    uploadPrefix: `problems/${p.id}`,
    r2PublicUrl: r2Base,
  };

  const bodyImgCls =
    "[&_img]:mx-auto [&_img]:my-6 [&_img]:block [&_img]:max-w-full sm:[&_img]:max-w-[560px]";

  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-6 sm:gap-8">
      <PageHeader
        crumbs={[
          { label: "Masalalar", href: "/admin/problems" },
          { label: p.code },
        ]}
        title={
          <span className="mono font-medium tracking-[-0.02em]">{p.code}</span>
        }
        meta={
          <>
            {p.source?.name && (
              <span className="muted max-w-full truncate text-[13px]">
                {p.source.name}
              </span>
            )}
            <StatusChip tone={solutions.length > 0 ? "ok" : "neutral"}>
              {solutions.length > 0
                ? `${solutions.length} ta yechim`
                : "Yechimsiz"}
            </StatusChip>
          </>
        }
        actions={
          <>
            <Link
              href={`/admin/problems/${p.code}/edit`}
              className="btn p h-11 flex-1 sm:h-9 sm:flex-none"
            >
              <Pencil aria-hidden />
              Tahrirlash
            </Link>
            <VisibilityButton kind="problem" id={p.id} code={p.code} isPublic={p.isPublic} />
            <DeleteProblemButton code={p.code} />
          </>
        }
      />

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_300px] lg:gap-0">
        <div className="flex min-w-0 flex-col gap-8 lg:pr-10">
          {/* Statement — reading column (.read 16/27, 68ch). Two image
              surfaces coexist: import-pipeline images are inlined inside
              bodyMd and render through MarkdownPreview; form-uploaded
              images live only in the `images` row and render below as
              standalone figures. */}
          <section className="rise d1 flex flex-col gap-3" aria-labelledby="statement-heading">
            <h2 id="statement-heading" className="cap">
              Shart
            </h2>
            <MarkdownPreview
              source={resolveImageRefs(p.bodyMd, r2Base)}
              className={cn("read", bodyImgCls)}
            />
            {standaloneImages.length > 0 && (
              <div className="mt-2 flex flex-col gap-4">
                {standaloneImages.map((img) => (
                  <a
                    key={img.id}
                    href={img.publicUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="dots block w-full max-w-[68ch] rounded-[12px] border border-line p-3 sm:p-4"
                    aria-label={`${img.altText ?? img.originalFilename} — yangi oynada ochish`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={img.publicUrl}
                      alt={img.altText ?? img.originalFilename}
                      className="mx-auto block max-h-[480px] max-w-full rounded-[6px]"
                    />
                  </a>
                ))}
              </div>
            )}
          </section>

          {p.answerMd && (
            <section className="rise d2 flex flex-col gap-3" aria-labelledby="answer-heading">
              <h2 id="answer-heading" className="cap">
                Javob
              </h2>
              <MarkdownPreview
                source={resolveImageRefs(p.answerMd, r2Base)}
                className={cn("read rounded-[12px] border border-line bg-bg px-4 py-3", bodyImgCls)}
              />
            </section>
          )}

          {p.originalMd && (
            <details className="rise d2 group rounded-[12px] border border-line px-4 py-3">
              <summary className="cap cursor-pointer select-none">
                Asl matn{p.originalLang && <span className="mono ml-2 normal-case text-ink3">{p.originalLang}</span>}
              </summary>
              <MarkdownPreview
                source={resolveImageRefs(p.originalMd, r2Base)}
                className={cn("read mt-3", bodyImgCls)}
              />
            </details>
          )}

          <section
            className="rise d2 flex flex-col gap-3"
            aria-labelledby="solutions-heading"
          >
            <div className="flex flex-wrap items-center gap-2.5">
              <h2
                id="solutions-heading"
                className="text-[16px] font-semibold text-ink"
              >
                Yechimlar
              </h2>
              <span className="chip mono">{solutions.length}</span>
              <div className="ml-auto">
                <AddSolutionButton {...editorTarget} />
              </div>
            </div>
            {solutions.length === 0 ? (
              <div className="card flex items-center gap-3 border-dashed p-4">
                <span className="math subtle text-[22px] leading-none" aria-hidden>
                  ∅
                </span>
                <p className="muted text-[13.5px]">
                  Hali yechim qo&apos;shilmagan.
                </p>
              </div>
            ) : (
              solutions.map((s, i) => (
                <article key={s.id} className="card overflow-hidden">
                  <header className="flex min-h-12 items-center gap-2.5 border-b border-line py-1.5 pr-1.5 pl-4">
                    <span className="mono subtle w-6 text-[12px]">
                      {toRoman(i + 1)}
                    </span>
                    <h3 className="text-[13.5px] font-semibold text-ink">
                      {i + 1}-yechim
                    </h3>
                    <div className="ml-auto">
                      <SolutionCardActions
                        {...editorTarget}
                        solutionId={s.id}
                        bodyMd={s.bodyMd}
                        orderedIds={solutions.map((x) => x.id)}
                      />
                    </div>
                  </header>
                  <div className="px-4 py-4 sm:px-5">
                    <MarkdownPreview
                      source={resolveImageRefs(s.bodyMd, r2Base)}
                      className={cn("read text-[15px]", bodyImgCls)}
                    />
                  </div>
                </article>
              ))
            )}
          </section>
        </div>

        {/* Metadata rail. Every taxonomy entry is a chip-link into the
            matching filter so the admin can pivot from one problem into
            the related set with a single click. URLs use taxonomy codes. */}
        <aside className="rise d3 self-start border-t border-line pt-6 lg:sticky lg:top-6 lg:border-t-0 lg:border-l lg:pt-1 lg:pl-6">
          <dl className="flex flex-col gap-5 text-[13px]">
            {p.ageCategories.length > 0 && (
              <MetaRow label="Yosh toifasi">
                {p.ageCategories.map((c) => (
                  <Link
                    key={c.id}
                    href={`/admin/problems?ageCategory=${c.code}`}
                    title={`Faqat ${c.name}`}
                    className="chip o hover:text-ink"
                  >
                    {c.name}
                  </Link>
                ))}
              </MetaRow>
            )}
            <MetaRow label="Manba">
              {p.source ? (
                <Link
                  href={`/admin/problems?source=${p.source.code}`}
                  title={`Faqat ${p.source.name} manbasi`}
                  className="text-acc-ink hover:underline"
                >
                  {p.source.name}
                </Link>
              ) : (
                <span className="subtle italic">ko&apos;rsatilmagan</span>
              )}
            </MetaRow>
            {p.topics.length > 0 && (
              <MetaRow label="Mavzular">
                {p.topics.map((t) => (
                  <Link
                    key={t.id}
                    href={`/admin/problems?topic=${t.code}`}
                    title={`Faqat ${t.name} mavzusi`}
                    className="chip hover:text-ink"
                  >
                    {t.name}
                  </Link>
                ))}
              </MetaRow>
            )}
            {p.methods.length > 0 && (
              <MetaRow label="Metodlar">
                {p.methods.map((m) => (
                  <Link
                    key={m.id}
                    href={`/admin/problems?method=${m.code}`}
                    title={`Faqat ${m.name} metodi`}
                    className="chip hover:text-ink"
                  >
                    {m.name}
                  </Link>
                ))}
              </MetaRow>
            )}
          </dl>
          <div className="hr my-5" />
          <dl className="grid grid-cols-[96px_minmax(0,1fr)] gap-x-3 gap-y-2 text-[13px]">
            <dt className="subtle">Kod</dt>
            <dd className="mono acc">{p.code}</dd>
            {p.externalId && (
              <>
                <dt className="subtle">Tashqi ID</dt>
                <dd className="mono break-all text-ink">{p.externalId}</dd>
              </>
            )}
            {p.level !== null && (
              <>
                <dt className="subtle">Daraja</dt>
                <dd className="tnum text-ink">{p.level}</dd>
              </>
            )}
            <dt className="subtle">Qo&apos;shilgan</dt>
            <dd>
              <time dateTime={p.createdAt.toISOString()} className="tnum text-ink">
                {formatDateTime(p.createdAt)}
              </time>
            </dd>
            <dt className="subtle">Yechimlar</dt>
            <dd className="tnum text-ink">{solutions.length} ta</dd>
          </dl>
        </aside>
      </div>
    </div>
  );
}

function MetaRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <dt className="cap">{label}</dt>
      <dd className="flex flex-wrap gap-1.5">{children}</dd>
    </div>
  );
}

function toRoman(n: number): string {
  const map: Array<[number, string]> = [
    [1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"],
    [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"],
  ];
  let out = "";
  for (const [v, r] of map) {
    while (n >= v) {
      out += r;
      n -= v;
    }
  }
  return out;
}
