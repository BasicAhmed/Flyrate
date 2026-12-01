import { NextResponse } from "next/server";
import type { DocumentSnapshot } from "firebase-admin/firestore";
import { isOrderId, isRequestId } from "@/lib/ordersCore";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Public: "my orders" — the browser sends the order/request ids it
 *  created (kept on the device); unknown ids are simply skipped. */
export async function POST(request: Request) {
  try {
    const { ids, requests } = await request.json();
    const oIds = (Array.isArray(ids) ? ids : []).filter((x: unknown) => typeof x === "string" && isOrderId(x)).slice(0, 40);
    const rIds = (Array.isArray(requests) ? requests : []).filter((x: unknown) => typeof x === "string" && isRequestId(x)).slice(0, 20);
    const [{ getAdminDb }, s] = await Promise.all([import("@/lib/firebaseAdmin"), import("@/lib/ordersServer")]);
    const db = getAdminDb();
    const [orderSnaps, reqs] = await Promise.all([
      oIds.length ? db.getAll(...oIds.map((id: string) => s.ordersCol(db).doc(id))) : Promise.resolve([] as DocumentSnapshot[]),
      Promise.all(rIds.map((id: string) => s.getPublicRequest(db, id))),
    ]);
    return NextResponse.json({
      orders: orderSnaps.filter((d) => d.exists).map((d) => s.toPublic(d.id, d.data()!)),
      requests: reqs.filter(Boolean),
    });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 400 });
  }
}
