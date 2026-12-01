import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/verifyAdmin";
import type { Firestore } from "firebase-admin/firestore";
import { readSmartConfig } from "@/lib/smartPricing";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Admin: smart pricing settings + the latest per-flow result.
 *  POST { config } saves and recalculates; POST { run: true } recalculates. */
async function state(db: Firestore) {
  const d = (await db.doc("settings/smartPricing").get()).data() ?? {};
  return {
    config: readSmartConfig(d.config),
    flows: d.flows ?? {},
    phase: d.phase ?? null,
    lastRunAt: d.lastRunAt?.toDate?.().toISOString?.() ?? null,
    autoCancelled: d.autoCancelled ?? 0,
  };
}

export async function GET(request: Request) {
  try {
    await requireAdmin(request);
  } catch {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const { getAdminDb } = await import("@/lib/firebaseAdmin");
    return NextResponse.json(await state(getAdminDb()));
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
    const [{ getAdminDb }, { runSmartPricing }] = await Promise.all([import("@/lib/firebaseAdmin"), import("@/lib/smartPricingServer")]);
    const db = getAdminDb();
    if (body.config) {
      const cfg = readSmartConfig(body.config);
      if (cfg.minMargin > cfg.maxMargin) throw new Error("الحد الأدنى أكبر من الأعلى");
      await db.doc("settings/smartPricing").set({ config: cfg }, { merge: true });
    }
    await runSmartPricing(db, { force: true });
    revalidatePath("/");
    return NextResponse.json(await state(db));
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 400 });
  }
}
