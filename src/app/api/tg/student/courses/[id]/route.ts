import { getCourseView, StudentStepError } from "@/lib/courses/student";
import { asStudent } from "../../../_shared";

/** One course's tree with progress and sequential locks. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return asStudent(request, async (studentId) => {
    const view = await getCourseView(studentId, id);
    if (!view) throw new StudentStepError(404, "Kurs topilmadi");
    return view;
  });
}
