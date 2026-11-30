import { NextResponse } from "next/server";
import { isOrderId } from "@/lib/ordersCore";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Public: one order by its (unguessable) id, for the tracking page. */
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  if (!isOrderId(params.id)) return NextResponse.json({ error: "not found" }, { status: 404 });
  try {
    const [{ getAdminDb }, s] = await Promise.all([import("@/lib/firebaseAdmin"), import("@/lib/ordersServer")]);
    const db = getAdminDb();
    const snap = await s.ordersCol(db).doc(params.id).get();
    if (!snap.exists) return NextResponse.json({ error: "not found" }, { status: 404 });
    const d = snap.data()!;
    const pay = d.status === "awaiting_payment" ? await s.loadPayAccounts(db, d.from) : [];
    return NextResponse.json({ order: s.toPublic(snap.id, d, pay) });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
