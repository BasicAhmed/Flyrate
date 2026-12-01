import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/verifyAdmin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Admin phone notifications.
 *  GET  → the public key the phone subscribes with
 *  POST { subscription }        → save this device
 *  POST { unsubscribe: endpoint } → remove this device
 *  POST { test: true }          → send a test notification */
export async function GET(request: Request) {
  try {
    await requireAdmin(request);
  } catch {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const [{ getAdminDb }, { getVapid }] = await Promise.all([import("@/lib/firebaseAdmin"), import("@/lib/webPush")]);
    const v = await getVapid(getAdminDb());
    return NextResponse.json({ publicKey: v.publicKey });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    await requireAdmin(request);
  } catch {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const body = await request.json();
    const [{ getAdminDb }, wp] = await Promise.all([import("@/lib/firebaseAdmin"), import("@/lib/webPush")]);
    const db = getAdminDb();
    if (body.subscription) {
      const s = body.subscription;
      if (typeof s.endpoint !== "string" || !/^https:\/\//.test(s.endpoint) || !s.keys?.p256dh || !s.keys?.auth)
        throw new Error("اشتراك غير صالح");
      await db.collection("pushSubs").doc(wp.subId(s.endpoint)).set({
        endpoint: s.endpoint,
        keys: { p256dh: String(s.keys.p256dh), auth: String(s.keys.auth) },
        device: String(body.device ?? "").slice(0, 120),
        createdAt: new Date(),
      });
      return NextResponse.json({ ok: true });
    }
    if (typeof body.unsubscribe === "string") {
      await db.collection("pushSubs").doc(wp.subId(body.unsubscribe)).delete();
      return NextResponse.json({ ok: true });
    }
    if (body.test) {
      const n = await wp.notifyAdmins(db, { title: "FlyRate ✈️", body: "الإشعارات شغالة — بنرسل ليك هنا أي طلب جديد", tag: "test" });
      return NextResponse.json({ ok: true, devices: n });
    }
    throw new Error("طلب غير معروف");
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 400 });
  }
}
