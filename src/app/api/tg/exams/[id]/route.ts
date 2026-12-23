import { getExam } from "@/lib/exams/student";
import { examLink } from "@/lib/sales/links";
import { asStudent } from "../../_shared";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return asStudent(request, async (studentId) => ({ ...(await getExam(studentId, id)), link: examLink(id) }));
}
