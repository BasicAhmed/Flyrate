import type { CurrencyCode } from "./corridors";

/** Everything a customer has on this device: their details, saved
 *  receiving accounts (with optional QR picture), their orders and the
 *  "family, please pay" links they made. No login needed. */

export interface SavedAccount {
  id: string;
  to: CurrencyCode;
  method: string;
  fields: Record<string, string>;
  qr?: string; // compressed data URL
  mine?: boolean; // the customer's own account
  usedAt: number;
}
export interface Me {
  name: string;
  phone: string;
}

const K = {
  me: "flyrate:sender",
  accounts: "flyrate:accounts",
  oldRecipients: "flyrate:recipients",
  orders: "flyrate:orders",
  requests: "flyrate:requests",
  ref: "flyrate:ref",
  repeat: "flyrate:repeat",
};
export const CUSTOMER_EVENT = "flyrate:customer";

const read = <T,>(k: string, fallback: T): T => {
  try {
    const v = JSON.parse(localStorage.getItem(k) ?? "null");
    return v ?? fallback;
  } catch {
    return fallback;
  }
};
const write = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    // storage full (big QR pictures) — drop the oldest QR and retry once
    if (k === K.accounts && Array.isArray(v)) {
      const trimmed = (v as SavedAccount[]).map((a, i) => (i > 3 ? { ...a, qr: undefined } : a));
      try {
        localStorage.setItem(k, JSON.stringify(trimmed));
      } catch {}
    }
  }
  window.dispatchEvent(new Event(CUSTOMER_EVENT));
};

export const getMe = (): Me | null => {
  const m = read<Me | null>(K.me, null);
  return m?.name ? m : null;
};
export const saveMe = (m: Me) => write(K.me, m);

export function getAccounts(): SavedAccount[] {
  let list = read<SavedAccount[]>(K.accounts, []);
  // one-time move from the first checkout's format
  const old = read<{ to: CurrencyCode; method: string; fields: Record<string, string> }[]>(K.oldRecipients, []);
  if (old.length) {
    list = [...list, ...old.map((o, i) => ({ ...o, id: "old" + i + Date.now(), usedAt: Date.now() - i }))];
    try {
      localStorage.removeItem(K.oldRecipients);
    } catch {}
    write(K.accounts, list);
  }
  return list.sort((a, b) => Number(!!b.mine) - Number(!!a.mine) || b.usedAt - a.usedAt);
}
const sameAccount = (a: Omit<SavedAccount, "id" | "usedAt">, b: Omit<SavedAccount, "id" | "usedAt">) =>
  a.to === b.to && a.method === b.method && JSON.stringify(a.fields) === JSON.stringify(b.fields);
export function upsertAccount(a: Omit<SavedAccount, "id" | "usedAt"> & { id?: string }): SavedAccount {
  const list = getAccounts();
  const existing = list.find((x) => (a.id && x.id === a.id) || sameAccount(x, a));
  const next: SavedAccount = { ...existing, ...a, id: existing?.id ?? a.id ?? Math.random().toString(36).slice(2), usedAt: Date.now() };
  write(K.accounts, [next, ...list.filter((x) => x.id !== next.id)].slice(0, 20));
  return next;
}
export const removeAccount = (id: string) => write(K.accounts, getAccounts().filter((a) => a.id !== id));

const addId = (k: string, id: string) => write(k, [id, ...read<string[]>(k, []).filter((x) => x !== id)].slice(0, 40));
export const getOrderIds = () => read<string[]>(K.orders, []);
export const addOrderId = (id: string) => addId(K.orders, id);
export const getRequestIds = () => read<string[]>(K.requests, []);
export const addRequestId = (id: string) => addId(K.requests, id);

/** Ambassador codes: flyrate.exchange/?ref=AHMED is remembered for 60 days. */
export function captureRef() {
  try {
    const r = new URLSearchParams(location.search).get("ref");
    if (r) localStorage.setItem(K.ref, JSON.stringify({ code: r.slice(0, 24), at: Date.now() }));
  } catch {}
}
export function getRef(): string | undefined {
  const r = read<{ code: string; at: number } | null>(K.ref, null);
  return r && Date.now() - r.at < 60 * 864e5 ? r.code : undefined;
}

/** "Repeat this order": the calculator picks it up and opens checkout. */
export interface RepeatOrder {
  from: CurrencyCode;
  to: CurrencyCode;
  amount: number;
  recipient?: { method: string; fields: Record<string, string> };
}
export const setRepeat = (r: RepeatOrder) => write(K.repeat, r);
export function takeRepeat(): RepeatOrder | null {
  const r = read<RepeatOrder | null>(K.repeat, null);
  try {
    localStorage.removeItem(K.repeat);
  } catch {}
  return r;
}

export function accountTitle(a: { fields: Record<string, string>; mine?: boolean }) {
  return a.mine ? "حسابي" : a.fields.name || "مستلم";
}
