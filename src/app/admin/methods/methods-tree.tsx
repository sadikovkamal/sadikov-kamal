"use client";

import { useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { buildMethodTree } from "@/lib/taxonomy/method-codes";
import type { MethodTreeNode } from "@/lib/taxonomy/method-codes";
import type { MethodWithCount } from "@/lib/taxonomy/queries";
import { PageHeader } from "../_components/page-header";
import { TaxonomyTreeView, type TaxNode } from "../topics/taxonomy-tree-view";
import { MethodEditDialog, type MethodShape } from "./method-edit-dialog";

function toTaxNodes(nodes: MethodTreeNode<MethodWithCount>[]): TaxNode[] {
  return nodes.map((n) => ({
    id: n.method.id,
    code: n.method.code,
    name: n.method.name,
    count: n.method.problemCount,
    children: toTaxNodes(n.children),
  }));
}

/** Method explorer — same tree view as topics (board 41). */
export function MethodsTree({ methods }: { methods: MethodWithCount[] }) {
  const [editingId, setEditingId] = useState<string | "new" | null>(null);

  const nodes = useMemo(() => toTaxNodes(buildMethodTree(methods)), [methods]);

  const editingMethod =
    editingId !== null && editingId !== "new"
      ? methods.find((m) => m.id === editingId)
      : undefined;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow="Taksonomiya"
        title="Metodlar"
        subtitle="Masala qanday metod bilan yechilishi (ixtiyoriy)."
        actions={
          <button
            type="button"
            className="btn sm p max-sm:h-11 max-sm:flex-1"
            onClick={() => setEditingId("new")}
          >
            <Plus aria-hidden />
            Yangi metod
          </button>
        }
      />

      <TaxonomyTreeView
        nodes={nodes}
        noun="metod"
        hrefFor={(code) => `/admin/problems?method=${code}`}
        onEdit={(id) => setEditingId(id)}
        editingId={editingId === "new" ? null : editingId}
        emptyTitle="Metodlar topilmadi"
        emptyBody="Birinchi metodni qo'shing — masalaga yechish usulini biriktirish uchun."
        emptyAction={
          <button type="button" className="btn sm" onClick={() => setEditingId("new")}>
            <Plus aria-hidden />
            Metod
          </button>
        }
        searchPlaceholder="Metod qidirish…"
      />

      {editingId !== null && (
        <MethodEditDialog
          mode={editingId === "new" ? "create" : "edit"}
          method={editingMethod as MethodShape | undefined}
          allMethods={methods}
          onClose={() => setEditingId(null)}
        />
      )}
    </div>
  );
}
