import { NextResponse } from "next/server";
import { isOrderId, isRequestId } from "@/lib/ordersCore";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Public (by order id): the payment or payout receipt image. */
export async function GET(request: Request, { params }: { params: { id: string } }) {
  const k = new URL(request.url).searchParams.get("kind");
  const kind = k === "payout" ? "payout" : k === "qr" ? "qr" : "proof";
  if (!isOrderId(params.id) && !(kind === "qr" && isRequestId(params.id))) return NextResponse.json({ error: "not found" }, { status: 404 });
  try {
    const [{ getAdminDb }, s] = await Promise.all([import("@/lib/firebaseAdmin"), import("@/lib/ordersServer")]);
    const snap = await s.fileDoc(getAdminDb(), params.id, kind).get();
    if (!snap.exists) return NextResponse.json({ error: "not found" }, { status: 404 });
    return NextResponse.json({ data: snap.data()!.data });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
