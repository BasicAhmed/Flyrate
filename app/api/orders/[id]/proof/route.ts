import { NextResponse } from "next/server";
import { isOrderId } from "@/lib/ordersCore";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Public: the customer uploads their payment receipt (compressed image). */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  if (!isOrderId(params.id)) return NextResponse.json({ error: "not found" }, { status: 404 });
  try {
    const { image } = await request.json();
    const [{ getAdminDb }, s] = await Promise.all([import("@/lib/firebaseAdmin"), import("@/lib/ordersServer")]);
    const db = getAdminDb();
    const data = s.checkImage(image);
    const ref = s.ordersCol(db).doc(params.id);
    let summary = "";
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new Error("الطلب غير موجود");
      const st = snap.data()!.status;
      const o = snap.data()!;
      summary = `${o.sender?.name ?? ""} — ${Number(o.amountIn).toLocaleString("en-US")} ${o.from} → ${o.to}`;
      if (st !== "awaiting_payment" && st !== "proof_uploaded") throw new Error("الطلب ما بيقبل إيصال حالياً");
      tx.set(s.fileDoc(db, params.id, "proof"), { data, at: new Date() });
      tx.update(ref, {
        status: "proof_uploaded",
        hasProof: true,
        updatedAt: new Date(),
        history: [...(snap.data()!.history ?? []), ...(st === "awaiting_payment" ? [{ status: "proof_uploaded", at: new Date().toISOString() }] : [])],
      });
    });
    const { notifyAdmins } = await import("@/lib/webPush");
    await notifyAdmins(db, { title: "إيصال جديد 🧾 راجع الدفع", body: summary, tag: params.id, url: "/admin" });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 400 });
  }
}
