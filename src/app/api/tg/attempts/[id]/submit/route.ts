import { submitAttempt } from "@/lib/exams/student";
import { asStudent } from "../../../_shared";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return asStudent(request, (studentId) => submitAttempt(studentId, id));
}
