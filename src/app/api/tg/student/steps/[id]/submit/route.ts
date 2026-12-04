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
    // Refuse oversized bodies before buffering them (5 photos + multipart
    // overhead). A declared Content-Length must be sane; a body without one
    // (chunked) is read through a byte cap instead of trusted blindly.
    const maxBytes = MAX_SUBMISSION_IMAGES * MAX_SUBMISSION_IMAGE_BYTES + 64 * 1024;
    const tooLarge = () => new StudentStepError(400, "Rasmlar hajmi juda katta");
    const header = request.headers.get("content-length");
    let form: FormData | null;
    if (header !== null) {
      const length = Number(header);
      if (!Number.isFinite(length) || length <= 0) {
        throw new StudentStepError(400, "Rasmlar yuborilmadi");
      }
      if (length > maxBytes) throw tooLarge();
      form = await request.formData().catch(() => null);
    } else {
      const body = await readCapped(request, maxBytes);
      if (body === "too-large") throw tooLarge();
      if (!body || body.byteLength === 0) throw new StudentStepError(400, "Rasmlar yuborilmadi");
      form = await new Response(body as BodyInit, {
        headers: { "content-type": request.headers.get("content-type") ?? "" },
      })
        .formData()
        .catch(() => null);
    }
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

/** Read the whole body, or "too-large" as soon as it passes `max` bytes. */
async function readCapped(request: Request, max: number): Promise<Uint8Array | "too-large" | null> {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => {});
      return "too-large";
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}
