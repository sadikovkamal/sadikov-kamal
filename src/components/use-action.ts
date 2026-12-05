"use client";

import { useState, useTransition } from "react";
import { actionErrorMessage } from "@/components/action-error";
import { toast } from "@/components/toast";

type Result = { error: string } | object | void;

/**
 * Run a server action inside a transition. An `{ error }` result (or a
 * thrown error, e.g. the view-mode refusal) stays visible in `error`;
 * otherwise `onDone` runs and `success` is shown as a toast.
 */
export function useAction() {
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function run(
    fn: () => Promise<Result>,
    onDone?: (() => void) | null,
    success?: string
  ) {
    setError(null);
    startTransition(async () => {
      try {
        const res = await fn();
        if (res && "error" in res && typeof res.error === "string") {
          setError(res.error);
          return;
        }
        if (success) toast(success);
        onDone?.();
      } catch (e) {
        setError(actionErrorMessage(e));
      }
    });
  }

  return { error, isPending, run, setError };
}
