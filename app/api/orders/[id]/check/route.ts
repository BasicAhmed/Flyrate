import { NextResponse } from "next/server";
import { isOrderId } from "@/lib/ordersCore";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/** Runs the AI receipt check. Called by the tracking page right after an
 *  upload (fire-and-forget) and by the admin "re-check" button. Tells the
 *  admin's phone when a receipt needs a closer look. */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  if (!isOrderId(params.id)) return NextResponse.json({ error: "not found" }, { status: 404 });
  try {
    const [{ getAdminDb }, { checkReceipt }, { aiEnabled }, s] = await Promise.all([
      import("@/lib/firebaseAdmin"),
      import("@/lib/ai/receipt"),
      import("@/lib/ai/core"),
      import("@/lib/ordersServer"),
    ]);
    if (!aiEnabled()) return NextResponse.json({ skipped: true });
    const db = getAdminDb();
    const [snap, proof] = await Promise.all([s.ordersCol(db).doc(params.id).get(), s.fileDoc(db, params.id, "proof").get()]);
    if (!snap.exists || !proof.exists) return NextResponse.json({ error: "no receipt" }, { status: 404 });
    // Only spend AI on a receipt we haven't checked yet (admins can force a re-check)
    const prev = snap.data()?.receiptCheck?.checkedAt as string | undefined;
    const proofAt: Date | undefined = proof.data()?.at?.toDate?.();
    let force = false;
    if (new URL(request.url).searchParams.get("force") === "1") {
      const { requireAdmin } = await import("@/lib/verifyAdmin");
      await requireAdmin(request);
      force = true;
    }
    if (!force && prev && (!proofAt || proofAt.getTime() <= new Date(prev).getTime()))
      return NextResponse.json({ check: snap.data()!.receiptCheck });
    const check = await checkReceipt(db, params.id);
    if (check.verdict !== "ok") {
      const { notifyAdmins } = await import("@/lib/webPush");
      await notifyAdmins(db, {
        title: check.verdict === "reject" ? "⛔ إيصال مرفوض من الفحص" : "⚠️ إيصال يحتاج مراجعة",
        body: `${params.id} — ${check.issues[0] ?? check.summary}`,
        tag: params.id + "-check",
        url: "/admin",
      });
    }
    return NextResponse.json({ check });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 400 });
  }
}
