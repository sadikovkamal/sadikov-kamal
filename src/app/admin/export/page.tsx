import type { Metadata } from "next";
import { FileDown } from "lucide-react";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { problems } from "@/db/schema";
import { getOwnerScope } from "@/lib/auth/scope";
import { EXPORT_ENABLED } from "@/lib/export/config";
import { loadTaxonomy } from "@/lib/export/problems";
import { EmptyState } from "@/components/grafit";
import { PageHeader } from "../_components/page-header";
import { ExportClient, type Option } from "./export-client";

export const metadata: Metadata = {
  title: "Eksport — Admin",
  description: "Masalalar, taksonomiya va testlarni import v3 formatida yuklab olish (vaqtinchalik).",
};

interface TreeNode {
  id: string;
  code: string;
  name: string;
  parentId: string | null;
}

/** Tree as indented <option>s, parents first. */
function treeOptions(nodes: TreeNode[]): Option[] {
  const kids = new Map<string | null, TreeNode[]>();
  const ids = new Set(nodes.map((n) => n.id));
  for (const n of nodes) {
    const p = n.parentId && ids.has(n.parentId) ? n.parentId : null;
    kids.set(p, [...(kids.get(p) ?? []), n]);
  }
  const out: Option[] = [];
  const walk = (p: string | null, depth: number) => {
    for (const n of (kids.get(p) ?? []).sort((a, b) => a.code.localeCompare(b.code))) {
      out.push({ id: n.id, label: `${"  ".repeat(depth)}${n.code} · ${n.name}` });
      walk(n.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

/**
 * Temporary export page (src/lib/export/config.ts). Admin only,
 * like every /api/admin/export/* route.
 */
export default async function ExportPage() {
  const header = (
    <PageHeader
      eyebrow="Kontent"
      title="Eksport"
      subtitle="Masalalar, taksonomiya va testlarni import v3 formatida yuklab olish. Bazaga hech narsa yozilmaydi (faqat audit jurnali)."
    />
  );
  if (!EXPORT_ENABLED) {
    return (
      <div className="flex flex-col gap-5">
        {header}
        <div className="card">
          <EmptyState icon={<FileDown />} title="Eksport o'chirilgan" />
        </div>
      </div>
    );
  }
  const { ownerId } = await getOwnerScope();
  const [[count], taxo] = await Promise.all([
    db.select({ n: sql<number>`count(*)::int` }).from(problems).where(eq(problems.createdBy, ownerId)),
    loadTaxonomy(ownerId),
  ]);
  return (
    <div className="flex flex-col gap-5">
      {header}
      <ExportClient
        problemCount={count?.n ?? 0}
        sources={treeOptions(taxo.sources)}
        topics={treeOptions(taxo.topics)}
        ageCategories={taxo.ageCategories.map((a) => ({ id: a.id, label: `${a.code} · ${a.name}` }))}
      />
    </div>
  );
}
