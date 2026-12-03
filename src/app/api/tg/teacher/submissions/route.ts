import { listQueue, parseQueueFilters, queueFilterOptions } from "@/lib/courses/grading";
import { listStudents } from "@/lib/students/queries";
import { asTeacher } from "../_shared";

/** Grading queue + filter choices. Query: course, step, student, status=all. */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  return asTeacher(request, async (teacherId) => {
    const f = parseQueueFilters((k) => params.get(k));
    const [queue, options, group] = await Promise.all([
      listQueue(teacherId, f, 100),
      queueFilterOptions(teacherId, f.courseId),
      listStudents(teacherId),
    ]);
    return {
      queue,
      ...options,
      students: group.map((s) => ({ id: s.id, fullName: s.fullName })),
    };
  });
}
