import { getOffer } from "@/lib/sales/shop";
import { asStudent } from "../../_shared";

/** Offer page; `?promo=CODE` applies a promo code to the price. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const promo = new URL(request.url).searchParams.get("promo")?.trim() || null;
  // Only a try with a code counts against the guessing limit.
  return asStudent(request, (studentId) => getOffer(studentId, id, promo), promo ? "promo" : undefined);
}
