import {
  GradingError,
  getSubmissionForGrading,
  gradeSubmission,
  nextPendingId,
  parseQueueFilters,
} from "@/lib/courses/grading";
import { asTeacher } from "../../_shared";

/** One submission to grade + the next waiting one under the same filters. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const query = new URL(request.url).searchParams;
  return asTeacher(request, async (teacherId) => {
    const [submission, nextId] = await Promise.all([
      getSubmissionForGrading(teacherId, id),
      nextPendingId(teacherId, parseQueueFilters((k) => query.get(k)), id),
    ]);
    if (!submission) throw new GradingError(404, "Topilmadi");
    return { submission, nextId };
  });
}

/** Grade or return: `{ action: "grade" | "return", score, comment }`. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return asTeacher(request, async (teacherId) => {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    return gradeSubmission(teacherId, id, body ?? {});
  });
}
