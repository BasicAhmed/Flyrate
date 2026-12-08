import type { CurrencyCode } from "./corridors";

/** Shared order types (browser + server). Orders are only read/written
 *  through /api routes with the Admin SDK, so Firestore rules don't matter. */

export type OrderStatus = "awaiting_payment" | "proof_uploaded" | "processing" | "delivered" | "cancelled";

export const STATUS_LABEL: Record<OrderStatus, string> = {
  awaiting_payment: "بانتظار الدفع",
  proof_uploaded: "تم رفع الإيصال",
  processing: "جاري التحويل",
  delivered: "تم التسليم",
  cancelled: "ملغي",
};

export interface OrderRecipient {
  method: string; // PayoutMethod id
  methodLabel: string;
  fields: { key: string; label: string; value: string }[];
}

export interface PublicOrder {
  id: string;
  status: OrderStatus;
  from: CurrencyCode;
  to: CurrencyCode;
  amountIn: number; // customer sends
  amountOut: number; // recipient gets (incl. discount)
  rateLine: string;
  discountOut: number; // bonus included in amountOut
  sender: { name: string; phone: string };
  recipient: OrderRecipient;
  note?: string;
  createdAt: string;
  lockedUntil: string;
  history: { status: OrderStatus; at: string }[];
  hasProof: boolean;
  hasPayout: boolean;
  cancelReason?: string;
  payAccounts: { label: string; details: string }[];
  hasQr?: boolean;
  vip?: boolean; // ≥ $2,500 → half margin
  requestId?: string; // paid by family through a request link
  requestedBy?: string; // who asked (the student)
}

/** Extra fields only the admin sees. */
export interface AdminOrder extends PublicOrder {
  margin: number;
  usdIn: number;
  atBinanceOut: number; // what the raw Binance price would pay out
  toUsd: number; // USD per 1 unit of `to` (mid)
  paidOut?: number;
  profitUsd?: number;
  saleId?: string;
  ref?: string; // ambassador / referral code
  liveProfitUsd?: number;
  receiptCheck?: {
    verdict: "ok" | "check" | "reject";
    summary: string;
    issues: string[];
    amount: number;
    currency: string;
    date: string;
    bank: string;
    reference: string;
    payeeName: string;
    senderName: string;
    duplicateOf?: string;
    checkedAt: string;
  }; // profit if paid out at today's Binance price (open orders)
}

export const PRICE_LOCK_MIN = 30;

const ALPH = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
export const newOrderId = () => "FR" + Array.from({ length: 7 }, () => ALPH[Math.floor(Math.random() * ALPH.length)]).join("");
export const isOrderId = (s: string) => /^FR[2-9A-HJ-NP-Z]{7}$/.test(s);

export const newRequestId = () => "RQ" + Array.from({ length: 7 }, () => ALPH[Math.floor(Math.random() * ALPH.length)]).join("");
export const isRequestId = (s: string) => /^RQ[2-9A-HJ-NP-Z]{7}$/.test(s);

/** What a parent sees when they open a "pay for me" link. */
export interface PublicRequest {
  id: string;
  to: import("./corridors").CurrencyCode;
  amountOut: number;
  suggestedFrom: import("./corridors").CurrencyCode;
  requester: { name: string };
  message?: string;
  recipient: { methodLabel: string; name: string; hint: string };
  createdAt: string;
  orderId?: string;
  orderStatus?: OrderStatus;
}
