import type { Firestore, DocumentData } from "firebase-admin/firestore";
import { buildRates, convertBetween, convertMid, parseRateDoc, type RateRow, type StoredPair } from "./rates";
import { isForwardDirection, isMultiplyCorridor, validToCurrencies, CURRENCIES, type CurrencyCode } from "./corridors";
import { formatRate } from "./format";
import { DISCOUNT_AMOUNT_USDT, DISCOUNT_THRESHOLD_USDT } from "./promotions";
import { PAYOUT_METHODS } from "./payout";
import {
  PRICE_LOCK_MIN,
  newOrderId,
  type AdminOrder,
  type OrderRecipient,
  type OrderStatus,
  type PublicOrder,
} from "./ordersCore";

/** Server-only order logic (Admin SDK). Prices are always recomputed here
 *  from the stored rates — the browser never decides the price. */

const ORDERS = "orders";
const FILES = "orderFiles";

export async function loadServerRates(db: Firestore): Promise<{ rates: RateRow[]; disabled: string[] }> {
  const [marginSnap, ratesSnap, flowsSnap] = await Promise.all([
    db.doc("settings/margin").get(),
    db.collection("rates").get(),
    db.doc("settings/flows").get(),
  ]);
  const m = marginSnap.exists ? marginSnap.data()?.percent : undefined;
  const margin = typeof m === "number" ? m : 3.5;
  const map = new Map<string, StoredPair>();
  ratesSnap.forEach((d) => map.set(d.id, parseRateDoc(d.id, d.data() as never)));
  const disabled = flowsSnap.exists && Array.isArray(flowsSnap.data()?.disabled) ? flowsSnap.data()!.disabled : [];
  return { rates: buildRates(map, margin), disabled };
}

export async function loadPayAccounts(db: Firestore, cur: CurrencyCode) {
  const snap = await db.doc("settings/paymentAccounts").get();
  const list = snap.exists ? snap.data()?.byCurrency?.[cur] : undefined; // set in admin → الطلبات → حسابات الدفع
  return Array.isArray(list)
    ? list.filter((a) => a && typeof a.details === "string").map((a) => ({ label: String(a.label ?? ""), details: String(a.details) }))
    : [];
}

export interface Quote {
  amountIn: number;
  amountOut: number;
  discountOut: number;
  rate: number;
  rateLine: string;
  margin: number;
  usdIn: number;
  atBinanceOut: number;
  toUsd: number;
}

/** Same math as the public calculator. */
export function quote(from: CurrencyCode, to: CurrencyCode, amount: number, mode: "send" | "receive", rates: RateRow[]): Quote | null {
  const row = rates.find((r) => r.from === from && r.to === to);
  if (!row || !(amount > 0)) return null;
  const mult = isMultiplyCorridor(from, to);
  const amountIn = mode === "send" ? amount : mult ? amount / row.rate : amount * row.rate;
  const received = mode === "receive" ? amount : mult ? amount * row.rate : amount / row.rate;
  const usdt = convertBetween(amountIn, from, "USDT", rates);
  const discountOut = usdt !== null && usdt >= DISCOUNT_THRESHOLD_USDT ? convertBetween(DISCOUNT_AMOUNT_USDT, "USDT", to, rates) ?? 0 : 0;
  const forward = isForwardDirection(from, to);
  const base = forward ? row.buyPrice ?? row.marketPrice : row.sellPrice ?? row.marketPrice;
  const atBinanceOut = mult ? amountIn * base : amountIn / base;
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return {
    amountIn: r2(amountIn),
    amountOut: r2(received + discountOut),
    discountOut: r2(discountOut),
    rate: row.rate,
    rateLine: mult ? `1 ${from} = ${formatRate(row.rate)} ${to}` : `1 ${to} = ${formatRate(row.rate)} ${from}`,
    margin: row.marginPercent,
    usdIn: from === "USD" || from === "USDT" ? amountIn : convertMid(amountIn, from, "USDT", rates) ?? 0,
    atBinanceOut,
    toUsd: to === "USD" || to === "USDT" ? 1 : convertMid(1, to, "USDT", rates) ?? 0,
  };
}

const clip = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);

export async function createOrder(
  db: Firestore,
  body: {
    from: string;
    to: string;
    amount: number;
    mode: "send" | "receive";
    sender: { name: string; phone: string };
    recipient: { method: string; fields: Record<string, string> };
    note?: string;
  }
): Promise<{ id: string; summary: string }> {
  const from = body.from as CurrencyCode, to = body.to as CurrencyCode;
  if (!CURRENCIES[from] || !validToCurrencies(from).some((c) => c.code === to)) throw new Error("المسار غير متاح");
  const amount = Number(body.amount);
  if (!(amount > 0) || amount > 1e10) throw new Error("المبلغ غير صحيح");
  const name = clip(body.sender?.name, 80), phone = clip(body.sender?.phone, 30);
  if (name.length < 2 || phone.replace(/\D/g, "").length < 7) throw new Error("اكتب اسمك ورقم واتساب صحيح");

  const method = PAYOUT_METHODS[to]?.find((m) => m.id === body.recipient?.method);
  if (!method) throw new Error("اختار طريقة الاستلام");
  const fields = method.fields.map((f) => ({ key: f.key, label: f.label, value: clip(body.recipient.fields?.[f.key], 120) }));
  if (fields.some((f) => !f.value)) throw new Error("كمّل بيانات المستلم");
  const recipient: OrderRecipient = { method: method.id, methodLabel: method.label, fields };

  const { rates, disabled } = await loadServerRates(db);
  if (disabled.includes(`${from}>${to}`)) throw new Error("التحويل في الاتجاه ده متوقف مؤقتاً");
  const q = quote(from, to, amount, body.mode === "receive" ? "receive" : "send", rates);
  if (!q) throw new Error("ما في سعر للمسار ده حالياً");

  const now = new Date();
  const lockedUntil = new Date(now.getTime() + PRICE_LOCK_MIN * 60_000);
  // Unique id; retry on the (very unlikely) collision
  for (let i = 0; i < 5; i++) {
    const id = newOrderId();
    const ref = db.collection(ORDERS).doc(id);
    try {
      await ref.create({
        status: "awaiting_payment" as OrderStatus,
        from,
        to,
        ...q,
        sender: { name, phone },
        recipient,
        note: clip(body.note, 300) || null,
        createdAt: now,
        lockedUntil,
        history: [{ status: "awaiting_payment", at: now.toISOString() }],
        hasProof: false,
        hasPayout: false,
      });
      const n = (x: number) => x.toLocaleString("en-US", { maximumFractionDigits: 2 });
      return { id, summary: `${name} — ${n(q.amountIn)} ${from} → ${n(q.amountOut)} ${to}` };
    } catch (e) {
      if (i === 4) throw e;
    }
  }
  throw new Error("تعذر إنشاء الطلب");
}

const iso = (v: unknown) =>
  v && typeof (v as { toDate?: () => Date }).toDate === "function" ? (v as { toDate: () => Date }).toDate().toISOString() : String(v ?? "");

export function toPublic(id: string, d: DocumentData, payAccounts: PublicOrder["payAccounts"] = []): PublicOrder {
  return {
    id,
    status: d.status,
    from: d.from,
    to: d.to,
    amountIn: d.amountIn,
    amountOut: d.amountOut,
    rateLine: d.rateLine,
    discountOut: d.discountOut ?? 0,
    sender: d.sender,
    recipient: d.recipient,
    note: d.note ?? undefined,
    createdAt: iso(d.createdAt),
    lockedUntil: iso(d.lockedUntil),
    history: Array.isArray(d.history) ? d.history : [],
    hasProof: !!d.hasProof,
    hasPayout: !!d.hasPayout,
    cancelReason: d.cancelReason ?? undefined,
    payAccounts,
  };
}

export function toAdmin(id: string, d: DocumentData): AdminOrder {
  return {
    ...toPublic(id, d),
    margin: d.margin,
    usdIn: d.usdIn,
    atBinanceOut: d.atBinanceOut,
    toUsd: d.toUsd,
    paidOut: d.paidOut ?? undefined,
    profitUsd: d.profitUsd ?? undefined,
    saleId: d.saleId ?? undefined,
  };
}

export const ordersCol = (db: Firestore) => db.collection(ORDERS);
export const fileDoc = (db: Firestore, id: string, kind: "proof" | "payout") => db.collection(FILES).doc(`${id}_${kind}`);

/** Validates an uploaded image (data URL, already compressed in the browser). */
export function checkImage(data: unknown): string {
  const s = String(data ?? "");
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s)) throw new Error("الصورة غير صالحة");
  if (s.length > 950_000) throw new Error("الصورة كبيرة — جرّب صورة أصغر");
  return s;
}
