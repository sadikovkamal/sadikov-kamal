"use client";

import { Archive, Rocket, Trash2, Undo2 } from "lucide-react";
import { useConfirm } from "@/components/confirm-dialog";
import { useAction } from "@/components/use-action";
import { deleteExamAction, setExamStatusAction } from "../_actions";

export function StatusActions({ id, status, started }: { id: string; status: "draft" | "published" | "archived"; started: boolean }) {
  const { error, isPending, run } = useAction();
  const { confirm, confirmDialog } = useConfirm();
  const set = (next: string, success: string) => run(() => setExamStatusAction(id, next), null, success);
  const cls = "btn h-11 max-sm:flex-1 sm:h-9";
  return (
    <>
      {status === "published" ? (
        <>
          {!started && (
            <button type="button" className={cls} disabled={isPending} onClick={() => set("draft", "Qoralamaga qaytdi")}>
              <Undo2 aria-hidden />
              Qoralamaga
            </button>
          )}
          <button
            type="button"
            className={cls}
            disabled={isPending}
            onClick={async () => {
              const ok = await confirm({
                title: "Arxivlansinmi?",
                description: "Mini App'da ko'rinmay qoladi, boshlaganlar ham davom ettira olmaydi. Natijalar bu yerda saqlanadi.",
                confirmLabel: "Arxivlash",
              });
              if (ok) set("archived", "Arxivlandi");
            }}
          >
            <Archive aria-hidden />
            Arxivlash
          </button>
        </>
      ) : (
        <button type="button" className={`${cls} p`} disabled={isPending} onClick={() => set("published", "E'lon qilindi")}>
          <Rocket aria-hidden />
          {status === "draft" ? "E'lon qilish" : "Qayta ochish"}
        </button>
      )}
      {!started && status !== "published" && (
        <button
          type="button"
          className="btn g ic size-11 text-err hover:text-err sm:size-9"
          disabled={isPending}
          aria-label="O'chirish"
          onClick={async () => {
            if (await confirm({ title: "O'chirilsinmi?", description: "Savollar test bankida qoladi." })) {
              run(() => deleteExamAction(id));
            }
          }}
        >
          <Trash2 aria-hidden />
        </button>
      )}
      {error && (
        <p role="alert" className="w-full text-[13px] text-err sm:text-right">
          {error}
        </p>
      )}
      {confirmDialog}
    </>
  );
}
