"use client";

import { ListChecks, Trophy } from "lucide-react";
import { useAction } from "@/components/use-action";
import { createExamAction } from "./_actions";

export function CreateExamButtons() {
  const { isPending, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn h-11 max-sm:flex-1 sm:h-9"
        disabled={isPending}
        onClick={() => run(() => createExamAction("test"))}
      >
        <ListChecks aria-hidden />
        Yangi test
      </button>
      <button
        type="button"
        className="btn p h-11 max-sm:flex-1 sm:h-9"
        disabled={isPending}
        onClick={() => run(() => createExamAction("olympiad"))}
      >
        <Trophy aria-hidden />
        Yangi olimpiada
      </button>
    </>
  );
}
