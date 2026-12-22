import { answerTest } from "@/lib/courses/student";
import { asStudent } from "../../../../_shared";

/** Answer a test step: `{ optionId }` (closed) or `{ text }` (open). */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return asStudent(request, async (studentId) => {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    return answerTest(studentId, id, body ?? {});
  }, "answer");
}
