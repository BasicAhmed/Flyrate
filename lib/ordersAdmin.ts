import { auth } from "./firebase";
import type { AdminOrder } from "./ordersCore";
import type { SaleEntry } from "./sales";

/** Browser helpers for the admin orders screen (all via /api, Admin SDK). */
async function call<T>(url: string, body?: unknown): Promise<T> {
  const token = await auth?.currentUser?.getIdToken();
  if (!token) throw new Error("سجّل الدخول مرة تانية");
  const res = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new Error(data?.error || `HTTP ${res.status}`);
  return data as T;
}

export const fetchAdminOrders = (since?: string) =>
  call<{ orders: AdminOrder[]; at: string }>(`/api/admin/orders${since ? `?since=${encodeURIComponent(since)}` : ""}`);

export const orderAction = (
  id: string,
  body: { action: "confirm" | "complete" | "cancel" | "reopen"; paid?: number; payoutImage?: string; reason?: string; date?: string }
) => call<{ order: AdminOrder; sale: SaleEntry | null }>(`/api/admin/orders/${id}`, body);

export type PayAccounts = Record<string, { label: string; details: string }[]>;
export const fetchPayAccounts = () => call<{ byCurrency: PayAccounts }>("/api/admin/pay-accounts").then((d) => d.byCurrency);
export const savePayAccounts = (byCurrency: PayAccounts) =>
  call<{ byCurrency: PayAccounts }>("/api/admin/pay-accounts", { byCurrency }).then((d) => d.byCurrency);

export async function fetchOrderImage(id: string, kind: "proof" | "payout" | "qr"): Promise<string | null> {
  const r = await fetch(`/api/orders/${id}/file?kind=${kind}`, { cache: "no-store" });
  if (!r.ok) return null;
  const j = await r.json().catch(() => null);
  return j?.data ?? null;
}

/** Short "ding" for new orders (no audio file needed). */
export function ding() {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    [880, 1320].forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "sine";
      o.frequency.value = f;
      const t = ctx.currentTime + i * 0.14;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + 0.4);
    });
    setTimeout(() => ctx.close(), 900);
  } catch {}
}
