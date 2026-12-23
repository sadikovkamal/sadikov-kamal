import { listMentees } from "@/lib/courses/mentor";
import { asStudent } from "../_shared";

/** "O'quvchilarim": students this account mentors, per course. */
export async function GET(request: Request) {
  return asStudent(request, async (id) => ({ mentees: await listMentees(id) }));
}
