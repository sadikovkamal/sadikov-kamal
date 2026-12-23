import { createMentorLink, MentorError, removeMentor } from "@/lib/courses/mentor";
import { asStudent, bodyOf } from "../../../../_shared";

/** `{ action: "link" }` → a link to send to the teacher; `"remove"` ends the mentorship. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return asStudent(request, async (studentId) => {
    const { action } = await bodyOf(request);
    if (action === "link") return createMentorLink(studentId, id);
    if (action !== "remove") throw new MentorError(400, "Noto'g'ri amal");
    await removeMentor(studentId, id);
    return { ok: true };
  });
}
