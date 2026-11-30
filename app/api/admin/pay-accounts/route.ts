import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/verifyAdmin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Admin: the accounts customers pay into, per currency. */
export async function GET(request: Request) {
  try {
    await requireAdmin(request);
  } catch {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const { getAdminDb } = await import("@/lib/firebaseAdmin");
    const snap = await getAdminDb().doc("settings/paymentAccounts").get();
    return NextResponse.json({ byCurrency: (snap.exists && snap.data()?.byCurrency) || {} });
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
    const { byCurrency } = await request.json();
    const clean: Record<string, { label: string; details: string }[]> = {};
    for (const [cur, list] of Object.entries(byCurrency ?? {})) {
      if (!/^[A-Z]{3,4}$/.test(cur) || !Array.isArray(list)) continue;
      clean[cur] = list
        .map((a) => ({ label: String(a?.label ?? "").slice(0, 60), details: String(a?.details ?? "").slice(0, 300) }))
        .filter((a) => a.details.trim())
        .slice(0, 6);
    }
    const { getAdminDb } = await import("@/lib/firebaseAdmin");
    await getAdminDb().doc("settings/paymentAccounts").set({ byCurrency: clean, updatedAt: new Date() });
    return NextResponse.json({ byCurrency: clean });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 400 });
  }
}
