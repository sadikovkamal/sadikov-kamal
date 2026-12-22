import { listGrades } from "@/lib/courses/student";
import { asStudent } from "../../_shared";

/** "Baholarim": per-step score, teacher comment, allowed solutions. */
export async function GET(request: Request) {
  return asStudent(request, (studentId) => listGrades(studentId));
}
