import { setReminder } from "@/lib/exams/student";
import { asStudent, bodyOf } from "../../../_shared";

/** `{ on: boolean }` */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return asStudent(request, async (studentId) => setReminder(studentId, id, (await bodyOf(request)).on === true));
}
