import {
  MAX_SUBMISSION_IMAGE_BYTES,
  MAX_SUBMISSION_IMAGES,
  StudentStepError,
  submitProblem,
} from "@/lib/courses/student";
import { notifyNewSubmission } from "@/lib/courses/notifications";
import { submissionsBucket } from "@/lib/storage/submissions-bucket";
import { asStudent } from "../../../_shared";

/** Problem solution: multipart `images` (1–5 photos) → private bucket. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return asStudent(request, async (studentId) => {
    // Refuse oversized bodies before buffering them (5 photos + multipart overhead).
    const length = Number(request.headers.get("content-length") ?? 0);
    if (length > MAX_SUBMISSION_IMAGES * MAX_SUBMISSION_IMAGE_BYTES + 64 * 1024) {
      throw new StudentStepError(400, "Rasmlar hajmi juda katta");
    }
    const form = await request.formData().catch(() => null);
    const files = (form?.getAll("images") ?? []).filter((f): f is File => f instanceof File);
    if (files.length > MAX_SUBMISSION_IMAGES) {
      throw new StudentStepError(400, `Ko'pi bilan ${MAX_SUBMISSION_IMAGES} ta rasm yuborish mumkin`);
    }
    const images = await Promise.all(files.map(async (f) => new Uint8Array(await f.arrayBuffer())));
    const result = await submitProblem(studentId, id, images, submissionsBucket());
    await notifyNewSubmission(result.submissionId);
    return result;
  }, "submit");
}
