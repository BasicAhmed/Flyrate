import type { Firestore, DocumentData } from "firebase-admin/firestore";
import { buildRates, convertBetween, convertMid, parseRateDoc, type RateRow, type StoredPair } from "./rates";
import { isForwardDirection, isMultiplyCorridor, validToCurrencies, CURRENCIES, type CurrencyCode } from "./corridors";
import { formatRate } from "./format";
import { isVip, vipRate, VIP_MARGIN_FACTOR } from "./promotions";
import { PAYOUT_METHODS, mask } from "./payout";
import {
  PRICE_LOCK_MIN,
  newOrderId,
  newRequestId,
  isRequestId,
  type PublicRequest,
  type AdminOrder,
  type OrderRecipient,
  type OrderStatus,
  type PublicOrder,
} from "./ordersCore";

/** Server-only order logic (Admin SDK). Prices are always recomputed here
 *  from the stored rates — the browser never decides the price. */

const ORDERS = "orders";
const REQUESTS = "requests";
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
  vip: boolean;
  usdIn: number;
  atBinanceOut: number;
  toUsd: number;
}

/** Same math as the public calculator. Transfers worth ≥ $2,500 get the
 *  VIP rate (half the margin) — decided on the normal-rate send value. */
export function quote(from: CurrencyCode, to: CurrencyCode, amount: number, mode: "send" | "receive", rates: RateRow[]): Quote | null {
  const row = rates.find((r) => r.from === from && r.to === to);
  if (!row || !(amount > 0)) return null;
  const mult = isMultiplyCorridor(from, to);
  const sendAt = (rate: number) => (mode === "send" ? amount : mult ? amount / rate : amount * rate);
  const usdAtNormal = convertMid(sendAt(row.rate), from, "USDT", rates);
  const vip = isVip(from === "USD" || from === "USDT" ? sendAt(row.rate) : usdAtNormal);
  const rate = vip ? vipRate(row, from, to) : row.rate;
  const amountIn = sendAt(rate);
  const received = mode === "receive" ? amount : mult ? amount * rate : amount / rate;
  const forward = isForwardDirection(from, to);
  const base = forward ? row.buyPrice ?? row.marketPrice : row.sellPrice ?? row.marketPrice;
  const atBinanceOut = mult ? amountIn * base : amountIn / base;
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return {
    amountIn: r2(amountIn),
    amountOut: r2(received),
    discountOut: 0,
    rate,
    rateLine: mult ? `1 ${from} = ${formatRate(rate)} ${to}` : `1 ${to} = ${formatRate(rate)} ${from}`,
    margin: vip ? r2(row.marginPercent * VIP_MARGIN_FACTOR) : row.marginPercent,
    vip,
    usdIn: from === "USD" || from === "USDT" ? amountIn : convertMid(amountIn, from, "USDT", rates) ?? 0,
    atBinanceOut,
    toUsd: to === "USD" || to === "USDT" ? 1 : convertMid(1, to, "USDT", rates) ?? 0,
  };
}

const clip = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);

/** Recipient from the browser → stored shape. A QR / invoice picture can
 *  stand in for the account details (only the name is then required). */
function parseRecipient(to: CurrencyCode, raw: { method?: string; fields?: Record<string, string>; qr?: string } | undefined) {
  const method = PAYOUT_METHODS[to]?.find((m) => m.id === raw?.method);
  if (!method) throw new Error("اختار طريقة الاستلام");
  const qr = raw?.qr ? checkImage(raw.qr) : null;
  const fields = method.fields.map((f) => ({ key: f.key, label: f.label, value: clip(raw?.fields?.[f.key], 120) }));
  const missing = fields.filter((f) => !f.value && !(qr && f.key !== "name"));
  if (missing.length) throw new Error("كمّل بيانات المستلم");
  const recipient: OrderRecipient = { method: method.id, methodLabel: method.label, fields: fields.filter((f) => f.value) };
  return { recipient, qr };
}

function checkSender(raw: { name?: string; phone?: string } | undefined) {
  const name = clip(raw?.name, 80), phone = clip(raw?.phone, 30);
  if (name.length < 2 || phone.replace(/\D/g, "").length < 7) throw new Error("اكتب الاسم ورقم واتساب صحيح");
  return { name, phone };
}

const n2 = (x: number) => x.toLocaleString("en-US", { maximumFractionDigits: 2 });

export async function createOrder(
  db: Firestore,
  body: {
    from: string;
    to?: string;
    amount?: number;
    mode?: "send" | "receive";
    sender: { name: string; phone: string };
    recipient?: { method: string; fields: Record<string, string>; qr?: string };
    note?: string;
    requestId?: string;
    ref?: string;
  }
): Promise<{ id: string; summary: string }> {
  const from = body.from as CurrencyCode;
  const sender = checkSender(body.sender);
  let to = body.to as CurrencyCode;
  let amount = Number(body.amount);
  let mode: "send" | "receive" = body.mode === "receive" ? "receive" : "send";
  let recipient: OrderRecipient;
  let qr: string | null = null;
  let requestId: string | null = null;
  let requestedBy: string | null = null;

  if (body.requestId) {
    // Family paying a student's request: amount, currency and recipient come from the request
    if (!isRequestId(body.requestId)) throw new Error("الرابط غير صالح");
    const rq = await db.collection(REQUESTS).doc(body.requestId).get();
    if (!rq.exists) throw new Error("الطلب ده ما موجود");
    const r = rq.data()!;
    to = r.to;
    amount = r.amountOut;
    mode = "receive";
    recipient = r.recipient;
    requestId = rq.id;
    requestedBy = r.requester?.name ?? null;
    if (r.hasQr) qr = ((await fileDoc(db, rq.id, "qr").get()).data()?.data as string) ?? null;
  } else {
    const parsed = parseRecipient(to, body.recipient);
    recipient = parsed.recipient;
    qr = parsed.qr;
  }

  if (!CURRENCIES[from] || !validToCurrencies(from).some((c) => c.code === to)) throw new Error("المسار غير متاح");
  if (!(amount > 0) || amount > 1e10) throw new Error("المبلغ غير صحيح");

  const { rates, disabled } = await loadServerRates(db);
  if (disabled.includes(`${from}>${to}`)) throw new Error("التحويل في الاتجاه ده متوقف مؤقتاً");
  const q = quote(from, to, amount, mode, rates);
  if (!q) throw new Error("ما في سعر للمسار ده حالياً");

  const now = new Date();
  const lockedUntil = new Date(now.getTime() + PRICE_LOCK_MIN * 60_000);
  const ref = clip(body.ref, 24).toUpperCase().replace(/[^A-Z0-9]/g, "") || null;
  // Unique id; retry on the (very unlikely) collision
  for (let i = 0; i < 5; i++) {
    const id = newOrderId();
    const docRef = db.collection(ORDERS).doc(id);
    try {
      await docRef.create({
        status: "awaiting_payment" as OrderStatus,
        from,
        to,
        ...q,
        sender,
        recipient,
        note: clip(body.note, 300) || null,
        createdAt: now,
        updatedAt: now,
        lockedUntil,
        history: [{ status: "awaiting_payment", at: now.toISOString() }],
        hasProof: false,
        hasPayout: false,
        hasQr: !!qr,
        requestId,
        requestedBy,
        ref,
      });
      if (qr) await fileDoc(db, id, "qr").set({ data: qr, at: now });
      if (requestId) await db.collection(REQUESTS).doc(requestId).update({ orderId: id, paidBy: sender.name, updatedAt: now });
      const who = requestedBy ? ` (من الأهل لـ ${requestedBy})` : "";
      return { id, summary: `${sender.name}${who} — ${n2(q.amountIn)} ${from} → ${n2(q.amountOut)} ${to}` };
    } catch (e) {
      if (i === 4) throw e;
    }
  }
  throw new Error("تعذر إنشاء الطلب");
}

/** A student asks family to pay: stores who receives and how much. */
export async function createRequest(
  db: Firestore,
  body: {
    to: string;
    amount: number;
    suggestedFrom?: string;
    requester: { name: string; phone: string };
    recipient: { method: string; fields: Record<string, string>; qr?: string };
    message?: string;
  }
): Promise<string> {
  const to = body.to as CurrencyCode;
  if (!CURRENCIES[to]) throw new Error("العملة غير صحيحة");
  const amount = Math.round(Number(body.amount) * 100) / 100;
  if (!(amount > 0) || amount > 1e10) throw new Error("المبلغ غير صحيح");
  const requester = checkSender(body.requester);
  const { recipient, qr } = parseRecipient(to, body.recipient);
  const sf = body.suggestedFrom as CurrencyCode;
  const suggestedFrom = CURRENCIES[sf] && validToCurrencies(sf).some((c) => c.code === to) ? sf : null;
  const now = new Date();
  for (let i = 0; i < 5; i++) {
    const id = newRequestId();
    try {
      await db.collection(REQUESTS).doc(id).create({
        to,
        amountOut: amount,
        suggestedFrom,
        requester,
        recipient,
        message: clip(body.message, 200) || null,
        hasQr: !!qr,
        orderId: null,
        createdAt: now,
      });
      if (qr) await fileDoc(db, id, "qr").set({ data: qr, at: now });
      return id;
    } catch (e) {
      if (i === 4) throw e;
    }
  }
  throw new Error("تعذر إنشاء الرابط");
}

export async function getPublicRequest(db: Firestore, id: string): Promise<PublicRequest | null> {
  const snap = await db.collection(REQUESTS).doc(id).get();
  if (!snap.exists) return null;
  const d = snap.data()!;
  const f: { key: string; value: string }[] = d.recipient?.fields ?? [];
  const name = f.find((x) => x.key === "name")?.value ?? d.requester?.name ?? "";
  const acct = f.find((x) => x.key !== "name" && x.key !== "bank" && x.key !== "network" && x.key !== "university");
  let orderStatus: OrderStatus | undefined;
  if (d.orderId) orderStatus = (await db.collection(ORDERS).doc(d.orderId).get()).data()?.status;
  return {
    id: snap.id,
    to: d.to,
    amountOut: d.amountOut,
    suggestedFrom: d.suggestedFrom ?? (validToCurrencies("SDG").some((c) => c.code === d.to) ? "SDG" : d.to),
    requester: { name: String(d.requester?.name ?? "").split(" ")[0] },
    message: d.message ?? undefined,
    recipient: { methodLabel: d.recipient?.methodLabel ?? "", name, hint: acct ? mask(acct.value) : d.hasQr ? "QR" : "" },
    createdAt: iso(d.createdAt),
    orderId: d.orderId ?? undefined,
    orderStatus,
  };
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
    hasQr: !!d.hasQr,
    vip: !!d.vip,
    requestId: d.requestId ?? undefined,
    requestedBy: d.requestedBy ?? undefined,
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
    ref: d.ref ?? undefined,
    receiptCheck: d.receiptCheck ?? undefined,
  };
}

export const ordersCol = (db: Firestore) => db.collection(ORDERS);
export const fileDoc = (db: Firestore, id: string, kind: "proof" | "payout" | "qr") => db.collection(FILES).doc(`${id}_${kind}`);

/** Validates an uploaded image (data URL, already compressed in the browser). */
export function checkImage(data: unknown): string {
  const s = String(data ?? "");
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s)) throw new Error("الصورة غير صالحة");
  if (s.length > 950_000) throw new Error("الصورة كبيرة — جرّب صورة أصغر");
  return s;
}
