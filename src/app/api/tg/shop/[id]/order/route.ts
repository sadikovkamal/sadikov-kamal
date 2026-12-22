import { placeOrder } from "@/lib/sales/orders";
import { asStudent, bodyOf } from "../../../_shared";

/** `{ method, promo }` → the course (free), an invoice link, or card details. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return asStudent(request, async (studentId) => placeOrder(studentId, id, await bodyOf(request)), "order");
}
