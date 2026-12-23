import { getMenteeStep, gradeProblem } from "@/lib/courses/mentor";
import { asStudent, bodyOf } from "../../../../_shared";

type Ctx = { params: Promise<{ student: string; course: string; step: string }> };

/** The step with its answer and solutions (mentor only). */
export async function GET(request: Request, { params }: Ctx) {
  const p = await params;
  return asStudent(request, (id) => getMenteeStep(id, p.student, p.course, p.step));
}

/** `{ action: "grade" | "return", score, comment }` on a problem. */
export async function POST(request: Request, { params }: Ctx) {
  const p = await params;
  return asStudent(request, async (id) =>
    gradeProblem(id, p.student, p.course, p.step, await bodyOf(request))
  );
}
