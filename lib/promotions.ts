import { isForwardDirection, type CurrencyCode } from "./corridors";
import { roundForDisplay } from "./format";

/** VIP pricing: a transfer worth at least VIP_THRESHOLD_USD (measured in
 *  USDT at mid-market) pays half of FlyRate's margin on that flow.
 *  Used by the calculator (display) and the order server (real price),
 *  so both always agree. */
export const VIP_THRESHOLD_USD = 2500;
export const VIP_MARGIN_FACTOR = 0.5;

interface RowLike {
  marketPrice: number;
  buyPrice?: number;
  sellPrice?: number;
  marginPercent: number;
  rate: number;
}

/** Customer rate for this flow with the margin reduced to VIP level. */
export function vipRate(row: RowLike, from: CurrencyCode, to: CurrencyCode): number {
  const m = (row.marginPercent * VIP_MARGIN_FACTOR) / 100;
  const raw = isForwardDirection(from, to)
    ? (row.buyPrice ?? row.marketPrice) * (1 + m)
    : (row.sellPrice ?? row.marketPrice) * (1 - m);
  return roundForDisplay(raw);
}

export const isVip = (usd: number | null | undefined) => usd != null && usd >= VIP_THRESHOLD_USD;
