import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import {
  CalendarDays,
  ChevronRight,
  Hash,
  Library,
  Pencil,
  Tags,
  Wrench,
} from "lucide-react";
import { getOwnerScope } from "@/lib/auth/scope";
import { getProblemByCode } from "@/lib/problems/queries";
import { getPublicUrl, getR2PublicUrlOrEmpty } from "@/lib/storage/r2";
import {
  resolveImageRefs,
  bodyReferencesStorageKey,
} from "@/lib/storage/image-ref";
import { MarkdownPreview } from "@/components/markdown-preview";
import { Button } from "@/components/ui/button";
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

  return (
    <div className="space-y-5">
      {/* Breadcrumb */}
      <nav
        aria-label="Breadcrumb"
        className="flex items-center gap-1 text-xs text-muted-foreground"
      >
        <Link
          href="/admin/problems"
          className="hover:text-foreground transition-colors"
        >
          Masalalar
        </Link>
        <ChevronRight className="size-3" aria-hidden />
        <span className="font-mono tabular-nums text-foreground/80">
          {p.code}
        </span>
        {p.source?.name && (
          <>
            <ChevronRight className="size-3" aria-hidden />
            <span className="truncate">{p.source.name}</span>
          </>
        )}
      </nav>

      {/* Title + actions */}
      <header className="flex items-start justify-between gap-4 flex-wrap">
        <div className="min-w-0 space-y-1.5">
          <p className="font-mono text-[11px] tracking-[0.14em] text-accent-brand uppercase">
            Masala{p.source?.name ? ` · ${p.source.name}` : ""}
          </p>
          <h1 className="font-mono text-[30px] leading-none tracking-tight tabular-nums sm:text-[34px]">
            {p.code}
          </h1>
        </div>
        <div className="flex gap-2 shrink-0">
          <Button
            variant="outline"
            size="sm"
            nativeButton={false}
            render={
              <Link href={`/admin/problems/${p.code}/edit`}>
                <Pencil data-icon="inline-start" />
                Tahrirlash
              </Link>
            }
          />
          <DeleteProblemButton code={p.code} />
        </div>
      </header>

      {/* Two-column body */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_280px] gap-6">
        <article className="min-w-0">
          {/* Body — editorial reading surface. The card is a single
              padded panel with no header label (the breadcrumb already
              names the section as "shart"). Images inside the markdown
              are capped at ~640px and centered so a 1200×800 photo
              doesn't dominate the column. Two image surfaces coexist:
              import-pipeline images are inlined inside bodyMd and render
              through MarkdownPreview; form-uploaded images live only in
              the `images` row and render below as standalone figures. */}
          <div className="rounded-2xl ring-1 ring-foreground/10 bg-card shadow-sm px-6 py-6 md:px-8 md:py-7">
            <p className="mb-3 font-mono text-[10.5px] tracking-[0.14em] text-muted-foreground uppercase">
              Masala sharti
            </p>
            <MarkdownPreview
              source={resolveImageRefs(p.bodyMd, r2Base)}
              className="[&_img]:max-w-[640px] [&_img]:mx-auto [&_img]:block [&_img]:my-6"
            />
            {standaloneImages.length > 0 && (
              <div className="mt-6 space-y-6">
                {standaloneImages.map((img) => (
                  <a
                    key={img.id}
                    href={img.publicUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="block max-w-[640px] mx-auto"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={img.publicUrl}
                      alt={img.altText ?? img.originalFilename}
                      className="block max-w-full rounded-md border"
                    />
                  </a>
                ))}
              </div>
            )}
          </div>

          <section className="mt-8 space-y-3" aria-labelledby="solutions-heading">
            <div className="flex items-center justify-between gap-3">
              <h2 id="solutions-heading" className="flex items-center gap-2.5 font-display text-[28px] leading-none">
                Yechimlar
                {solutions.length > 0 && (
                  <span className="rounded-full bg-muted px-2 py-0.5 font-sans text-xs tabular-nums text-muted-foreground">
                    {solutions.length}
                  </span>
                )}
              </h2>
              <AddSolutionButton {...editorTarget} />
            </div>
            {solutions.length === 0 ? (
              <div className="rounded-2xl border border-dashed px-6 py-8 text-center">
                <p className="font-display text-lg">Hali yechim yo&apos;q</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Bir nechta usulni alohida yechim sifatida qo&apos;shish mumkin.
                </p>
              </div>
            ) : (
              solutions.map((s, i) => (
                <div
                  key={s.id}
                  className="rounded-2xl ring-1 ring-foreground/10 bg-card shadow-sm"
                >
                  <div className="flex items-center justify-between gap-3 rounded-t-2xl border-b bg-muted/40 px-4 py-2">
                    <span className="flex items-center gap-2 text-sm font-medium">
                      <span className="font-display text-lg leading-none text-accent-brand italic">
                        {ROMAN[i] ?? i + 1}
                      </span>
                      {i + 1}-yechim
                    </span>
                    <SolutionCardActions
                      {...editorTarget}
                      solutionId={s.id}
                      bodyMd={s.bodyMd}
                      orderedIds={solutions.map((x) => x.id)}
                    />
                  </div>
                  <div className="px-6 py-5">
                    <MarkdownPreview
                      source={resolveImageRefs(s.bodyMd, r2Base)}
                      className="[&_img]:max-w-[640px] [&_img]:mx-auto [&_img]:block [&_img]:my-6"
                    />
                  </div>
                </div>
              ))
            )}
          </section>
        </article>

        {/* Sticky metadata sidebar. Every taxonomy entry is a chip-link
            into the matching filter so the admin can pivot from one
            problem into the related set with a single click. URLs use
            taxonomy codes (T###### / S###### / A######) — matches the
            list URL contract. */}
        <aside className="lg:sticky lg:top-6 self-start">
          <div className="rounded-2xl ring-1 ring-foreground/10 bg-card shadow-sm overflow-hidden">
            <div className="px-5 py-3 border-b">
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">
                Tafsilotlar
              </span>
            </div>
            <div className="px-5 py-4 space-y-4">
              {p.source && (
                <MetaRow label="Manba" icon={Library}>
                  <Link
                    href={`/admin/problems?source=${p.source.code}`}
                    title={`Faqat ${p.source.name} manbasi`}
                    className="inline-flex items-center gap-1 rounded-md ring-1 ring-foreground/10 bg-muted/40 hover:bg-muted hover:ring-foreground/25 px-1.5 py-0.5 text-[11px] font-medium text-foreground/85 transition-colors max-w-full"
                  >
                    <span className="truncate">{p.source.name}</span>
                  </Link>
                </MetaRow>
              )}

              <MetaRow label="Qo&apos;shilgan" icon={CalendarDays}>
                <time
                  dateTime={p.createdAt.toISOString()}
                  className="tabular-nums text-xs text-foreground/80"
                >
                  {p.createdAt.toLocaleDateString("uz-UZ", {
                    year: "numeric",
                    month: "long",
                    day: "numeric",
                  })}
                </time>
              </MetaRow>

              {p.ageCategories.length > 0 && (
                <MetaRow label="Yosh toifasi" icon={Hash}>
                  <div className="flex flex-wrap gap-1">
                    {p.ageCategories.map((c) => (
                      <Link
                        key={c.id}
                        href={`/admin/problems?ageCategory=${c.code}`}
                        title={`Faqat ${c.name}`}
                        className="inline-flex items-center rounded-md ring-1 ring-foreground/10 bg-muted/40 hover:bg-muted hover:ring-foreground/25 px-1.5 py-0.5 text-[10px] tabular-nums text-muted-foreground hover:text-foreground transition-colors"
                      >
                        {c.name}
                      </Link>
                    ))}
                  </div>
                </MetaRow>
              )}

              {p.topics.length > 0 && (
                <MetaRow label="Mavzular" icon={Tags}>
                  <div className="flex flex-wrap gap-1">
                    {p.topics.map((t) => (
                      <Link
                        key={t.id}
                        href={`/admin/problems?topic=${t.code}`}
                        title={`Faqat ${t.name} mavzusi`}
                        className="inline-flex items-center gap-1 rounded-md ring-1 ring-foreground/10 bg-muted/30 hover:bg-muted hover:ring-foreground/25 px-1.5 py-0.5 text-[11px] text-foreground/85 transition-colors"
                      >
                        <span className="truncate">{t.name}</span>
                      </Link>
                    ))}
                  </div>
                </MetaRow>
              )}

              {p.methods.length > 0 && (
                <MetaRow label="Metodlar" icon={Wrench}>
                  <div className="flex flex-wrap gap-1">
                    {p.methods.map((m) => (
                      <Link
                        key={m.id}
                        href={`/admin/problems?method=${m.code}`}
                        title={`Faqat ${m.name} metodi`}
                        className="inline-flex items-center gap-1 rounded-md ring-1 ring-foreground/10 bg-muted/30 hover:bg-muted hover:ring-foreground/25 px-1.5 py-0.5 text-[11px] text-foreground/85 transition-colors"
                      >
                        <span className="truncate">{m.name}</span>
                      </Link>
                    ))}
                  </div>
                </MetaRow>
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

function MetaRow({
  label,
  icon: Icon,
  children,
}: {
  label: string;
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted-foreground font-medium">
        <Icon className="size-3" aria-hidden />
        <span>{label}</span>
      </div>
      <div className="text-[13px]">{children}</div>
    </div>
  );
}

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
