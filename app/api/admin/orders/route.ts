import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/verifyAdmin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Admin: orders, newest first.
 *  ?since=ISO → only orders changed after that time (cheap polling:
 *  usually zero reads instead of hundreds). */
export async function GET(request: Request) {
  try {
    await requireAdmin(request);
  } catch {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const since = new URL(request.url).searchParams.get("since");
    const [{ getAdminDb }, s] = await Promise.all([import("@/lib/firebaseAdmin"), import("@/lib/ordersServer")]);
    const col = s.ordersCol(getAdminDb());
    const sinceDate = since ? new Date(since) : null;
    const snap =
      sinceDate && !isNaN(sinceDate.getTime())
        ? await col.where("updatedAt", ">", sinceDate).limit(200).get()
        : await col.orderBy("createdAt", "desc").limit(200).get();
    return NextResponse.json({ orders: snap.docs.map((d) => s.toAdmin(d.id, d.data())), at: new Date().toISOString() });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
