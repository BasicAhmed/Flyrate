import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Public: create an order. The server prices it from the stored rates. */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const [{ getAdminDb }, { createOrder }, { notifyAdmins }] = await Promise.all([
      import("@/lib/firebaseAdmin"),
      import("@/lib/ordersServer"),
      import("@/lib/webPush"),
    ]);
    const db = getAdminDb();
    const { id, summary } = await createOrder(db, body);
    await notifyAdmins(db, { title: "طلب جديد ✈️", body: summary, tag: id, url: "/admin" });
    return NextResponse.json({ id });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 400 });
  }
}
