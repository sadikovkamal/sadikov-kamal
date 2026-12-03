"use server";

import { revalidatePath } from "next/cache";
import { requireWriteOwner } from "@/lib/auth/scope";
import { gradeSubmission, GradingError } from "@/lib/courses/grading";
import { setNotifyDigest } from "@/lib/courses/notifications";

export type ActionResult = { error: string } | { success: true };

/** Grade or return a submission (view mode throws the read-only error). */
export async function gradeAction(
  submissionId: string,
  input: { action: "grade" | "return"; score: string; comment: string }
): Promise<ActionResult> {
  const ownerId = await requireWriteOwner();
  try {
    await gradeSubmission(ownerId, submissionId, input);
  } catch (e) {
    if (e instanceof GradingError) return { error: e.message };
    console.error("[grading]", e);
    return { error: "Saqlab bo'lmadi" };
  }
  revalidatePath("/admin/submissions", "layout");
  revalidatePath("/admin/courses", "layout");
  revalidatePath("/admin/students", "layout");
  return { success: true };
}

export async function setDigestAction(on: boolean): Promise<ActionResult> {
  const ownerId = await requireWriteOwner();
  await setNotifyDigest(ownerId, on === true);
  revalidatePath("/admin/submissions");
  return { success: true };
}
