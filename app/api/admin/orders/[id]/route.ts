import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/verifyAdmin";
import { isOrderId, type OrderStatus } from "@/lib/ordersCore";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Admin actions on one order:
 *  confirm  → payment received, now sending (processing)
 *  complete → delivered: stores the payout receipt, the amount actually
 *             paid, and records the sale (with profit) in one transaction
 *  cancel   → cancelled with a reason
 *  reopen   → back to awaiting payment */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  try {
    await requireAdmin(request);
  } catch {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!isOrderId(params.id)) return NextResponse.json({ error: "not found" }, { status: 404 });
  try {
    const body = await request.json();
    const [{ getAdminDb }, s] = await Promise.all([import("@/lib/firebaseAdmin"), import("@/lib/ordersServer")]);
    const db = getAdminDb();
    const ref = s.ordersCol(db).doc(params.id);
    const nowIso = new Date().toISOString();

    const result = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new Error("الطلب غير موجود");
      const d = snap.data()!;
      const push = (st: OrderStatus) => [...(d.history ?? []), { status: st, at: nowIso }];

      if (body.action === "confirm") {
        tx.update(ref, { status: "processing", history: push("processing"), updatedAt: new Date() });
        return { sale: null };
      }
      if (body.action === "cancel") {
        tx.update(ref, { status: "cancelled", cancelReason: String(body.reason ?? "").slice(0, 200) || null, history: push("cancelled"), updatedAt: new Date() });
        return { sale: null };
      }
      if (body.action === "reopen") {
        tx.update(ref, { status: "awaiting_payment", cancelReason: null, history: push("awaiting_payment"), updatedAt: new Date() });
        return { sale: null };
      }
      if (body.action === "complete") {
        if (d.status === "delivered") throw new Error("الطلب مكتمل من قبل");
        const paid = Number(body.paid ?? d.amountOut);
        if (!(paid > 0)) throw new Error("المبلغ المدفوع غير صحيح");
        const profitUsd = Math.round((d.atBinanceOut - paid) * (d.toUsd || 0) * 100) / 100;
        const margin = d.usdIn > 0 ? Math.round((profitUsd / d.usdIn) * 10000) / 100 : 0;
        if (body.payoutImage) tx.set(s.fileDoc(db, params.id, "payout"), { data: s.checkImage(body.payoutImage), at: new Date() });
        const saleRef = db.collection("sales").doc();
        const sale = {
          date: /^\d{4}-\d{2}-\d{2}$/.test(String(body.date)) ? String(body.date) : nowIso.slice(0, 10),
          currency: d.from,
          amount: d.amountIn,
          usd: Math.round(d.usdIn * 100) / 100,
          margin,
          profit: profitUsd,
          toCurrency: d.to,
          paid,
          suggested: d.amountOut,
          rate: d.rateLine,
          orderId: params.id,
          createdAt: new Date(),
        };
        tx.set(saleRef, sale);
        tx.update(ref, {
          status: "delivered",
          paidOut: paid,
          profitUsd,
          saleId: saleRef.id,
          hasPayout: !!body.payoutImage || !!d.hasPayout,
          history: push("delivered"),
          updatedAt: new Date(),
        });
        return { sale: { ...sale, id: saleRef.id, createdAt: nowIso } };
      }
      throw new Error("إجراء غير معروف");
    });

    const fresh = await ref.get();
    return NextResponse.json({ order: s.toAdmin(fresh.id, fresh.data()!), sale: result.sale });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 400 });
  }
}
