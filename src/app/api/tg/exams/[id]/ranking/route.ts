import { examRanking } from "@/lib/exams/student";
import { asStudent } from "../../../_shared";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return asStudent(request, (studentId) => examRanking(studentId, id));
}
