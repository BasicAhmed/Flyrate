import type { CurrencyCode } from "./corridors";

/** Smart pricing: nudges each flow's margin up or down on top of the margin
 *  Ahmed set, using three signals —
 *   1. time of month  (students get money at month start → busy; mid-month quiet)
 *   2. demand         (this flow's orders in the last 3 days vs its normal pace)
 *   3. volatility     (how much the market moved per day this week — a buffer
 *                      so a 30-minute price lock can't turn into a loss)
 *  The result is always kept between minMargin and maxMargin. Pure code: the
 *  server job feeds it data and stores the result on each rate doc. */

export interface SmartConfig {
  enabled: boolean;
  peakBoost: number; // % points added in the busy days (month end/start)
  quietCut: number; // % points removed mid-month to win volume
  demand: boolean;
  demandMax: number; // biggest demand nudge, % points
  volatility: boolean;
  volMax: number; // biggest volatility buffer, % points
  minMargin: number;
  maxMargin: number;
}

export const DEFAULT_SMART: SmartConfig = {
  enabled: false,
  peakBoost: 0.5,
  quietCut: 0.3,
  demand: true,
  demandMax: 0.5,
  volatility: true,
  volMax: 0.8,
  minMargin: 1.5,
  maxMargin: 8,
};

export function readSmartConfig(d: Record<string, unknown> | undefined | null): SmartConfig {
  const out = { ...DEFAULT_SMART };
  if (!d) return out;
  for (const k of Object.keys(out) as (keyof SmartConfig)[]) {
    const v = d[k];
    if (typeof v === typeof out[k]) (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

export type MonthPhase = "peak" | "normal" | "quiet";

/** Day of month in Malaysia time → busy / normal / quiet. */
export function monthPhase(now = new Date()): { phase: MonthPhase; day: number; days: number } {
  const my = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Kuala_Lumpur" }));
  const day = my.getDate();
  const days = new Date(my.getFullYear(), my.getMonth() + 1, 0).getDate();
  const phase: MonthPhase = day <= 6 || day >= days - 2 ? "peak" : day >= 15 ? "quiet" : "normal";
  return { phase, day, days };
}

export interface SmartInput {
  flow: `${string}>${string}`;
  from: CurrencyCode;
  to: CurrencyCode;
  baseMargin: number;
  recentOrders: number; // last 3 days
  baselineOrders: number; // previous 27 days
  dailyMovePct: number | null; // average absolute daily change, last 7 days
}

export interface SmartResult {
  adj: number; // % points to add (can be negative)
  margin: number; // final margin
  why: string[]; // short Arabic reasons for the admin
}

const r05 = (n: number) => Math.round(n * 20) / 20;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function smartAdjust(cfg: SmartConfig, x: SmartInput, now = new Date()): SmartResult {
  if (!cfg.enabled) return { adj: 0, margin: x.baseMargin, why: [] };
  let adj = 0;
  const why: string[] = [];

  const { phase } = monthPhase(now);
  if (phase === "peak" && cfg.peakBoost) {
    adj += cfg.peakBoost;
    why.push(`بداية/نهاية الشهر +${cfg.peakBoost}`);
  } else if (phase === "quiet" && cfg.quietCut) {
    adj -= cfg.quietCut;
    why.push(`نص الشهر هادي −${cfg.quietCut}`);
  }

  if (cfg.demand && x.recentOrders + x.baselineOrders >= 4) {
    const expected = (x.baselineOrders / 27) * 3;
    const ratio = expected > 0 ? x.recentOrders / expected : x.recentOrders > 0 ? 2 : 1;
    const d = clamp((ratio - 1) * 0.25, -cfg.demandMax / 2, cfg.demandMax);
    if (Math.abs(d) >= 0.05) {
      adj += d;
      why.push(d > 0 ? `طلب عالي ×${ratio.toFixed(1)} +${r05(d)}` : `طلب ضعيف ×${ratio.toFixed(1)} ${r05(d)}`);
    }
  }

  if (cfg.volatility && x.dailyMovePct !== null && x.dailyMovePct > 0.5) {
    const v = clamp((x.dailyMovePct - 0.5) * 0.5, 0, cfg.volMax);
    if (v >= 0.05) {
      adj += v;
      why.push(`السعر متقلب ±${x.dailyMovePct.toFixed(1)}%/يوم +${r05(v)}`);
    }
  }

  const margin = r05(clamp(x.baseMargin + adj, cfg.minMargin, cfg.maxMargin));
  const finalAdj = r05(margin - x.baseMargin);
  if (finalAdj !== r05(adj)) why.push(`داخل الحدود ${cfg.minMargin}–${cfg.maxMargin}%`);
  return { adj: finalAdj, margin, why };
}

/** Average absolute day-to-day % change of the last 8 daily prices. */
export function dailyMove(points: { marketPrice: number }[]): number | null {
  const p = points.slice(-8).map((x) => x.marketPrice).filter((v) => v > 0);
  if (p.length < 3) return null;
  let s = 0;
  for (let i = 1; i < p.length; i++) s += Math.abs(p[i] / p[i - 1] - 1);
  return (s / (p.length - 1)) * 100;
}
