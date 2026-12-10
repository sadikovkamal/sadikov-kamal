import type { Metadata } from "next";
import { FileDown } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { getViewedTeacher } from "@/lib/auth/scope";
import { EXPORT_ENABLED } from "@/lib/export/config";
import { loadTaxonomy } from "@/lib/export/problems";
import { listTeachers } from "@/lib/teachers/queries";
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
 * Temporary export page (src/lib/export/config.ts). Admin only: the
 * page shows a 403 notice to anyone else and every /api/admin/export/*
 * route answers 403 on its own.
 */
export default async function ExportPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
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
  const user = await getCurrentUser();
  if (!user?.isAdmin) {
    return (
      <div className="flex flex-col gap-5">
        {header}
        <div className="card">
          <EmptyState icon={<FileDown />} title="403 — ruxsat yo'q">
            Eksport faqat admin uchun.
          </EmptyState>
        </div>
      </div>
    );
  }

  const sp = await searchParams;
  const teachers = (await listTeachers()).filter((t) => !t.disabledAt || t.problemCount > 0);
  const wanted = typeof sp.owner === "string" ? sp.owner : null;
  const viewed = await getViewedTeacher();
  const owner =
    teachers.find((t) => t.id === wanted) ??
    teachers.find((t) => t.id === viewed?.id) ??
    teachers.find((t) => t.id === user.id) ??
    teachers.find((t) => t.problemCount > 0) ??
    teachers[0];

  if (!owner) {
    return (
      <div className="flex flex-col gap-5">
        {header}
        <div className="card">
          <EmptyState icon={<FileDown />} title="O'qituvchi yo'q" />
        </div>
      </div>
    );
  }

  const taxo = await loadTaxonomy(owner.id);
  return (
    <div className="flex flex-col gap-5">
      {header}
      <ExportClient
        teachers={teachers.map((t) => ({ id: t.id, label: `${t.fullName} — ${t.problemCount} ta masala` }))}
        ownerId={owner.id}
        ownerName={owner.fullName}
        problemCount={owner.problemCount}
        sources={treeOptions(taxo.sources)}
        topics={treeOptions(taxo.topics)}
        ageCategories={taxo.ageCategories.map((a) => ({ id: a.id, label: `${a.code} · ${a.name}` }))}
      />
    </div>
  );
}
