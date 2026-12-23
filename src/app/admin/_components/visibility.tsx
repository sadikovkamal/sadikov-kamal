"use client";

import { useOptimistic, useTransition } from "react";
import { Globe, Lock } from "lucide-react";
import { actionErrorMessage } from "@/components/action-error";
import { useConfirm } from "@/components/confirm-dialog";
import { toast } from "@/components/toast";
import { setVisibilityAction, setVisibilityByFilterAction } from "../_actions/visibility";

interface Item {
  kind: "problem" | "test";
  id: string;
  code: string;
  isPublic: boolean;
}

function useToggle({ kind, id, isPublic }: Item) {
  const [on, setOn] = useOptimistic(isPublic);
  const [pending, start] = useTransition();
  const toggle = () =>
    start(async () => {
      const next = !on;
      setOn(next);
      try {
        const res = await setVisibilityAction({ kind, ids: [id], isPublic: next });
        if ("error" in res) toast(res.error, "error");
      } catch (e) {
        toast(actionErrorMessage(e, "Saqlab bo'lmadi"), "error");
      }
    });
  return { on, pending, toggle };
}

/** On/off in a list row, with a full-size touch target. */
export function VisibilitySwitch(item: Item) {
  const { on, pending, toggle } = useToggle(item);
  return (
    <button
      type="button"
      className="inline-flex size-11 items-center justify-center sm:h-7 sm:w-12"
      role="switch"
      aria-checked={on}
      aria-label={`${item.code}: hammaga ko'rinadi (public)`}
      title={on ? "Public — hammaga ko'rinadi" : "Private — faqat kurs va olimpiadalarda"}
      disabled={pending}
      onClick={toggle}
    >
      <span className="switch" aria-hidden />
    </button>
  );
}

/** The same on an item's own page, in words. */
export function VisibilityButton(item: Item) {
  const { on, pending, toggle } = useToggle(item);
  return (
    <button
      type="button"
      className="btn h-11 sm:h-9"
      disabled={pending}
      onClick={toggle}
      title={on ? "Hammaga ko'rinadi. Bosilsa — private" : "Faqat kurs va olimpiadalarda. Bosilsa — public"}
    >
      {on ? <Globe className="text-ok" aria-hidden /> : <Lock aria-hidden />}
      {on ? "Public" : "Private"}
    </button>
  );
}

/** Open / close everything the list's filters match. */
export function VisibilityAll({ kind, query, total, noun }: { kind: Item["kind"]; query: string; total: number; noun: string }) {
  const { confirm, confirmDialog } = useConfirm();
  const [pending, start] = useTransition();
  const visibility = new URLSearchParams(query).get("visibility");

  async function run(isPublic: boolean) {
    const ok = await confirm({
      title: `${total} ta ${noun} ${isPublic ? "public" : "private"} qilinsinmi?`,
      description: isPublic
        ? "Ular Mini App'da hammaga ko'rinadi. Kurslarda ham ishlatilgan bo'lsa, yechimi ochilmaydi."
        : "Ular Mini App'dagi ochiq to'plamdan yashiriladi. Kurs va olimpiadalarda ishlayveradi.",
      confirmLabel: isPublic ? "Public qilish" : "Private qilish",
      destructive: false,
    });
    if (!ok) return;
    start(async () => {
      try {
        const res = await setVisibilityByFilterAction({ kind, query, isPublic });
        if ("error" in res) toast(res.error, "error");
        else toast(`${res.changed} ta ${noun} ${isPublic ? "public" : "private"} qilindi`);
      } catch (e) {
        toast(actionErrorMessage(e, "Saqlab bo'lmadi"), "error");
      }
    });
  }

  if (total === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="subtle text-[12.5px] max-sm:w-full">
        Ro&apos;yxatdagi <span className="tnum">{total}</span> tasini:
      </span>
      {visibility !== "public" && (
        <button type="button" className="btn sm max-sm:h-11 max-sm:flex-1" disabled={pending} onClick={() => void run(true)}>
          <Globe aria-hidden />
          Public qilish
        </button>
      )}
      {visibility !== "private" && (
        <button type="button" className="btn sm max-sm:h-11 max-sm:flex-1" disabled={pending} onClick={() => void run(false)}>
          <Lock aria-hidden />
          Private qilish
        </button>
      )}
      {confirmDialog}
    </div>
  );
}
