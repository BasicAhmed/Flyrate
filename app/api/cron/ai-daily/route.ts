import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

/** Every morning (Vercel cron, ~8:00 Malaysia time):
 *  1. AI pricing review — applied automatically only if autopilot is on
 *  2. Morning brief — saved and pushed to the admin's phone */
export async function GET(request: Request) {
  if (request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const [{ getAdminDb }, core, admin, { notifyAdmins }] = await Promise.all([
    import("@/lib/firebaseAdmin"),
    import("@/lib/ai/core"),
    import("@/lib/ai/admin"),
    import("@/lib/webPush"),
  ]);
  if (!core.aiEnabled()) return NextResponse.json({ skipped: "no ANTHROPIC_API_KEY" });
  const db = getAdminDb();
  const out: Record<string, unknown> = {};
  try {
    const autopilot = !!(await db.doc("settings/aiPricing").get()).data()?.autopilot;
    const last = await admin.aiPricing(db, { apply: autopilot });
    out.pricing = { suggestions: last.suggestions.length, applied: last.suggestions.filter((s) => s.applied).length };
    if (autopilot) {
      const { runSmartPricing } = await import("@/lib/smartPricingServer");
      await runSmartPricing(db, { force: true }).catch(() => null);
      const { revalidatePath } = await import("next/cache");
      revalidatePath("/");
    }
  } catch (e) {
    out.pricingError = e instanceof Error ? e.message : String(e);
  }
  try {
    const brief = await admin.morningBrief(db);
    out.brief = brief.headline;
    await notifyAdmins(db, { title: "☀️ ملخص الصباح", body: brief.headline, tag: "brief", url: "/admin" });
  } catch (e) {
    out.briefError = e instanceof Error ? e.message : String(e);
  }
  return NextResponse.json(out);
}
