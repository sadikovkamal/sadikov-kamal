"use client";

import { useMemo, useState } from "react";
import { FileSpreadsheet, Plus, Trash2 } from "lucide-react";
import { buildTopicTree } from "@/lib/taxonomy/topic-codes";
import type { TopicTreeNode } from "@/lib/taxonomy/topic-codes";
import type { TopicWithCount } from "@/lib/taxonomy/queries";
import { PageHeader } from "../_components/page-header";
import { TopicEditDialog, type TopicShape } from "./topic-edit-dialog";
import { TaxonomyImportDialog } from "../_components/taxonomy-import-dialog";
import { TaxonomyTreeView, type TaxNode } from "./taxonomy-tree-view";
import {
  SelectionBar,
  TAXONOMY_WORDS,
  TaxonomyDeleteAllDialog,
  TaxonomyDeleteDialog,
} from "../_components/taxonomy-delete";

function toTaxNodes(nodes: TopicTreeNode<TopicWithCount>[]): TaxNode[] {
  return nodes.map((n) => ({
    id: n.topic.id,
    code: n.topic.code,
    name: n.topic.name,
    count: n.topic.problemCount,
    children: toTaxNodes(n.children),
  }));
}

/**
 * Topic explorer (board 41 · Taksonomiya). Page header + tree card; the
 * header actions open the create / XLSX import dialogs owned here.
 */
export function TopicsTree({ topics, canManage = false }: { topics: TopicWithCount[]; canManage?: boolean }) {
  const [editingId, setEditingId] = useState<string | "new" | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState<{ ids: string[]; title: string } | null>(null);
  const [deletingAll, setDeletingAll] = useState(false);
  // Drop selections of nodes that no longer exist (after a delete).
  const liveSelected = useMemo(() => {
    const ids = new Set(topics.map((t) => t.id));
    return new Set([...selected].filter((id) => ids.has(id)));
  }, [selected, topics]);

  const nodes = useMemo(() => toTaxNodes(buildTopicTree(topics)), [topics]);

  const editingTopic =
    editingId !== null && editingId !== "new"
      ? topics.find((t) => t.id === editingId)
      : undefined;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow="Taksonomiya"
        title="Mavzular"
        subtitle="Masalalarni guruhlash uchun ierarxik daraxt."
        actions={
          <>
            {canManage && topics.length > 0 && (
              <button
                type="button"
                className="btn sm d max-sm:h-11 max-sm:flex-1"
                onClick={() => setDeletingAll(true)}
              >
                <Trash2 aria-hidden />
                Hammasini o&apos;chirish
              </button>
            )}
            <button
              type="button"
              className="btn sm max-sm:h-11 max-sm:flex-1"
              onClick={() => setImportOpen(true)}
            >
              <FileSpreadsheet aria-hidden />
              XLSX import
            </button>
            <button
              type="button"
              className="btn sm p max-sm:h-11 max-sm:flex-1"
              onClick={() => setEditingId("new")}
            >
              <Plus aria-hidden />
              Yangi mavzu
            </button>
          </>
        }
      />

      {canManage && (
        <SelectionBar
          count={liveSelected.size}
          noun="mavzu"
          onDelete={() => setDeleting({ ids: [...liveSelected], title: `${liveSelected.size} ta belgilangan mavzu` })}
          onClear={() => setSelected(new Set())}
        />
      )}

      <TaxonomyTreeView
        selection={canManage ? { selected: liveSelected, onChange: setSelected } : undefined}
        nodes={nodes}
        noun="mavzu"
        hrefFor={(code) => `/admin/problems?topic=${code}`}
        onEdit={(id) => setEditingId(id)}
        editingId={editingId === "new" ? null : editingId}
        emptyTitle="Mavzular topilmadi"
        emptyBody="Birinchi mavzuni qo'shing yoki XLSX dan import qiling."
        emptyAction={
          <button type="button" className="btn sm" onClick={() => setImportOpen(true)}>
            <FileSpreadsheet aria-hidden />
            XLSX import
          </button>
        }
        searchPlaceholder="Mavzu qidirish…"
      />

      {editingId !== null && (
        <TopicEditDialog
          mode={editingId === "new" ? "create" : "edit"}
          topic={editingTopic as TopicShape | undefined}
          allTopics={topics}
          onClose={() => setEditingId(null)}
          onRequestDelete={
            canManage && editingTopic
              ? () => {
                  setEditingId(null);
                  setDeleting({ ids: [editingTopic.id], title: `«${editingTopic.name}»` });
                }
              : undefined
          }
        />
      )}

      {deleting && (
        <TaxonomyDeleteDialog
          words={TAXONOMY_WORDS.topics}
          ids={deleting.ids}
          title={deleting.title}
          onClose={() => setDeleting(null)}
          onDone={() => setSelected(new Set())}
        />
      )}
      {deletingAll && (
        <TaxonomyDeleteAllDialog
          words={TAXONOMY_WORDS.topics}
          onClose={() => setDeletingAll(false)}
          onDone={() => setSelected(new Set())}
        />
      )}

      <TaxonomyImportDialog kind="topics" open={importOpen} onOpenChange={setImportOpen} />
    </div>
  );
}
