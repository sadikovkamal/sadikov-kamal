"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireWriteOwner } from "@/lib/auth/scope";
import { setPublic, setPublicProblems, setPublicTests } from "@/lib/practice/visibility";
import { BULK_OP_LIMIT } from "../problems/_constants";
import { parseSearchParams } from "../problems/_url-state";
import { parseTestFilters } from "../tests/_url-state";

type Result = { error: string } | { changed: number };

const byIds = z.object({
  kind: z.enum(["problem", "test"]),
  ids: z.array(z.uuid()).min(1).max(BULK_OP_LIMIT, `Bir vaqtda ko'pi bilan ${BULK_OP_LIMIT} ta`),
  isPublic: z.boolean(),
});

const refresh = (kind: "problem" | "test") =>
  revalidatePath(kind === "problem" ? "/admin/problems" : "/admin/tests", "layout");

/** Public: everyone sees it in the Mini App; private: courses and exams only. */
export async function setVisibilityAction(raw: unknown): Promise<Result> {
  const ownerId = await requireWriteOwner();
  const p = byIds.safeParse(raw);
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Noto'g'ri so'rov" };
  const changed = await setPublic(ownerId, p.data.kind, p.data.ids, p.data.isPublic);
  refresh(p.data.kind);
  return { changed };
}

const byFilter = z.object({
  kind: z.enum(["problem", "test"]),
  /** The list page's query string. */
  query: z.string().max(5000),
  isPublic: z.boolean(),
});

/** The same for everything the list's current filters match. */
export async function setVisibilityByFilterAction(raw: unknown): Promise<Result> {
  const ownerId = await requireWriteOwner();
  const p = byFilter.safeParse(raw);
  if (!p.success) return { error: "Noto'g'ri so'rov" };
  const { kind, query, isPublic } = p.data;
  const sp = new URLSearchParams(query);
  const changed =
    kind === "problem"
      ? await setPublicProblems(ownerId, parseSearchParams(sp).filters, isPublic)
      : await setPublicTests(ownerId, parseTestFilters((k) => sp.get(k)?.trim()), isPublic);
  refresh(kind);
  return { changed };
}
