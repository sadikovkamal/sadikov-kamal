import { listMyCourses } from "@/lib/courses/student";
import { asStudent } from "../../_shared";

/** "Kurslarim": the student's published courses with progress. */
export async function GET(request: Request) {
  return asStudent(request, async (studentId) => ({ courses: await listMyCourses(studentId) }));
}
