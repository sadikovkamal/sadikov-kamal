import { acceptMentorLink, viewMentorLink } from "@/lib/courses/mentor";
import { asStudent } from "../../../_shared";

type Ctx = { params: Promise<{ token: string }> };

/** Who asks for a mentor, and in which course. */
export async function GET(request: Request, { params }: Ctx) {
  const { token } = await params;
  return asStudent(request, (id) => viewMentorLink(id, token));
}

/** Agree: the opener becomes the student's mentor. */
export async function POST(request: Request, { params }: Ctx) {
  const { token } = await params;
  return asStudent(request, (id) => acceptMentorLink(id, token));
}
