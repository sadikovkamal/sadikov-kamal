import { openStep } from "@/lib/courses/student";
import { asStudent } from "../../../_shared";

/** Open a step (records step_progress): content, prev/next. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return asStudent(request, (studentId) => openStep(studentId, id));
}
