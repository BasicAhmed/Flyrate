"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Ban,
  Bot,
  ShieldAlert,
  Sparkles,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  FileImage,
  Inbox,
  Landmark,
  Loader2,
  Phone,
  RotateCcw,
  Send,
  Upload,
  X,
} from "lucide-react";
import { CURRENCIES, FROM_CURRENCIES, isForwardDirection, isMultiplyCorridor } from "@/lib/corridors";
import { convertMid } from "@/lib/rateMath";
import type { RateRow } from "@/lib/rates";
import { STATUS_LABEL, type AdminOrder, type OrderStatus } from "@/lib/ordersCore";
import { aiAction, fetchOrderImage, fetchPayAccounts, orderAction, recheckReceipt, savePayAccounts, type PayAccounts } from "@/lib/ordersAdmin";
import { compressImage } from "@/lib/imageCompress";
import { formatRelativeTime } from "@/lib/relativeTime";
import type { SaleEntry } from "@/lib/sales";
import PushCard from "./PushCard";

const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const usd = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

const TONE: Record<OrderStatus, string> = {
  awaiting_payment: "bg-amber-500/12 text-amber-600 dark:text-amber-400",
  proof_uploaded: "bg-primary/12 text-primary",
  processing: "bg-sky-500/12 text-sky-600 dark:text-sky-400",
  delivered: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400",
  cancelled: "bg-zinc-500/12 text-muted",
};

type Filter = "active" | OrderStatus | "all";
const FILTERS: { id: Filter; label: string }[] = [
  { id: "active", label: "النشطة" },
  { id: "proof_uploaded", label: "إيصال وصل" },
  { id: "awaiting_payment", label: "بانتظار الدفع" },
  { id: "processing", label: "جاري التحويل" },
  { id: "delivered", label: "مكتملة" },
  { id: "cancelled", label: "ملغية" },
  { id: "all", label: "الكل" },
];
const isActive = (s: OrderStatus) => s !== "delivered" && s !== "cancelled";
/** Profit if paid exactly what the customer was quoted. */
const expectedProfit = (o: AdminOrder) => (o.atBinanceOut - (o.paidOut ?? o.amountOut)) * (o.toUsd || 0);

/** Simple fraud / risk flags an admin should see before paying out. */
function riskFlags(o: AdminOrder, all: AdminOrder[]): string[] {
  const f: string[] = [];
  const rc = o.receiptCheck;
  if (rc?.verdict === "reject") f.push("⛔ الإيصال مرفوض");
  else if (rc?.verdict === "check") f.push("⚠️ الإيصال يحتاج مراجعة");
  if (rc?.duplicateOf) f.push(`نفس إيصال ${rc.duplicateOf}`);
  const phone = o.sender.phone.replace(/\D/g, "").slice(-9);
  const mine = all.filter((x) => x.id !== o.id && x.sender.phone.replace(/\D/g, "").slice(-9) === phone);
  if (!mine.some((x) => x.status === "delivered") && o.usdIn >= 1000) f.push("عميل جديد بمبلغ كبير");
  if (mine.filter((x) => x.status === "cancelled").length >= 2) f.push("ألغى طلبات قبل كده");
  return f;
}

/** Profit if you pay it out now at today's Binance price (prices move after the 30-min lock). */
function liveProfit(o: AdminOrder, rates: RateRow[]): number | undefined {
  if (o.status === "delivered" || o.status === "cancelled") return undefined;
  const row = rates.find((r) => r.from === o.from && r.to === o.to);
  if (!row) return undefined;
  const base = isForwardDirection(o.from, o.to) ? row.buyPrice ?? row.marketPrice : row.sellPrice ?? row.marketPrice;
  const atNow = isMultiplyCorridor(o.from, o.to) ? o.amountIn * base : o.amountIn / base;
  const toUsd = o.to === "USD" || o.to === "USDT" ? 1 : convertMid(1, o.to, "USDT", rates);
  return toUsd ? Math.round((atNow - o.amountOut) * toUsd * 100) / 100 : undefined;
}

export default function OrdersPanel({
  orders: rawOrders,
  rates = [],
  loaded,
  today,
  onOrder,
  onSale,
  onError,
}: {
  orders: AdminOrder[];
  rates?: RateRow[];
  loaded: boolean;
  today: string;
  onOrder: (o: AdminOrder) => void;
  onSale: (s: SaleEntry) => void;
  onError: (m: string) => void;
}) {
  const orders = useMemo(() => rawOrders.map((o) => ({ ...o, liveProfitUsd: liveProfit(o, rates) })), [rawOrders, rates]);
  const [filter, setFilter] = useState<Filter>("active");
  const [openId, setOpenId] = useState<string | null>(null);

  const counts = useMemo(() => {
    const c: Record<string, number> = { active: 0, all: orders.length };
    for (const o of orders) {
      c[o.status] = (c[o.status] ?? 0) + 1;
      if (isActive(o.status)) c.active++;
    }
    return c;
  }, [orders]);
  const list = useMemo(
    () =>
      orders
        .filter((o) => (filter === "all" ? true : filter === "active" ? isActive(o.status) : o.status === filter))
        .sort((a, b) => {
          // receipts waiting for you go first
          const p = (o: AdminOrder) => (o.status === "proof_uploaded" ? 0 : o.status === "processing" ? 1 : 2);
          return filter === "active" && p(a) !== p(b) ? p(a) - p(b) : a.createdAt < b.createdAt ? 1 : -1;
        }),
    [orders, filter]
  );
  const todayDone = orders.filter((o) => o.status === "delivered" && o.history.some((h) => h.status === "delivered" && h.at.slice(0, 10) === today));
  const todayProfit = todayDone.reduce((s, o) => s + (o.profitUsd ?? 0), 0);
  const open = orders.find((o) => o.id === openId) ?? null;

  return (
    <div className="space-y-3">
      {/* Live strip */}
      <div className="grid grid-cols-3 gap-2">
        {[
          { k: "إيصالات للمراجعة", v: counts.proof_uploaded ?? 0, hot: (counts.proof_uploaded ?? 0) > 0 },
          { k: "جاري التحويل", v: counts.processing ?? 0 },
          { k: "اكتملت اليوم", v: todayDone.length, sub: todayProfit ? usd(todayProfit) : undefined },
        ].map((s) => (
          <div key={s.k} className={`card relative overflow-hidden p-3 ${s.hot ? "ring-2 ring-primary/60" : ""}`}>
            {s.hot && <span className="absolute left-2 top-2 h-2 w-2 animate-ping rounded-full bg-primary" />}
            <p className="text-[10.5px] font-semibold text-subtle">{s.k}</p>
            <p className="mt-0.5 font-mono text-[22px] font-bold text-ink">{s.v}</p>
            {s.sub && <p className="font-mono text-[11px] font-semibold text-emerald-500">{s.sub}</p>}
          </div>
        ))}
      </div>

      <PushCard onError={onError} />

      {/* Filters */}
      <div className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4">
        {FILTERS.map((f) => {
          const on = filter === f.id;
          const n = counts[f.id] ?? 0;
          return (
            <button
              key={f.id}
              onClick={() => setFilter(f.id)}
              className={`relative flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold transition-colors ${
                on ? "text-white" : "bg-surface2 text-muted"
              }`}
            >
              {on && <motion.span layoutId="ofilter" className="absolute inset-0 rounded-full bg-primary" transition={{ duration: 0.25 }} />}
              <span className="relative">{f.label}</span>
              {n > 0 && <span className={`relative rounded-full px-1.5 font-mono text-[10px] ${on ? "bg-white/25" : "bg-border/70"}`}>{n}</span>}
            </button>
          );
        })}
      </div>

      {/* List */}
      {!loaded ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="card h-[92px] animate-pulse" />
          ))}
        </div>
      ) : list.length === 0 ? (
        <div className="card flex flex-col items-center gap-2 py-10 text-center">
          <Inbox size={30} className="text-subtle" />
          <p className="text-sm font-bold text-ink">ما في طلبات هنا</p>
          <p className="text-xs text-muted">الطلبات الجديدة من الموقع بتظهر هنا مباشرة</p>
        </div>
      ) : (
        <motion.ul layout className="space-y-2">
          <AnimatePresence initial={false}>
            {list.map((o) => {
              const p = o.liveProfitUsd ?? expectedProfit(o);
              return (
                <motion.li
                  key={o.id}
                  layout
                  initial={{ opacity: 0, y: 10, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  transition={{ duration: 0.22 }}
                >
                  <button onClick={() => setOpenId(o.id)} className="card w-full p-3.5 text-right transition active:scale-[.99]">
                    <div className="flex items-center justify-between gap-2">
                      <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${TONE[o.status]}`}>{STATUS_LABEL[o.status]}</span>
                      <span className="text-[11px] text-subtle">{formatRelativeTime(o.createdAt)}</span>
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span className="truncate text-[14px] font-bold text-ink">{o.sender.name}</span>
                      <span className="flex items-center gap-1.5 font-mono text-[11px] text-subtle" dir="ltr">
                        {o.vip && <span className="rounded bg-amber-500/15 px-1 text-[9.5px] font-bold text-amber-600">VIP</span>}
                        {riskFlags(o, orders).length > 0 && (
                          <span className="rounded bg-red-500/15 px-1 text-[9.5px] font-bold text-red-600">⚠ {riskFlags(o, orders).length}</span>
                        )}
                        {o.receiptCheck?.verdict === "ok" && <span className="rounded bg-emerald-500/15 px-1 text-[9.5px] font-bold text-emerald-600">AI ✓</span>}
                        {o.hasQr && <span className="rounded bg-primary/10 px-1 text-[9.5px] font-bold text-primary">QR</span>}
                        {o.requestedBy && <span>💛</span>}#{o.id}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <span className="font-mono text-[13px] font-semibold text-muted" dir="ltr">
                        {CURRENCIES[o.from].flag} {fmt(o.amountIn)} {o.from} → {fmt(o.paidOut ?? o.amountOut)} {o.to} {CURRENCIES[o.to].flag}
                      </span>
                      <span className={`font-mono text-[12px] font-bold ${p >= 0 ? "text-emerald-500" : "text-red-500"}`} dir="ltr">
                        {o.status === "delivered" ? usd(o.profitUsd ?? p) : `~${usd(p)}`}
                      </span>
                    </div>
                  </button>
                </motion.li>
              );
            })}
          </AnimatePresence>
        </motion.ul>
      )}

      <PayAccountsEditor onError={onError} />

      <OrderSheet
        all={orders}
        order={open}
        today={today}
        onClose={() => setOpenId(null)}
        onOrder={onOrder}
        onSale={onSale}
        onError={onError}
      />
    </div>
  );
}

function CopyChip({ text }: { text: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button
      onClick={() => navigator.clipboard?.writeText(text).then(() => (setOk(true), setTimeout(() => setOk(false), 1200)))}
      className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-surface2 text-muted active:scale-90"
      aria-label="نسخ"
    >
      {ok ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
    </button>
  );
}

function OrderSheet({
  all,
  order: o,
  today,
  onClose,
  onOrder,
  onSale,
  onError,
}: {
  all: AdminOrder[];
  order: AdminOrder | null;
  today: string;
  onClose: () => void;
  onOrder: (o: AdminOrder) => void;
  onSale: (s: SaleEntry) => void;
  onError: (m: string) => void;
}) {
  const [proof, setProof] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [proofLoading, setProofLoading] = useState(false);
  const [zoom, setZoom] = useState<string | null>(null);
  const [paid, setPaid] = useState("");
  const [payout, setPayout] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [aiBusy, setAiBusy] = useState<"check" | "reply" | null>(null);
  const [reply, setReply] = useState<string | null>(null);
  const [replyHint, setReplyHint] = useState("");
  const [reason, setReason] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const id = o?.id;

  useEffect(() => {
    setProof(null);
    setQr(null);
    setPayout(null);
    setCancelOpen(false);
    setReason("");
    setReply(null);
    setReplyHint("");
    if (!o) return;
    setPaid(String(o.paidOut ?? o.amountOut));
    if (o.hasQr) fetchOrderImage(o.id, "qr").then(setQr);
    if (o.hasProof) {
      setProofLoading(true);
      fetchOrderImage(o.id, "proof")
        .then(setProof)
        .finally(() => setProofLoading(false));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, o?.hasProof]);

  if (!o) return <AnimatePresence />;

  const paidNum = Number(paid.replace(/,/g, ""));
  const profitPreview = paidNum > 0 ? (o.atBinanceOut - paidNum) * (o.toUsd || 0) : null;
  const recipientText = [o.recipient.methodLabel, ...o.recipient.fields.map((f) => `${f.label}: ${f.value}`)].join("\n");
  const wa = "https://wa.me/" + o.sender.phone.replace(/\D/g, "").replace(/^0/, "");

  async function act(action: "confirm" | "complete" | "cancel" | "reopen") {
    if (!o) return;
    setBusy(action);
    try {
      const r = await orderAction(o.id, {
        action,
        ...(action === "complete" ? { paid: paidNum, payoutImage: payout ?? undefined, date: today } : {}),
        ...(action === "cancel" ? { reason } : {}),
      });
      onOrder(r.order);
      if (r.sale) onSale(r.sale);
      setCancelOpen(false);
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    }
    setBusy(null);
  }

  return (
    <>
      <AnimatePresence>
        <motion.div
          key="bg"
          className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-[2px]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
        />
        <motion.div
          key="sheet"
          className="fixed inset-x-0 bottom-0 z-[61] mx-auto max-h-[92vh] max-w-lg overflow-y-auto rounded-t-[28px] bg-bg pb-[max(env(safe-area-inset-bottom),16px)] shadow-2xl"
          initial={{ y: "100%" }}
          animate={{ y: 0 }}
          exit={{ y: "100%" }}
          transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
        >
          <div className="sticky top-0 z-10 bg-bg/95 px-4 pb-2 pt-3 backdrop-blur">
            <div className="mx-auto h-1.5 w-10 rounded-full bg-border" />
            <div className="mt-3 flex items-center justify-between">
              <div>
                <p className="font-mono text-[12px] text-subtle" dir="ltr">#{o.id}</p>
                <span className={`mt-1 inline-block rounded-full px-2.5 py-1 text-[11px] font-bold ${TONE[o.status]}`}>{STATUS_LABEL[o.status]}</span>
              </div>
              <button onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full bg-surface2 text-muted">
                <X size={18} />
              </button>
            </div>
          </div>

          <div className="space-y-3 px-4">
            {/* Money */}
            <div className="rounded-3xl bg-gradient-to-br from-[#FE5200] to-[#ff7a2f] p-4 text-white">
              <div className="flex items-end justify-between gap-2">
                <div>
                  <p className="text-[11px] text-white/75">استلم منه</p>
                  <p className="font-mono text-[17px] font-bold" dir="ltr">{fmt(o.amountIn)} {o.from}</p>
                </div>
                <div className="text-left">
                  <p className="text-[11px] text-white/75">يدفع للمستلم</p>
                  <p className="font-mono text-[22px] font-extrabold" dir="ltr">{fmt(o.amountOut)} {o.to}</p>
                </div>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2 text-center text-[11px]">
                <div className="rounded-xl bg-black/15 py-1.5">
                  <p className="text-white/70">السعر</p>
                  <p className="font-mono font-bold" dir="ltr">{o.rateLine.split("=")[1]?.trim()}</p>
                </div>
                <div className="rounded-xl bg-black/15 py-1.5">
                  <p className="text-white/70">بسعر بايننس</p>
                  <p className="font-mono font-bold" dir="ltr">{fmt(Math.round(o.atBinanceOut))}</p>
                </div>
                <div className="rounded-xl bg-black/15 py-1.5">
                  <p className="text-white/70">ربحك</p>
                  <p className="font-mono font-bold" dir="ltr">{usd(o.profitUsd ?? expectedProfit(o))}</p>
                </div>
              </div>
              {o.discountOut > 0 && <p className="mt-2 text-[11px] text-white/85">🎁 شامل خصم {fmt(o.discountOut)} {o.to}</p>}
              {o.liveProfitUsd !== undefined && (
                <p className="mt-2 rounded-xl bg-black/20 px-3 py-1.5 text-[11.5px]">
                  {o.liveProfitUsd >= expectedProfit(o) ? "📈" : "📉"} لو حوّلت هسي بسعر بايننس الحالي: ربح{" "}
                  <b className="font-mono" dir="ltr">{usd(o.liveProfitUsd)}</b>
                  {o.liveProfitUsd < expectedProfit(o) - 0.5 && " — السعر اتحرك ضدك، حوّل بسرعة"}
                </p>
              )}
            </div>

            {o.vip && (
              <p className="rounded-xl bg-amber-500/12 px-3 py-2 text-[12px] font-bold text-amber-700 dark:text-amber-400">
                👑 طلب VIP (≥ $2,500) — العميل حصل على نصف الهامش، والربح محسوب على هذا الأساس
              </p>
            )}
            {(o.requestedBy || o.ref) && (
              <div className="flex flex-wrap gap-2">
                {o.requestedBy && (
                  <span className="rounded-full bg-emerald-500/12 px-3 py-1.5 text-[12px] font-bold text-emerald-600 dark:text-emerald-400">
                    💛 دفعة من الأهل — طلبها {o.requestedBy}
                  </span>
                )}
                {o.ref && <span className="rounded-full bg-sky-500/12 px-3 py-1.5 font-mono text-[12px] font-bold text-sky-600">ref: {o.ref}</span>}
              </div>
            )}

            {/* Recipient */}
            <div className="card divide-y divide-border p-0">
              <div className="flex items-center justify-between px-4 py-2.5">
                <p className="text-[12px] font-bold text-muted">المستلم — {o.recipient.methodLabel}</p>
                <CopyChip text={recipientText} />
              </div>
              {o.recipient.fields.map((f) => (
                <div key={f.key} className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <div className="min-w-0">
                    <p className="text-[11px] text-subtle">{f.label}</p>
                    <p className="truncate text-[14px] font-semibold text-ink" dir="auto">{f.value}</p>
                  </div>
                  <CopyChip text={f.value} />
                </div>
              ))}
              {o.hasQr && (
                <div className="px-4 py-3">
                  <p className="mb-2 text-[11px] text-subtle">QR / فاتورة المستلم</p>
                  {qr ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={qr} alt="QR" onClick={() => setZoom(qr)} className="max-h-60 w-full cursor-zoom-in rounded-2xl bg-white object-contain" />
                  ) : (
                    <div className="h-32 animate-pulse rounded-2xl bg-surface2" />
                  )}
                </div>
              )}
            </div>

            {/* Sender */}
            <div className="card flex items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <p className="text-[11px] text-subtle">المرسل</p>
                <p className="truncate text-[14px] font-bold text-ink">{o.sender.name}</p>
                <p className="font-mono text-[12px] text-muted" dir="ltr">{o.sender.phone}</p>
                {o.note && <p className="mt-1 text-[12px] text-muted">📝 {o.note}</p>}
              </div>
              <div className="flex gap-2">
                <a href={`tel:${o.sender.phone}`} className="grid h-10 w-10 place-items-center rounded-full bg-surface2 text-ink">
                  <Phone size={16} />
                </a>
                <a
                  href={`${wa}?text=${encodeURIComponent(`مرحباً ${o.sender.name}، بخصوص طلبك ${o.id}\n${location.origin}/t/${o.id}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="grid h-10 w-10 place-items-center rounded-full bg-emerald-500 text-white"
                >
                  <Send size={16} />
                </a>
              </div>
            </div>

            {/* Proof */}
            <div className="card p-4">
              <p className="mb-2 flex items-center gap-2 text-[13px] font-bold text-ink">
                <FileImage size={15} className="text-primary" /> إيصال الدفع
              </p>
              {!o.hasProof ? (
                <p className="text-[12px] text-muted">العميل لسه ما رفع الإيصال</p>
              ) : proofLoading ? (
                <div className="h-40 animate-pulse rounded-2xl bg-surface2" />
              ) : proof ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={proof} alt="إيصال" onClick={() => setZoom(proof)} className="max-h-72 w-full cursor-zoom-in rounded-2xl object-contain bg-surface2" />
              ) : (
                <p className="text-[12px] text-red-500">ما قدرنا نحمّل الصورة</p>
              )}
              {o.hasProof && (
                <div
                  className={`mt-3 rounded-xl p-3 text-[12.5px] ${
                    !o.receiptCheck
                      ? "bg-surface2"
                      : o.receiptCheck.verdict === "ok"
                      ? "bg-emerald-500/10"
                      : o.receiptCheck.verdict === "check"
                      ? "bg-amber-500/10"
                      : "bg-red-500/10"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-bold text-ink">
                      <Bot size={14} />
                      {!o.receiptCheck
                        ? "فحص الذكاء الاصطناعي"
                        : o.receiptCheck.verdict === "ok"
                        ? "✓ الإيصال مطابق"
                        : o.receiptCheck.verdict === "check"
                        ? "⚠️ يحتاج مراجعة"
                        : "⛔ مرفوض"}
                    </span>
                    <button
                      onClick={async () => {
                        setAiBusy("check");
                        try {
                          const c = await recheckReceipt(o.id);
                          if (c) onOrder({ ...o, receiptCheck: c });
                        } catch (e) {
                          onError(e instanceof Error ? e.message : String(e));
                        }
                        setAiBusy(null);
                      }}
                      disabled={!!aiBusy}
                      className="flex items-center gap-1 text-[11.5px] font-bold text-primary"
                    >
                      {aiBusy === "check" ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
                      {o.receiptCheck ? "إعادة الفحص" : "افحص الآن"}
                    </button>
                  </div>
                  {o.receiptCheck && (
                    <>
                      <p className="mt-1 text-muted">{o.receiptCheck.summary}</p>
                      {o.receiptCheck.issues.map((x, i) => (
                        <p key={i} className="mt-0.5 font-semibold text-red-600 dark:text-red-400">
                          • {x}
                        </p>
                      ))}
                      <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[11.5px] text-muted">
                        <span>
                          المبلغ: <b className="font-mono text-ink">{o.receiptCheck.amount} {o.receiptCheck.currency}</b>
                        </span>
                        <span>التاريخ: {o.receiptCheck.date || "—"}</span>
                        <span>البنك: {o.receiptCheck.bank || "—"}</span>
                        <span className="truncate">
                          المرجع: <span className="font-mono">{o.receiptCheck.reference || "—"}</span>
                        </span>
                        <span className="col-span-2 truncate">المستفيد: {o.receiptCheck.payeeName || "—"}</span>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Risk flags */}
            {riskFlags(o, all).length > 0 && (
              <div className="card flex items-start gap-2.5 border-red-500/30 bg-red-500/[.05] p-3">
                <ShieldAlert size={17} className="mt-0.5 shrink-0 text-red-500" />
                <div className="text-[12.5px] text-ink">
                  {riskFlags(o, all).map((x) => (
                    <p key={x}>{x}</p>
                  ))}
                </div>
              </div>
            )}

            {/* AI reply */}
            <div className="card space-y-2 p-3">
              {reply === null ? (
                <div className="flex gap-2">
                  <input
                    value={replyHint}
                    onChange={(e) => setReplyHint(e.target.value)}
                    placeholder="رسالة للعميل… (اختياري: ماذا تريد أن تقول)"
                    className="min-w-0 flex-1 rounded-xl border border-border bg-surface2 px-3 py-2 text-[16px] text-ink outline-none focus:border-primary"
                  />
                  <button
                    onClick={async () => {
                      setAiBusy("reply");
                      try {
                        const r = await aiAction<{ message: string }>({ action: "reply", orderId: o.id, instruction: replyHint || undefined });
                        setReply(r.message);
                      } catch (e) {
                        onError(e instanceof Error ? e.message : String(e));
                      }
                      setAiBusy(null);
                    }}
                    disabled={!!aiBusy}
                    className="flex shrink-0 items-center gap-1.5 rounded-xl bg-ink px-3 text-[12.5px] font-bold text-bg"
                  >
                    {aiBusy === "reply" ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />} اكتب
                  </button>
                </div>
              ) : (
                <>
                  <textarea
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                    rows={5}
                    className="w-full rounded-xl border border-border bg-surface2 p-3 text-[15px] leading-relaxed text-ink outline-none focus:border-primary"
                  />
                  <div className="flex gap-2">
                    <a
                      href={`${wa}?text=${encodeURIComponent(reply)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 text-[13px] font-bold text-white"
                    >
                      <Send size={14} /> أرسل في واتساب
                    </a>
                    <button onClick={() => setReply(null)} className="rounded-xl bg-surface2 px-3 text-[12.5px] font-bold text-muted">
                      إلغاء
                    </button>
                  </div>
                </>
              )}
            </div>

            {/* Actions */}
            {(o.status === "awaiting_payment" || o.status === "proof_uploaded") && (
              <motion.button
                whileTap={{ scale: 0.97 }}
                onClick={() => act("confirm")}
                disabled={!!busy}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-primary py-3.5 text-[15px] font-extrabold text-white shadow-[0_10px_24px_-10px_rgba(254,82,0,.8)] disabled:opacity-50"
              >
                {busy === "confirm" ? <Loader2 size={18} className="animate-spin" /> : <CheckCircle2 size={18} />}
                الدفع وصل — ابدأ التحويل
              </motion.button>
            )}

            {(o.status === "processing" || o.status === "proof_uploaded") && (
              <div className="card space-y-3 p-4">
                <p className="text-[13px] font-bold text-ink">تسليم الطلب</p>
                <label className="block">
                  <span className="mb-1 block text-[11px] text-subtle">المبلغ اللي دفعته فعلاً ({o.to})</span>
                  <input
                    value={paid}
                    onChange={(e) => setPaid(e.target.value)}
                    inputMode="decimal"
                    dir="ltr"
                    className="w-full rounded-xl border border-border bg-surface2 px-3 py-2.5 text-left font-mono text-[16px] text-ink outline-none focus:border-primary"
                  />
                </label>
                {profitPreview !== null && (
                  <p className="text-[12px] text-muted">
                    الربح المتوقع:{" "}
                    <span className={`font-mono font-bold ${profitPreview >= 0 ? "text-emerald-500" : "text-red-500"}`} dir="ltr">{usd(profitPreview)}</span>
                  </p>
                )}
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (!f) return;
                    try {
                      setPayout(await compressImage(f));
                    } catch (err) {
                      onError(err instanceof Error ? err.message : String(err));
                    }
                  }}
                />
                <button
                  onClick={() => fileRef.current?.click()}
                  className={`flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed py-3 text-[13px] font-bold ${
                    payout ? "border-emerald-500/50 text-emerald-600" : "border-border text-muted"
                  }`}
                >
                  {payout ? <Check size={16} /> : <Upload size={16} />}
                  {payout ? "إيصال التسليم جاهز" : "ارفع إيصال التسليم (اختياري)"}
                </button>
                <motion.button
                  whileTap={{ scale: 0.97 }}
                  onClick={() => act("complete")}
                  disabled={!!busy || !(paidNum > 0)}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-500 py-3.5 text-[15px] font-extrabold text-white disabled:opacity-50"
                >
                  {busy === "complete" ? <Loader2 size={18} className="animate-spin" /> : <CheckCircle2 size={18} />}
                  تم التسليم — سجّل العملية
                </motion.button>
                <p className="text-center text-[11px] text-subtle">بتتسجل تلقائياً في العمليات بالربح الصحيح</p>
              </div>
            )}

            {isActive(o.status) &&
              (cancelOpen ? (
                <div className="card space-y-2 p-4">
                  <input
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="سبب الإلغاء (العميل بيشوفه)"
                    className="w-full rounded-xl border border-border bg-surface2 px-3 py-2.5 text-[16px] text-ink outline-none focus:border-red-400"
                  />
                  <div className="flex gap-2">
                    <button onClick={() => setCancelOpen(false)} className="flex-1 rounded-xl bg-surface2 py-2.5 text-[13px] font-bold text-muted">رجوع</button>
                    <button onClick={() => act("cancel")} disabled={!!busy} className="flex-1 rounded-xl bg-red-500 py-2.5 text-[13px] font-bold text-white">
                      {busy === "cancel" ? <Loader2 size={16} className="mx-auto animate-spin" /> : "إلغاء الطلب"}
                    </button>
                  </div>
                </div>
              ) : (
                <button onClick={() => setCancelOpen(true)} className="flex w-full items-center justify-center gap-1.5 py-2 text-[13px] font-semibold text-red-500">
                  <Ban size={14} /> إلغاء الطلب
                </button>
              ))}

            {o.status === "cancelled" && (
              <button onClick={() => act("reopen")} disabled={!!busy} className="flex w-full items-center justify-center gap-2 rounded-2xl bg-surface2 py-3 text-[14px] font-bold text-ink">
                {busy === "reopen" ? <Loader2 size={16} className="animate-spin" /> : <RotateCcw size={16} />} إعادة فتح الطلب
              </button>
            )}

            {o.status === "delivered" && (
              <div className="card flex items-center gap-3 p-4">
                <CheckCircle2 className="text-emerald-500" />
                <div className="text-[13px]">
                  <p className="font-bold text-ink">اتسلّم ومسجّل في العمليات</p>
                  <p className="text-muted">
                    دفعت <span className="font-mono" dir="ltr">{fmt(o.paidOut ?? o.amountOut)} {o.to}</span> · ربح{" "}
                    <span className="font-mono font-bold text-emerald-500" dir="ltr">{usd(o.profitUsd ?? 0)}</span>
                  </p>
                </div>
              </div>
            )}

            <a href={`/t/${o.id}`} target="_blank" rel="noopener noreferrer" className="block pb-2 text-center text-[12px] font-semibold text-primary">
              شوف صفحة العميل ↗
            </a>
          </div>
        </motion.div>
      </AnimatePresence>

      <AnimatePresence>
        {zoom && (
          <motion.div
            className="fixed inset-0 z-[70] grid place-items-center bg-black/90 p-4"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setZoom(null)}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={zoom} alt="" className="max-h-full max-w-full rounded-xl" />
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

function PayAccountsEditor({ onError }: { onError: (m: string) => void }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<PayAccounts | null>(null);
  const [cur, setCur] = useState<string>(FROM_CURRENCIES[0].code);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (open && !data) fetchPayAccounts().then(setData).catch((e) => onError(e.message));
  }, [open, data, onError]);

  const list = data?.[cur] ?? [];
  const setList = (l: { label: string; details: string }[]) => setData((d) => ({ ...(d ?? {}), [cur]: l }));

  return (
    <div className="card overflow-hidden p-0">
      <button onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-3 p-4 text-right">
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-surface2 text-ink">
          <Landmark size={17} />
        </span>
        <span className="flex-1">
          <span className="block text-[14px] font-bold text-ink">حسابات الدفع</span>
          <span className="block text-[11px] text-muted">الحسابات اللي العميل بيحوّل ليها — بتظهر في صفحة طلبه</span>
        </span>
        <ChevronDown size={18} className={`text-muted transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0 }} animate={{ height: "auto" }} exit={{ height: 0 }} transition={{ duration: 0.25 }} className="overflow-hidden">
            <div className="space-y-3 border-t border-border p-4">
              {!data ? (
                <Loader2 className="mx-auto animate-spin text-primary" />
              ) : (
                <>
                  <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
                    {FROM_CURRENCIES.map((c) => (
                      <button
                        key={c.code}
                        onClick={() => setCur(c.code)}
                        className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold ${cur === c.code ? "bg-ink text-bg" : "bg-surface2 text-muted"}`}
                      >
                        {CURRENCIES[c.code].flag} {c.code}
                        {(data[c.code]?.length ?? 0) > 0 && <span className="mr-1 text-emerald-500">●</span>}
                      </button>
                    ))}
                  </div>
                  {list.map((a, i) => (
                    <div key={i} className="space-y-2 rounded-2xl bg-surface2 p-3">
                      <div className="flex gap-2">
                        <input
                          value={a.label}
                          onChange={(e) => setList(list.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
                          placeholder="اسم الحساب (مثلاً بنكك)"
                          className="min-w-0 flex-1 rounded-xl border border-border bg-surface px-3 py-2 text-[16px] text-ink outline-none"
                        />
                        <button onClick={() => setList(list.filter((_, j) => j !== i))} className="grid h-10 w-10 place-items-center rounded-xl text-red-500">
                          <X size={16} />
                        </button>
                      </div>
                      <textarea
                        value={a.details}
                        onChange={(e) => setList(list.map((x, j) => (j === i ? { ...x, details: e.target.value } : x)))}
                        placeholder={"الاسم\nرقم الحساب"}
                        rows={3}
                        className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-[16px] text-ink outline-none"
                      />
                    </div>
                  ))}
                  <div className="flex gap-2">
                    <button
                      onClick={() => setList([...list, { label: "", details: "" }])}
                      className="flex-1 rounded-xl bg-surface2 py-2.5 text-[13px] font-bold text-ink"
                    >
                      + حساب {cur}
                    </button>
                    <button
                      onClick={async () => {
                        setSaving(true);
                        try {
                          setData(await savePayAccounts(data));
                          setSaved(true);
                          setTimeout(() => setSaved(false), 1500);
                        } catch (e) {
                          onError(e instanceof Error ? e.message : String(e));
                        }
                        setSaving(false);
                      }}
                      className="flex-1 rounded-xl bg-primary py-2.5 text-[13px] font-bold text-white"
                    >
                      {saving ? <Loader2 size={15} className="mx-auto animate-spin" /> : saved ? "اتحفظ ✓" : "حفظ"}
                    </button>
                  </div>
                </>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
