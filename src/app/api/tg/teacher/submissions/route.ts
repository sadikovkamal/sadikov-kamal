import {
  countQueue,
  listQueue,
  parseQueueFilters,
  parseQueuePage,
  QUEUE_PAGE_SIZE,
  queueFilterOptions,
} from "@/lib/courses/grading";
import { listStudents } from "@/lib/students/queries";
import { asTeacher } from "../_shared";

/** Grading queue + filter choices. Query: course, step, student, status=all, page. */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  return asTeacher(request, async (teacherId) => {
    const f = parseQueueFilters((k) => params.get(k));
    const page = parseQueuePage(params.get("page"));
    const [queue, total, options, group] = await Promise.all([
      listQueue(teacherId, f, QUEUE_PAGE_SIZE, (page - 1) * QUEUE_PAGE_SIZE),
      countQueue(teacherId, f),
      queueFilterOptions(teacherId, f.courseId),
      listStudents(teacherId),
    ]);
    return {
      queue,
      total,
      page,
      pageSize: QUEUE_PAGE_SIZE,
      ...options,
      students: group.map((s) => ({ id: s.id, fullName: s.fullName })),
    };
  });
}
