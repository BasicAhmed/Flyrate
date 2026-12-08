"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { motion, AnimatePresence } from "framer-motion";
import {
  BadgeCheck,
  Camera,
  Check,
  ChevronDown,
  Copy,
  FileCheck2,
  Landmark,
  Loader2,
  Lock,
  Plane,
  ReceiptText,
  Send,
  Share2,
  ShieldCheck,
  Upload,
  Wallet,
  XCircle,
} from "lucide-react";
import { CURRENCIES } from "@/lib/corridors";
import { PRICE_LOCK_MIN, type OrderStatus, type PublicOrder } from "@/lib/ordersCore";
import { compressImage } from "@/lib/imageCompress";
import { whatsappLink } from "@/lib/whatsapp";
import WhatsAppIcon from "@/components/WhatsAppIcon";
import { addOrderId } from "@/lib/customer";

const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const STAGES: { s: OrderStatus; short: string; icon: typeof Check }[] = [
  { s: "awaiting_payment", short: "الدفع", icon: Wallet },
  { s: "proof_uploaded", short: "المراجعة", icon: FileCheck2 },
  { s: "processing", short: "التحويل", icon: Send },
  { s: "delivered", short: "التسليم", icon: BadgeCheck },
];
const ORDER: OrderStatus[] = STAGES.map((x) => x.s);
const LOG_LABEL: Record<OrderStatus, string> = {
  awaiting_payment: "تم إنشاء الطلب وتثبيت السعر",
  proof_uploaded: "وصل إيصال الدفع",
  processing: "تأكد الدفع — بدأ التحويل",
  delivered: "تم تسليم المبلغ للمستلم",
  cancelled: "تم إلغاء الطلب",
};

const when = (iso?: string) =>
  iso ? new Date(iso).toLocaleString("ar-EG", { hour: "numeric", minute: "2-digit", day: "numeric", month: "short" }) : "";
const clock = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString("ar-EG", { hour: "numeric", minute: "2-digit" }) : "");

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const i = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(i);
  }, [active]);
  return now;
}

function CopyBtn({ text, big }: { text: string; big?: boolean }) {
  const [ok, setOk] = useState(false);
  return (
    <motion.button
      whileTap={{ scale: 0.9 }}
      onClick={() =>
        navigator.clipboard?.writeText(text).then(() => {
          setOk(true);
          navigator.vibrate?.(15);
          setTimeout(() => setOk(false), 1400);
        })
      }
      className={`relative inline-flex shrink-0 items-center gap-1 overflow-hidden rounded-full font-bold transition-colors ${
        ok ? "bg-emerald-500 text-white" : "bg-white/10 text-current ring-1 ring-white/15"
      } ${big ? "px-4 py-2 text-[13px]" : "px-3 py-1.5 text-[11.5px]"}`}
      aria-label="نسخ"
    >
      <>
        <motion.span key={String(ok)} initial={{ y: 8, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -8, opacity: 0 }} className="flex items-center gap-1">
          {ok ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {ok ? "تم النسخ" : "نسخ"}
        </motion.span>
      </>
    </motion.button>
  );
}

/** Ring that empties as the 30-minute price lock runs out. */
function LockRing({ left, total }: { left: number; total: number }) {
  const r = 22, c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, left / total));
  const mm = Math.floor(left / 60000), ss = Math.floor((left % 60000) / 1000);
  return (
    <div className="relative grid h-[58px] w-[58px] place-items-center">
      <svg viewBox="0 0 52 52" className="absolute inset-0 -rotate-90">
        <circle cx="26" cy="26" r={r} fill="none" stroke="currentColor" strokeOpacity=".12" strokeWidth="4" />
        <circle
          cx="26"
          cy="26"
          r={r}
          fill="none"
          stroke={p > 0.2 ? "#FE5200" : "#ef4444"}
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - p)}
          style={{ transition: "stroke-dashoffset 1s linear" }}
        />
      </svg>
      <span className="font-mono text-[12px] font-bold tabular-nums text-ink" dir="ltr">
        {String(mm).padStart(2, "0")}:{String(ss).padStart(2, "0")}
      </span>
    </div>
  );
}

export default function Tracker({ id }: { id: string }) {
  const [order, setOrder] = useState<PublicOrder | null>(null);
  const [missing, setMissing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [upErr, setUpErr] = useState("");
  const [preview, setPreview] = useState<string | null>(null);
  const [payout, setPayout] = useState<string | null>(null);
  const [showLog, setShowLog] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const payRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/orders/${id}`, { cache: "no-store" });
      if (r.status === 404) return setMissing(true);
      const j = await r.json();
      if (j.order) setOrder(j.order);
    } catch {}
  }, [id]);

  // Poll fast only while we're working on it; stop once it's finished
  const statusRef = useRef<OrderStatus | null>(null);
  statusRef.current = order?.status ?? null;
  useEffect(() => {
    addOrderId(id);
    load();
    let n = 0;
    const i = setInterval(() => {
      const st = statusRef.current;
      if (document.visibilityState !== "visible" || st === "delivered" || st === "cancelled") return;
      n++;
      if (st === "awaiting_payment" && n % 3) return; // every 15s while waiting for the customer
      load();
    }, 5000);
    const onVis = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(i);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [load, id]);

  useEffect(() => {
    if (order?.status === "delivered" && order.hasPayout && !payout) {
      fetch(`/api/orders/${id}/file?kind=payout`)
        .then((r) => r.json())
        .then((j) => j.data && setPayout(j.data))
        .catch(() => {});
    }
  }, [order, id, payout]);

  const now = useNow(order?.status === "awaiting_payment");

  async function upload(f: File) {
    setUploading(true);
    setUpErr("");
    try {
      const image = await compressImage(f);
      setPreview(image);
      const r = await fetch(`/api/orders/${id}/proof`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "فشل الرفع");
      navigator.vibrate?.([20, 40, 20]);
      // AI receipt check runs on its own request — the customer doesn't wait for it
      fetch(`/api/orders/${id}/check`, { method: "POST", keepalive: true }).catch(() => {});
      await load();
    } catch (e) {
      setPreview(null);
      setUpErr(e instanceof Error ? e.message : String(e));
    } finally {
      setUploading(false);
    }
  }

  if (missing)
    return (
      <Shell>
        <div className="py-24 text-center">
          <XCircle className="mx-auto h-12 w-12 text-subtle" />
          <h1 className="mt-4 text-xl font-extrabold text-ink">لم نعثر على هذا الطلب</h1>
          <p className="mt-2 text-sm text-muted">تأكد من الرابط أو تواصل معنا عبر واتساب.</p>
          <Link href="/" className="mt-6 inline-flex rounded-2xl bg-primary px-6 py-3 font-bold text-white">
            الرئيسية
          </Link>
        </div>
      </Shell>
    );

  if (!order)
    return (
      <Shell>
        <div className="space-y-4">
          {[150, 210, 260].map((h, i) => (
            <div key={i} className="animate-pulse rounded-[28px] bg-surface2" style={{ height: h }} />
          ))}
        </div>
      </Shell>
    );

  const st = order.status;
  const idx = ORDER.indexOf(st);
  const cancelled = st === "cancelled";
  const delivered = st === "delivered";
  const waiting = st === "awaiting_payment";
  const fromC = CURRENCIES[order.from], toC = CURRENCIES[order.to];
  const rName = order.recipient.fields.find((f) => f.key === "name")?.value ?? "المستلم";
  const left = Math.max(0, new Date(order.lockedUntil).getTime() - now);
  const expired = waiting && left === 0;
  const helpMsg = `السلام عليكم، بخصوص طلبي رقم ${order.id}`;

  const head = cancelled
    ? { t: "تم إلغاء الطلب", s: order.cancelReason || "لأي استفسار تواصل معنا عبر واتساب" }
    : delivered
    ? { t: "تم التسليم ✓", s: `${fmt(order.amountOut)} ${order.to} وصلت لـ ${rName}` }
    : st === "processing"
    ? { t: "جارٍ التحويل", s: "استلمنا دفعتك ونقوم بالتحويل الآن — عادةً خلال 30 دقيقة" }
    : st === "proof_uploaded"
    ? { t: "نراجع الإيصال", s: "نؤكد الدفع خلال دقائق ونبدأ التحويل مباشرة" }
    : { t: `حوّل ${fmt(order.amountIn)} ${order.from}`, s: "للبدء: حوّل المبلغ إلى الحساب أدناه ثم ارفع صورة الإيصال" };

  return (
    <Shell>
      {/* ── Status ─────────────────────────────── */}
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        className="relative overflow-hidden rounded-[28px] border border-border bg-surface p-5"
      >
        <div
          aria-hidden
          className={`pointer-events-none absolute -top-24 left-1/2 h-48 w-72 -translate-x-1/2 rounded-full blur-3xl ${
            delivered ? "bg-emerald-500/25" : cancelled ? "bg-zinc-500/15" : "bg-primary/25"
          }`}
        />
        {delivered && <Confetti />}
        <div className="relative flex items-start justify-between gap-3">
          <div className="min-w-0">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                delivered
                  ? "bg-emerald-500/15 text-emerald-500"
                  : cancelled
                  ? "bg-zinc-500/15 text-muted"
                  : "bg-primary/12 text-primary"
              }`}
            >
              {!delivered && !cancelled && (
                <span className="relative flex h-1.5 w-1.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-current opacity-70" />
                  <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-current" />
                </span>
              )}
              {cancelled ? "ملغي" : delivered ? "مكتمل" : "قيد التنفيذ"}
            </span>
            <>
              <motion.h1
                key={head.t}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                className="mt-2.5 text-[24px] font-extrabold leading-tight text-ink"
              >
                {head.t}
              </motion.h1>
            </>
            <p className="mt-1 text-[13px] leading-relaxed text-muted">{head.s}</p>
          </div>
          {waiting && !expired && <LockRing left={left} total={PRICE_LOCK_MIN * 60000} />}
        </div>

        {/* Progress */}
        {!cancelled && (
          <div className="relative mt-6">
            <div className="absolute left-[12.5%] right-[12.5%] top-[17px] h-[3px] rounded-full bg-surface2">
              <motion.div
                className="absolute right-0 top-0 h-full rounded-full bg-gradient-to-l from-primary to-[#ff9a3d]"
                initial={{ width: 0 }}
                animate={{ width: `${(Math.max(0, idx) / (STAGES.length - 1)) * 100}%` }}
                transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
              />
            </div>
            <ol className="relative grid grid-cols-4">
              {STAGES.map((x, i) => {
                const done = i < idx || delivered;
                const cur = i === idx && !delivered;
                return (
                  <li key={x.s} className="flex flex-col items-center gap-1.5">
                    <motion.span
                      initial={{ scale: 0.6, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{ delay: 0.1 + i * 0.08, type: "spring", stiffness: 320, damping: 20 }}
                      className={`relative grid h-[37px] w-[37px] place-items-center rounded-full ring-4 ring-surface ${
                        done ? "bg-primary text-white" : cur ? "bg-ink text-bg" : "bg-surface2 text-subtle"
                      }`}
                    >
                      {cur && <span className="absolute inset-0 animate-ping2 rounded-full bg-primary/40" />}
                      {done ? <Check className="relative h-4 w-4" strokeWidth={3} /> : <x.icon className="relative h-4 w-4" />}
                    </motion.span>
                    <span className={`text-[11px] font-bold ${done || cur ? "text-ink" : "text-subtle"}`}>{x.short}</span>
                  </li>
                );
              })}
            </ol>
          </div>
        )}
        {waiting && (
          <p className={`relative mt-4 flex items-center justify-center gap-1.5 rounded-2xl px-3 py-2 text-[12px] font-semibold ${expired ? "bg-red-500/10 text-red-500" : "bg-surface2 text-muted"}`}>
            <Lock className="h-3.5 w-3.5" />
            {expired ? "انتهت مدة تثبيت السعر — ارفع الإيصال وسنؤكد معك السعر الحالي" : `السعر مثبّت ليك لحدي ${clock(order.lockedUntil)}`}
          </p>
        )}
      </motion.section>

      {/* ── Transfer ticket ────────────────────── */}
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.08, duration: 0.45 }}
        className="relative mt-4 overflow-hidden rounded-[28px] bg-gradient-to-br from-[#FE5200] via-[#ff6a1a] to-[#ff9a3d] text-white shadow-[0_22px_44px_-22px_rgba(254,82,0,.8)]"
      >
        <div aria-hidden className="pointer-events-none absolute -left-12 -top-16 h-44 w-44 rounded-full bg-white/15 blur-2xl" />
        <div className="relative space-y-4 p-5">
          <Party label="ترسل" name={order.sender.name} amount={`${fmt(order.amountIn)}`} code={order.from} flag={fromC.flag} />
          <div className="relative mr-5 h-6 border-r-2 border-dashed border-white/35">
            <motion.span
              className="absolute -right-[9px]"
              animate={{ top: ["-4px", "14px"] }}
              transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut", repeatType: "reverse" }}
            >
              <Plane className="h-4 w-4 rotate-90" />
            </motion.span>
          </div>
          <Party label={order.requestedBy ? "يستلم" : "يستلم"} name={rName} amount={`${fmt(order.amountOut)}`} code={order.to} flag={toC.flag} big />
        </div>
        {/* perforation */}
        <div className="relative flex items-center">
          <span className="-mr-3 h-6 w-6 rounded-full bg-bg" />
          <span className="h-0 flex-1 border-t-2 border-dashed border-white/30" />
          <span className="-ml-3 h-6 w-6 rounded-full bg-bg" />
        </div>
        <div className="relative grid grid-cols-3 gap-2 p-4 pt-3 text-center text-[11px]">
          <div>
            <p className="text-white/70">السعر</p>
            <p className="mt-0.5 font-mono font-bold" dir="ltr">{order.rateLine.replace(/^1 /, "1 ")}</p>
          </div>
          <div>
            <p className="text-white/70">الرسوم</p>
            <p className="mt-0.5 font-bold">مجاناً</p>
          </div>
          <button onClick={() => navigator.clipboard?.writeText(order.id)} className="active:scale-95">
            <p className="text-white/70">رقم الطلب</p>
            <p className="mt-0.5 font-mono font-bold" dir="ltr">{order.id}</p>
          </button>
        </div>
      </motion.section>

      {/* ── Pay ────────────────────────────────── */}
      {waiting && (
        <motion.section
          ref={payRef}
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.16 }}
          className="mt-4 scroll-mt-20 rounded-[28px] border border-border bg-surface p-5"
        >
          <StepTitle n={1} t="حوّل المبلغ" />
          <div className="mt-4 flex items-center justify-between rounded-2xl bg-ink p-4 text-bg">
            <div>
              <p className="text-[11px] opacity-60">المبلغ المطلوب بالضبط</p>
              <p className="mt-0.5 font-mono text-[26px] font-extrabold leading-none" dir="ltr">
                {fmt(order.amountIn)} <span className="text-[14px] opacity-70">{order.from}</span>
              </p>
            </div>
            <CopyBtn text={String(order.amountIn)} big />
          </div>

          <div className="mt-3 space-y-3">
            {order.payAccounts.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border p-4">
                <div className="flex items-center gap-3">
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-surface2 text-primary">
                    <Landmark className="h-5 w-5" />
                  </span>
                  <p className="flex-1 text-[13px] text-muted">سنرسل لك رقم الحساب عبر واتساب خلال دقائق</p>
                </div>
                <a
                  href={whatsappLink(helpMsg + " — أحتاج رقم الحساب للدفع")}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-whatsapp mt-3 h-11 w-full rounded-xl text-[13px]"
                >
                  <WhatsAppIcon size={17} /> اطلب رقم الحساب الآن
                </a>
              </div>
            ) : (
              order.payAccounts.map((a, i) => (
                <motion.div
                  key={i}
                  initial={{ opacity: 0, rotateX: -12 }}
                  animate={{ opacity: 1, rotateX: 0 }}
                  transition={{ delay: 0.2 + i * 0.08 }}
                  className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#1f1f23] to-[#2c2c33] p-4 text-white shadow-lg"
                >
                  <div aria-hidden className="pointer-events-none absolute -left-8 -top-10 h-32 w-32 rounded-full bg-primary/25 blur-2xl" />
                  <div className="relative flex items-center justify-between">
                    <span className="flex items-center gap-2 text-[13px] font-bold">
                      <Landmark className="h-4 w-4 text-primary" /> {a.label || "حساب FlyRate"}
                    </span>
                    <CopyBtn text={a.details} />
                  </div>
                  <div className="relative mt-3 space-y-1.5">
                    {a.details
                      .split("\n")
                      .map((l) => l.trim())
                      .filter(Boolean)
                      .map((line, j) => (
                        <div key={j} className="flex items-center justify-between gap-2">
                          <span className="truncate font-mono text-[14.5px] tracking-wide" dir="auto">
                            {line}
                          </span>
                          {/\d{4,}/.test(line) && (
                            <button onClick={() => navigator.clipboard?.writeText(line.replace(/[^\d]/g, ""))} className="text-white/50 active:scale-90" aria-label="نسخ الرقم">
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                  </div>
                </motion.div>
              ))
            )}
          </div>
        </motion.section>
      )}

      {/* ── Receipt ────────────────────────────── */}
      {(waiting || st === "proof_uploaded") && (
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.22 }}
          className="mt-4 rounded-[28px] border border-border bg-surface p-5"
        >
          <StepTitle n={2} t={st === "proof_uploaded" ? "تم استلام الإيصال" : "ارفع صورة الإيصال"} done={st === "proof_uploaded"} />
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) upload(f);
            }}
          />
          {preview || st === "proof_uploaded" ? (
            <div className="mt-4 flex items-center gap-3 rounded-2xl bg-emerald-500/[.07] p-3 ring-1 ring-emerald-500/25">
              {preview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={preview} alt="" className="h-14 w-14 rounded-xl object-cover" />
              ) : (
                <span className="grid h-14 w-14 place-items-center rounded-xl bg-emerald-500/15 text-emerald-500">
                  <ReceiptText className="h-6 w-6" />
                </span>
              )}
              <div className="flex-1">
                <p className="text-[14px] font-bold text-ink">{uploading ? "جارٍ الرفع…" : "تم — نراجع الدفع"}</p>
                <p className="text-[12px] text-muted">ستظهر الحالة هنا فور التأكيد</p>
              </div>
              {uploading ? (
                <Loader2 className="h-5 w-5 animate-spin text-primary" />
              ) : (
                <button onClick={() => fileRef.current?.click()} className="rounded-full bg-surface2 px-3 py-1.5 text-[11.5px] font-bold text-ink">
                  تغيير
                </button>
              )}
            </div>
          ) : (
            <button
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
              className="group mt-4 flex w-full items-center gap-4 rounded-2xl border-2 border-dashed border-primary/35 bg-primary/[.04] p-4 text-right transition active:scale-[.99]"
            >
              <span className="grid h-14 w-14 place-items-center rounded-2xl bg-primary text-white shadow-[0_10px_22px_-10px_rgba(254,82,0,.9)]">
                <motion.span animate={{ y: [0, -3, 0] }} transition={{ repeat: Infinity, duration: 1.8 }}>
                  <Upload className="h-6 w-6" />
                </motion.span>
              </span>
              <span className="flex-1">
                <span className="block text-[15px] font-bold text-ink">اختر صورة أو لقطة شاشة</span>
                <span className="mt-0.5 flex items-center gap-1 text-[12px] text-muted">
                  <Camera className="h-3.5 w-3.5" /> من الكاميرا أو المعرض
                </span>
              </span>
            </button>
          )}
          {upErr && <p className="mt-2 text-sm font-semibold text-red-500">{upErr}</p>}
        </motion.section>
      )}

      {/* ── Delivery receipt ───────────────────── */}
      {delivered && payout && (
        <motion.section initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="mt-4 rounded-[28px] border border-border bg-surface p-4">
          <h2 className="mb-3 flex items-center gap-2 text-[15px] font-extrabold text-ink">
            <ShieldCheck className="h-5 w-5 text-emerald-500" /> إيصال التسليم
          </h2>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={payout} alt="إيصال التسليم" className="w-full rounded-2xl" />
        </motion.section>
      )}

      {/* ── Recipient + log ────────────────────── */}
      <section className="mt-4 overflow-hidden rounded-[28px] border border-border bg-surface">
        <div className="flex items-center gap-3 p-4">
          <span className="grid h-11 w-11 place-items-center rounded-full bg-primary/10 text-[16px] font-extrabold text-primary">{rName.charAt(0)}</span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[14px] font-bold text-ink">{rName}</p>
            <p className="text-[12px] text-muted">{order.recipient.methodLabel}</p>
          </div>
          <span className="text-[11px] text-subtle">{toC.flag}</span>
        </div>
        {order.recipient.fields
          .filter((f) => f.key !== "name")
          .map((f) => (
            <div key={f.key} className="flex items-center justify-between gap-4 border-t border-border px-4 py-3 text-[13px]">
              <span className="text-muted">{f.label}</span>
              <span className="truncate font-semibold text-ink" dir="auto">
                {f.value}
              </span>
            </div>
          ))}
        <button onClick={() => setShowLog((v) => !v)} className="flex w-full items-center justify-between border-t border-border px-4 py-3 text-[13px] font-bold text-ink">
          سجل الطلب
          <ChevronDown className={`h-4 w-4 text-muted transition-transform ${showLog ? "rotate-180" : ""}`} />
        </button>
        <AnimatePresence initial={false}>
          {showLog && (
            <motion.ol initial={{ height: 0 }} animate={{ height: "auto" }} exit={{ height: 0 }} className="overflow-hidden px-4">
              {[...order.history].reverse().map((h, i) => (
                <li key={i} className="flex gap-3 pb-4">
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${i === 0 ? "bg-primary" : "bg-border"}`} />
                  <div>
                    <p className="text-[13px] font-semibold text-ink">{LOG_LABEL[h.status]}</p>
                    <p className="text-[11px] text-subtle">{when(h.at)}</p>
                  </div>
                </li>
              ))}
            </motion.ol>
          )}
        </AnimatePresence>
      </section>

      <p className="mt-5 text-center text-[11px] text-subtle">احفظ هذا الرابط — أو تجده دائماً في «طلباتي»</p>

      {/* ── Sticky actions ─────────────────────── */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-bg/95 px-4 pb-[max(env(safe-area-inset-bottom),12px)] pt-3">
        <div className="mx-auto flex max-w-lg gap-2">
          <a
            href={whatsappLink(helpMsg)}
            target="_blank"
            rel="noopener noreferrer"
            className="grid h-13 w-13 shrink-0 place-items-center rounded-2xl bg-[#25D366] text-white"
            style={{ height: 52, width: 52 }}
            aria-label="مساعدة في واتساب"
          >
            <WhatsAppIcon size={22} />
          </a>
          {waiting && !preview ? (
            <motion.button
              whileTap={{ scale: 0.97 }}
              onClick={() => fileRef.current?.click()}
              className="relative flex flex-1 items-center justify-center gap-2 overflow-hidden rounded-2xl bg-primary text-[15px] font-extrabold text-white"
              style={{ height: 52 }}
            >
              <span className="pointer-events-none absolute inset-0 animate-sweep bg-gradient-to-r from-transparent via-white/25 to-transparent" />
              <Upload className="relative h-5 w-5" />
              <span className="relative">حوّلت؟ ارفع الإيصال</span>
            </motion.button>
          ) : (
            <button
              onClick={() => {
                const url = location.origin + "/t/" + order.id;
                if (navigator.share) navigator.share({ title: "طلب FlyRate", url }).catch(() => {});
                else navigator.clipboard?.writeText(url);
              }}
              className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-surface2 text-[14px] font-bold text-ink ring-1 ring-border"
              style={{ height: 52 }}
            >
              <Share2 className="h-4 w-4" /> {delivered ? "مشاركة" : "مشاركة التتبع"}
            </button>
          )}
        </div>
      </div>
    </Shell>
  );
}

function Party({ label, name, amount, code, flag, big }: { label: string; name: string; amount: string; code: string; flag: string; big?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white/20 text-[16px] font-extrabold backdrop-blur-sm">{name.trim().charAt(0)}</span>
      <div className="min-w-0 flex-1">
        <p className="text-[11px] text-white/70">{label}</p>
        <p className="truncate text-[14px] font-bold">{name}</p>
      </div>
      <p className={`font-mono font-extrabold leading-none ${big ? "text-[26px]" : "text-[18px]"}`} dir="ltr">
        {amount} <span className="text-[12px] text-white/75">{code}</span> <span className="text-[18px]">{flag}</span>
      </p>
    </div>
  );
}

function StepTitle({ n, t, done }: { n: number; t: string; done?: boolean }) {
  return (
    <h2 className="flex items-center gap-2.5 text-[16px] font-extrabold text-ink">
      <span className={`grid h-7 w-7 place-items-center rounded-full text-[13px] ${done ? "bg-emerald-500 text-white" : "bg-primary text-white"}`}>
        {done ? <Check className="h-4 w-4" strokeWidth={3} /> : n}
      </span>
      {t}
    </h2>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-bg pb-32">
      <header className="sticky top-0 z-30 border-b border-border/60 bg-bg/95">
        <div className="mx-auto flex h-14 max-w-lg items-center justify-between px-4">
          <Link href="/" className="flex items-center gap-2">
            <Image src="/logo-icon.png" alt="FlyRate" width={30} height={25} className="h-7 w-auto" />
            <span className="font-display text-[15px] font-bold text-ink" dir="ltr">
              Fly<span className="text-primary">Rate</span>
            </span>
          </Link>
          <Link href="/me" className="flex items-center gap-1.5 rounded-full bg-surface2 px-3 py-1.5 text-[12px] font-bold text-ink ring-1 ring-border/70">
            <ReceiptText className="h-3.5 w-3.5 text-primary" /> طلباتي
          </Link>
        </div>
      </header>
      <div className="mx-auto max-w-lg px-4 pt-4">{children}</div>
    </main>
  );
}

function Confetti() {
  return (
    <div className="pointer-events-none absolute inset-0">
      {Array.from({ length: 18 }).map((_, i) => (
        <motion.span
          key={i}
          className="absolute h-2 w-1.5 rounded-sm"
          style={{ left: `${(i * 37) % 100}%`, top: -10, background: ["#FE5200", "#fbbf24", "#34d399", "#60a5fa"][i % 4] }}
          initial={{ y: -20, rotate: 0, opacity: 1 }}
          animate={{ y: 240, rotate: 360 + i * 20, opacity: 0 }}
          transition={{ duration: 2.2 + (i % 5) * 0.3, delay: (i % 7) * 0.12, repeat: 2, repeatDelay: 0.8 }}
        />
      ))}
    </div>
  );
}
