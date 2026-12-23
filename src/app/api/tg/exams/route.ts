import { listExams } from "@/lib/exams/student";
import { asStudent } from "../_shared";

export async function GET(request: Request) {
  return asStudent(request, async (id) => ({ exams: await listExams(id) }));
}
