import { setProblemDone } from "@/lib/courses/student";
import { asStudent, bodyOf } from "../../../../_shared";

/** `{ done: boolean }` — "Yechdim" on a problem step, or taking it back. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return asStudent(request, async (studentId) =>
    setProblemDone(studentId, id, (await bodyOf(request)).done)
  );
}
