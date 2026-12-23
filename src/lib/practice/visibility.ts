import "server-only";

import { and, eq, inArray, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { problems, testQuestions } from "@/db/schema";
import { audit } from "@/lib/audit";
import { problemsWhere, type ProblemListFilters } from "@/lib/problems/queries";
import { testsWhere, type TestListFilters } from "@/lib/tests/queries";
import type { BankKind } from "./bank";

/**
 * Open bank items to everyone in the Mini App, or close them. Returns how
 * many changed.
 */
export async function setPublic(ownerId: string, kind: BankKind, ids: string[], isPublic: boolean): Promise<number> {
  if (ids.length === 0) return 0;
  return update(ownerId, kind, inArray(kind === "problem" ? problems.id : testQuestions.id, ids), isPublic);
}

/** The same for everything a list page's filters match. */
export async function setPublicProblems(ownerId: string, f: ProblemListFilters, isPublic: boolean) {
  return update(ownerId, "problem", await problemsWhere(ownerId, f), isPublic);
}
export async function setPublicTests(ownerId: string, f: TestListFilters, isPublic: boolean) {
  return update(ownerId, "test", await testsWhere(ownerId, f), isPublic);
}

async function update(ownerId: string, kind: BankKind, where: SQL, isPublic: boolean): Promise<number> {
  return db.transaction(async (tx) => {
    const changed =
      kind === "problem"
        ? await tx
            .update(problems)
            .set({ isPublic })
            .where(and(where, eq(problems.createdBy, ownerId), eq(problems.isPublic, !isPublic)))
            .returning({ id: problems.id })
        : await tx
            .update(testQuestions)
            .set({ isPublic })
            .where(and(where, eq(testQuestions.ownerId, ownerId), eq(testQuestions.isPublic, !isPublic)))
            .returning({ id: testQuestions.id });
    if (changed.length) {
      await audit(tx, {
        actorId: ownerId,
        action: isPublic ? "bank.publish" : "bank.hide",
        targetType: kind === "problem" ? "problem" : "test_question",
        targetId: changed.length === 1 ? changed[0]!.id : null,
        details: { count: changed.length },
      });
    }
    return changed.length;
  });
}
