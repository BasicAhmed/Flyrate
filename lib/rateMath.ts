import { PAIRS, isForwardDirection, isMultiplyCorridor, type CurrencyCode } from "./corridors";
import type { RateRow } from "./rates";

/** Pure conversion helpers — kept free of Firebase so the public pages
 *  can use them without loading the database library up front. */

export const flowKey = (from: CurrencyCode, to: CurrencyCode) => `${from}>${to}`;

/** Shortest chain of corridors between two currencies (breadth-first), e.g.
 *  USD → MYR → ZAR → USDT. Null if they aren't connected at all. */
function corridorPath(from: CurrencyCode, to: CurrencyCode): CurrencyCode[] | null {
  const prev = new Map<CurrencyCode, CurrencyCode>();
  const seen = new Set<CurrencyCode>([from]);
  const queue: CurrencyCode[] = [from];
  while (queue.length) {
    const cur = queue.shift()!;
    if (cur === to) break;
    for (const p of PAIRS) {
      const n = p.a === cur ? p.b : p.b === cur ? p.a : null;
      if (!n || seen.has(n)) continue;
      seen.add(n);
      prev.set(n, cur);
      queue.push(n);
    }
  }
  if (!seen.has(to)) return null;
  const path: CurrencyCode[] = [to];
  while (path[0] !== from) path.unshift(prev.get(path[0])!);
  return path;
}

/** Converts an amount between any two supported currencies at customer
 *  rates, following the shortest corridor chain (direct pair if one
 *  exists). Returns null only if a required leg isn't priced — customer-
 *  facing math fails safe, not silently wrong. */
export function convertBetween(
  amount: number,
  from: CurrencyCode,
  to: CurrencyCode,
  rates: RateRow[]
): number | null {
  if (from === to) return amount;
  const path = corridorPath(from, to);
  if (!path) return null;
  let amt = amount;
  for (let i = 0; i < path.length - 1; i++) {
    const row = rates.find((r) => r.from === path[i] && r.to === path[i + 1]);
    if (!row) return null;
    amt = isMultiplyCorridor(path[i], path[i + 1]) ? amt * row.rate : amt / row.rate;
  }
  return amt;
}

/** Same routing as convertBetween, but at the fair mid-market price (no
 *  margin) — used for bookkeeping, e.g. valuing today's MYR sales in USD.
 *  USDT is treated as USD. marketPrice is "a per 1 b", so a→b divides and
 *  b→a multiplies. */
export function convertMid(
  amount: number,
  from: CurrencyCode,
  to: CurrencyCode,
  rates: RateRow[]
): number | null {
  if (from === to) return amount;
  const path = corridorPath(from, to);
  if (!path) return null;
  let amt = amount;
  for (let i = 0; i < path.length - 1; i++) {
    const row = rates.find((r) => r.from === path[i] && r.to === path[i + 1]);
    if (!row || !row.marketPrice) return null;
    amt = isForwardDirection(path[i], path[i + 1]) ? amt / row.marketPrice : amt * row.marketPrice;
  }
  return amt;
}

