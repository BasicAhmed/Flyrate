import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/verifyAdmin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Admin: latest orders (newest first). */
export async function GET(request: Request) {
  try {
    await requireAdmin(request);
  } catch {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const [{ getAdminDb }, s] = await Promise.all([import("@/lib/firebaseAdmin"), import("@/lib/ordersServer")]);
    const snap = await s.ordersCol(getAdminDb()).orderBy("createdAt", "desc").limit(300).get();
    return NextResponse.json({ orders: snap.docs.map((d) => s.toAdmin(d.id, d.data())) });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
