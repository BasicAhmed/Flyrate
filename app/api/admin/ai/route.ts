import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/verifyAdmin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

async function load() {
  const [{ getAdminDb }, core, admin] = await Promise.all([import("@/lib/firebaseAdmin"), import("@/lib/ai/core"), import("@/lib/ai/admin")]);
  return { db: getAdminDb(), core, admin };
}

/** Admin AI: state (GET) and actions (POST { action, ... }). */
export async function GET(request: Request) {
  try {
    await requireAdmin(request);
  } catch {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const { db, core, admin } = await load();
    const [usage, pricing, brief, competitors] = await Promise.all([
      core.aiUsage(db),
      db.doc("settings/aiPricing").get(),
      db.doc("settings/aiBrief").get(),
      admin.competitorTable(db),
    ]);
    const p = pricing.data() ?? {};
    return NextResponse.json({
      enabled: core.aiEnabled(),
      usage,
      pricing: { autopilot: !!p.autopilot, maxStep: p.maxStep ?? 0.5, last: p.last ?? null },
      brief: brief.data() ?? null,
      competitors,
    });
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
    const { db, admin } = await load();
    switch (body.action) {
      case "pricing.run":
        return NextResponse.json({ last: await admin.aiPricing(db, { apply: false }) });
      case "pricing.apply": {
        const last = (await db.doc("settings/aiPricing").get()).data()?.last;
        const pick = new Set<string>(Array.isArray(body.flows) ? body.flows : []);
        const list = (last?.suggestions ?? []).filter((s: { flow: string; applied?: boolean }) => pick.has(s.flow) && !s.applied);
        const n = await admin.applyMargins(db, list);
        const { runSmartPricing } = await import("@/lib/smartPricingServer");
        await runSmartPricing(db, { force: true }).catch(() => null);
        const { revalidatePath } = await import("next/cache");
        revalidatePath("/");
        return NextResponse.json({ applied: n });
      }
      case "pricing.settings":
        await db.doc("settings/aiPricing").set(
          { autopilot: !!body.autopilot, maxStep: Math.min(2, Math.max(0.1, Number(body.maxStep) || 0.5)) },
          { merge: true }
        );
        return NextResponse.json({ ok: true });
      case "competitors.read": {
        const { checkImage } = await import("@/lib/ordersServer");
        const imgs = (Array.isArray(body.images) ? body.images : []).map(checkImage);
        if (!imgs.length) throw new Error("ارفع صورة واحدة على الأقل");
        return NextResponse.json({ entries: await admin.readCompetitors(db, imgs, body.note), table: await admin.competitorTable(db) });
      }
      case "brief.run":
        return NextResponse.json({ brief: await admin.morningBrief(db) });
      case "reply":
        return NextResponse.json({ message: await admin.draftReply(db, String(body.orderId), body.instruction) });
      case "usage.cap":
        await db.doc("settings/aiUsage").set({ cap: Math.max(0, Math.round(Number(body.cap) || 0)) }, { merge: true });
        return NextResponse.json({ ok: true });
      default:
        throw new Error("إجراء غير معروف");
    }
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 400 });
  }
}
