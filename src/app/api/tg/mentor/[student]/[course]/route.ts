import { getMenteeCourse, removeMentor } from "@/lib/courses/mentor";
import { asStudent } from "../../../_shared";

type Ctx = { params: Promise<{ student: string; course: string }> };

/** A student's results in a course, for their mentor. */
export async function GET(request: Request, { params }: Ctx) {
  const p = await params;
  return asStudent(request, (id) => getMenteeCourse(id, p.student, p.course));
}

/** The mentor stops checking this student. */
export async function DELETE(request: Request, { params }: Ctx) {
  const p = await params;
  return asStudent(request, async (id) => {
    await removeMentor(p.student, p.course, { mentorId: id });
    return { ok: true };
  });
}
