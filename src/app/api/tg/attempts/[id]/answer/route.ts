import { saveAnswer } from "@/lib/exams/student";
import { asStudent, bodyOf } from "../../../_shared";

/** `{ questionId, optionId | text }`; an empty answer takes it back. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return asStudent(request, async (studentId) => saveAnswer(studentId, id, await bodyOf(request)));
}
