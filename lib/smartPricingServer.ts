import type { DocumentReference, Firestore } from "firebase-admin/firestore";
import { PAIRS, pairKey } from "./corridors";
import { buildRates, parseRateDoc, type StoredPair } from "./rates";
import { dailyMove, monthPhase, readSmartConfig, smartAdjust, type SmartResult } from "./smartPricing";

const DOC = "settings/smartPricing";
const STALE_HOURS = 12;

/** Recomputes every flow's smart adjustment and stores it on the rate docs
 *  (smartAdj / smartWhy), so every price reader — site, live listeners,
 *  order server — picks it up with no extra reads. Also tidies up orders
 *  that were never paid. Safe to call often. */
export async function runSmartPricing(db: Firestore, opts: { force?: boolean } = {}) {
  const cfgSnap = await db.doc(DOC).get();
  const cfg = readSmartConfig(cfgSnap.data()?.config);
  const last = cfgSnap.data()?.lastRunAt?.toDate?.() as Date | undefined;
  if (!opts.force && last && Date.now() - last.getTime() < 10 * 60_000) return { skipped: true };

  const since = new Date(Date.now() - 30 * 864e5);
  const recentCut = Date.now() - 3 * 864e5;
  const [marginSnap, ratesSnap, histSnap, ordersSnap] = await Promise.all([
    db.doc("settings/margin").get(),
    db.collection("rates").get(),
    db.collection("rateHistory").get(),
    db.collection("orders").where("createdAt", ">=", since).get(),
  ]);
  const defaultMargin = typeof marginSnap.data()?.percent === "number" ? marginSnap.data()!.percent : 3.5;

  // Base margins (without any smart adjustment)
  const map = new Map<string, StoredPair>();
  ratesSnap.forEach((d) => {
    const p = parseRateDoc(d.id, d.data());
    map.set(d.id, { ...p, smart: undefined });
  });
  const base = buildRates(map, defaultMargin);

  // Orders per flow
  const recent: Record<string, number> = {}, older: Record<string, number> = {};
  const stale: DocumentReference[] = [];
  ordersSnap.forEach((d) => {
    const o = d.data();
    const at: Date = o.createdAt?.toDate?.() ?? new Date(0);
    if (o.status === "awaiting_payment" && Date.now() - at.getTime() > STALE_HOURS * 3600_000) stale.push(d.ref);
    if (o.status === "cancelled") return;
    const k = `${o.from}>${o.to}`;
    if (at.getTime() >= recentCut) recent[k] = (recent[k] ?? 0) + 1;
    else older[k] = (older[k] ?? 0) + 1;
  });
  const moves: Record<string, number | null> = {};
  histSnap.forEach((d) => (moves[d.id] = dailyMove(Array.isArray(d.data().entries) ? d.data().entries : [])));

  const flows: Record<string, SmartResult & { base: number }> = {};
  let changed = 0;
  const batch = db.batch();
  for (const { a, b } of PAIRS) {
    const key = pairKey(a, b);
    const adj: Record<string, number> = {}, why: Record<string, string[]> = {};
    for (const [from, to] of [
      [a, b],
      [b, a],
    ] as const) {
      const row = base.find((r) => r.from === from && r.to === to);
      if (!row) continue;
      const flow = `${from}>${to}` as const;
      const res = smartAdjust(cfg, {
        flow,
        from,
        to,
        baseMargin: row.marginPercent,
        recentOrders: recent[flow] ?? 0,
        baselineOrders: older[flow] ?? 0,
        dailyMovePct: moves[key] ?? null,
      });
      adj[flow] = res.adj;
      why[flow] = res.why;
      flows[flow] = { ...res, base: row.marginPercent };
    }
    // Only touch the rate doc when the numbers change (every write wakes all open pages)
    const cur = ratesSnap.docs.find((d) => d.id === key)?.data()?.smartAdj ?? {};
    const same = Object.keys(adj).every((k) => (cur[k] ?? 0) === adj[k]);
    if (map.has(key) && !same) {
      batch.update(db.collection("rates").doc(key), { smartAdj: adj, smartWhy: why });
      changed++;
    }
  }
  // Unpaid for 12h → cancel (keeps the list clean; the customer sees why)
  const nowIso = new Date().toISOString();
  for (const ref of stale.slice(0, 100)) {
    const o = ordersSnap.docs.find((d) => d.ref.path === ref.path)!.data();
    batch.update(ref, {
      status: "cancelled",
      updatedAt: new Date(),
      cancelReason: "ما وصلنا الدفع خلال 12 ساعة — اعمل طلب جديد بالسعر الحالي",
      history: [...(o.history ?? []), { status: "cancelled", at: nowIso }],
    });
  }
  batch.set(
    db.doc(DOC),
    { lastRunAt: new Date(), phase: monthPhase().phase, flows, autoCancelled: stale.length },
    { merge: true }
  );
  await batch.commit();
  return { skipped: false, changed, enabled: cfg.enabled, flows: Object.keys(flows).length, autoCancelled: stale.length };
}
