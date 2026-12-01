"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowLeft,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileImage,
  Hourglass,
  Loader2,
  Lock,
  Send,
  Share2,
  ShieldCheck,
  Upload,
  XCircle,
} from "lucide-react";
import { CURRENCIES } from "@/lib/corridors";
import { STATUS_LABEL, type OrderStatus, type PublicOrder } from "@/lib/ordersCore";
import { compressImage } from "@/lib/imageCompress";
import { whatsappLink } from "@/lib/whatsapp";
import WhatsAppIcon from "@/components/WhatsAppIcon";
import { addOrderId } from "@/lib/customer";

const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const STEPS: { s: OrderStatus; label: string; sub: string; icon: typeof Check }[] = [
  { s: "awaiting_payment", label: "تم استلام الطلب", sub: "السعر مثبّت ليك", icon: Lock },
  { s: "proof_uploaded", label: "وصل الإيصال", sub: "بنراجع الدفع", icon: FileImage },
  { s: "processing", label: "جاري التحويل", sub: "القروش في الطريق", icon: Send },
  { s: "delivered", label: "تم التسليم", sub: "وصلت للمستلم", icon: CheckCircle2 },
];
const ORDER: OrderStatus[] = ["awaiting_payment", "proof_uploaded", "processing", "delivered"];

function timeAt(iso?: string) {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleString("ar-EG", { hour: "numeric", minute: "2-digit", day: "numeric", month: "short" });
}

function useCountdown(until?: string) {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (!until) return;
    const t = () => setLeft(Math.max(0, new Date(until).getTime() - Date.now()));
    t();
    const i = setInterval(t, 1000);
    return () => clearInterval(i);
  }, [until]);
  return left;
}

function CopyBtn({ text, label }: { text: string; label?: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button
      onClick={() => {
        navigator.clipboard?.writeText(text).then(() => {
          setOk(true);
          setTimeout(() => setOk(false), 1400);
        });
      }}
      className="inline-flex shrink-0 items-center gap-1 rounded-full bg-surface2 px-3 py-1.5 text-xs font-bold text-ink ring-1 ring-border active:scale-95"
    >
      {ok ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
      {ok ? "اتنسخ" : label ?? "نسخ"}
    </button>
  );
}

export default function Tracker({ id }: { id: string }) {
  const [order, setOrder] = useState<PublicOrder | null>(null);
  const [missing, setMissing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [upErr, setUpErr] = useState("");
  const [isNew, setIsNew] = useState(false);
  const [payout, setPayout] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/orders/${id}`, { cache: "no-store" });
      if (r.status === 404) return setMissing(true);
      const j = await r.json();
      if (j.order) setOrder(j.order);
    } catch {}
  }, [id]);

  useEffect(() => {
    setIsNew(new URLSearchParams(location.search).get("new") === "1");
    addOrderId(id);
    load();
    const i = setInterval(() => document.visibilityState === "visible" && load(), 8000);
    return () => clearInterval(i);
  }, [load]);

  useEffect(() => {
    if (order?.status === "delivered" && order.hasPayout && !payout) {
      fetch(`/api/orders/${id}/file?kind=payout`)
        .then((r) => r.json())
        .then((j) => j.data && setPayout(j.data))
        .catch(() => {});
    }
  }, [order, id, payout]);

  const left = useCountdown(order?.lockedUntil);

  async function upload(f: File) {
    setUploading(true);
    setUpErr("");
    try {
      const image = await compressImage(f);
      const r = await fetch(`/api/orders/${id}/proof`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "فشل الرفع");
      await load();
    } catch (e) {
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
          <h1 className="mt-4 text-xl font-extrabold text-ink">الطلب ده ما لقيناه</h1>
          <p className="mt-2 text-sm text-muted">اتأكد من الرابط أو كلّمنا في واتساب.</p>
          <Link href="/" className="mt-6 inline-flex rounded-2xl bg-primary px-6 py-3 font-bold text-white">الرئيسية</Link>
        </div>
      </Shell>
    );

  if (!order)
    return (
      <Shell>
        <div className="space-y-4 pt-6">
          {[180, 90, 260].map((h, i) => (
            <div key={i} className="animate-pulse rounded-3xl bg-surface2" style={{ height: h }} />
          ))}
        </div>
      </Shell>
    );

  const st = order.status;
  const idx = ORDER.indexOf(st);
  const fromC = CURRENCIES[order.from], toC = CURRENCIES[order.to];
  const cancelled = st === "cancelled";
  const delivered = st === "delivered";
  const mm = Math.floor(left / 60000), ss = Math.floor((left % 60000) / 1000);
  const expired = st === "awaiting_payment" && left === 0;
  const helpMsg = `السلام عليكم، بخصوص طلبي رقم ${order.id}`;

  const hero = cancelled
    ? { t: "الطلب اتلغى", s: order.cancelReason || "لو في استفسار كلّمنا", c: "from-zinc-600 to-zinc-800", I: XCircle }
    : delivered
    ? { t: "وصلت! 🎉", s: `${fmt(order.amountOut)} ${order.to} وصلت لـ ${order.recipient.fields.find((f) => f.key === "name")?.value ?? "المستلم"}`, c: "from-emerald-500 to-teal-600", I: CheckCircle2 }
    : st === "processing"
    ? { t: "قروشك في الطريق", s: "استلمنا دفعتك وبنحوّل هسي", c: "from-[#FE5200] to-[#ff8a3d]", I: Send }
    : st === "proof_uploaded"
    ? { t: "بنراجع الإيصال", s: "عادةً خلال دقائق", c: "from-[#FE5200] to-[#ff8a3d]", I: Hourglass }
    : { t: isNew ? "طلبك جاهز ✨" : "بانتظار الدفع", s: "حوّل للحساب تحت وارفع صورة الإيصال", c: "from-[#FE5200] to-[#ff8a3d]", I: Lock };

  return (
    <Shell>
      {/* Status hero */}
      <motion.div
        initial={{ opacity: 0, y: 16, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        className={`relative overflow-hidden rounded-[28px] bg-gradient-to-br ${hero.c} p-6 text-white shadow-[0_24px_50px_-24px_rgba(254,82,0,.8)]`}
      >
        <div className="pointer-events-none absolute -left-16 -top-16 h-56 w-56 rounded-full bg-white/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-20 -right-10 h-52 w-52 rounded-full bg-black/10 blur-3xl" />
        {delivered && <Confetti />}
        <div className="relative flex items-start justify-between gap-3">
          <div>
            <AnimatePresence mode="wait">
              <motion.h1
                key={hero.t}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                className="text-2xl font-extrabold"
              >
                {hero.t}
              </motion.h1>
            </AnimatePresence>
            <p className="mt-1 text-sm text-white/85">{hero.s}</p>
          </div>
          <div className="relative grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-white/20 backdrop-blur">
            {!delivered && !cancelled && <span className="absolute inset-0 animate-ping2 rounded-2xl bg-white/25" />}
            <hero.I className="relative h-7 w-7" />
          </div>
        </div>
        <div className="relative mt-5 flex items-end justify-between gap-3">
          <div>
            <div className="text-[11px] font-semibold text-white/70">بترسل</div>
            <div className="font-mono text-lg font-bold" dir="ltr">{fromC.flag} {fmt(order.amountIn)} {order.from}</div>
          </div>
          <motion.div animate={{ x: [0, -6, 0] }} transition={{ repeat: Infinity, duration: 1.6 }}>
            <ArrowLeft className="mb-1.5 h-5 w-5 text-white/70" />
          </motion.div>
          <div className="text-left">
            <div className="text-[11px] font-semibold text-white/70">بيستلم</div>
            <div className="font-mono text-2xl font-extrabold" dir="ltr">{fmt(order.amountOut)} {order.to} {toC.flag}</div>
          </div>
        </div>
        {order.requestedBy && (
          <p className="relative mt-3 text-[12px] font-semibold text-white/90">💛 دفعة من الأهل لـ {order.requestedBy}</p>
        )}
        <div className="relative mt-4 flex items-center justify-between rounded-2xl bg-black/15 px-3 py-2 text-xs">
          <span className="font-mono" dir="ltr">{order.rateLine}</span>
          <span className="font-mono font-bold" dir="ltr">#{order.id}</span>
        </div>
      </motion.div>

      {/* Pay step */}
      {st === "awaiting_payment" && (
        <motion.section initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }} className="mt-5 rounded-3xl border border-border bg-surface p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-extrabold text-ink">١. حوّل المبلغ</h2>
            <span className={`flex items-center gap-1.5 rounded-full px-3 py-1 font-mono text-xs font-bold ${expired ? "bg-red-500/10 text-red-500" : "bg-primary/10 text-primary"}`} dir="ltr">
              <Clock className="h-3.5 w-3.5" />
              {expired ? "انتهى التثبيت" : `${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}`}
            </span>
          </div>
          {expired && <p className="mt-2 text-xs text-muted">ما مشكلة — ارفع الإيصال وبنأكد معاك السعر الحالي.</p>}
          <div className="mt-4 flex items-center justify-between rounded-2xl bg-surface2 px-4 py-3">
            <span className="text-sm text-muted">المبلغ المطلوب</span>
            <div className="flex items-center gap-2">
              <span className="font-mono text-lg font-extrabold text-ink" dir="ltr">{fmt(order.amountIn)} {order.from}</span>
              <CopyBtn text={String(order.amountIn)} />
            </div>
          </div>
          <div className="mt-3 space-y-2">
            {order.payAccounts.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border p-4 text-sm text-muted">
                بنرسل ليك رقم الحساب في واتساب خلال دقائق.
                <a href={whatsappLink(helpMsg + " — محتاج رقم الحساب للدفع")} target="_blank" rel="noopener noreferrer" className="mt-2 flex items-center gap-1.5 font-bold text-emerald-600">
                  <WhatsAppIcon size={16} /> اطلب الحساب الآن
                </a>
              </div>
            ) : (
              order.payAccounts.map((a, i) => (
                <div key={i} className="rounded-2xl border border-border p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-ink">{a.label}</span>
                    <CopyBtn text={a.details} />
                  </div>
                  <div className="mt-1.5 whitespace-pre-line font-mono text-sm text-muted" dir="auto">{a.details}</div>
                </div>
              ))
            )}
          </div>
        </motion.section>
      )}

      {/* Proof upload */}
      {(st === "awaiting_payment" || st === "proof_uploaded") && (
        <motion.section initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.18 }} className="mt-4 rounded-3xl border border-border bg-surface p-5">
          <h2 className="text-base font-extrabold text-ink">{st === "awaiting_payment" ? "٢. ارفع صورة الإيصال" : "الإيصال وصل ✓"}</h2>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) upload(f);
              e.target.value = "";
            }}
          />
          <button
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
            className={`mt-3 flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 py-7 transition active:scale-[.99] ${
              st === "proof_uploaded" ? "border-emerald-500/40 bg-emerald-500/5" : "border-primary/40 bg-primary/5"
            }`}
          >
            {uploading ? (
              <Loader2 className="h-7 w-7 animate-spin text-primary" />
            ) : st === "proof_uploaded" ? (
              <CheckCircle2 className="h-7 w-7 text-emerald-500" />
            ) : (
              <motion.div animate={{ y: [0, -4, 0] }} transition={{ repeat: Infinity, duration: 1.8 }}>
                <Upload className="h-7 w-7 text-primary" />
              </motion.div>
            )}
            <span className="text-sm font-bold text-ink">
              {uploading ? "بنرفع…" : st === "proof_uploaded" ? "تغيير الصورة" : "اختار صورة أو لقطة شاشة"}
            </span>
            {!uploading && st === "awaiting_payment" && (
              <span className="flex items-center gap-1 text-[11px] text-muted"><Camera className="h-3.5 w-3.5" /> من الكاميرا أو المعرض</span>
            )}
          </button>
          {upErr && <p className="mt-2 text-sm font-semibold text-red-500">{upErr}</p>}
        </motion.section>
      )}

      {/* Payout receipt */}
      {delivered && payout && (
        <motion.section initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="mt-5 rounded-3xl border border-border bg-surface p-4">
          <h2 className="mb-3 flex items-center gap-2 text-base font-extrabold text-ink"><ShieldCheck className="h-5 w-5 text-emerald-500" /> إيصال التسليم</h2>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={payout} alt="إيصال التسليم" className="w-full rounded-2xl" />
        </motion.section>
      )}

      {/* Timeline */}
      <section className="mt-5 rounded-3xl border border-border bg-surface p-5">
        <h2 className="mb-4 text-base font-extrabold text-ink">مراحل الطلب</h2>
        <ol className="relative">
          {STEPS.map((step, i) => {
            const done = !cancelled && i <= idx;
            const current = !cancelled && i === idx && !delivered;
            const h = order.history.find((x) => x.status === step.s);
            return (
              <li key={step.s} className="relative flex gap-4 pb-6 last:pb-0">
                {i < STEPS.length - 1 && (
                  <div className="absolute right-[17px] top-9 h-[calc(100%-28px)] w-0.5 overflow-hidden rounded bg-surface2">
                    <motion.div
                      className="w-full bg-primary"
                      initial={{ height: 0 }}
                      animate={{ height: !cancelled && i < idx ? "100%" : "0%" }}
                      transition={{ duration: 0.6, delay: i * 0.15 }}
                    />
                  </div>
                )}
                <motion.div
                  initial={{ scale: 0.6, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ delay: i * 0.08, type: "spring", stiffness: 300, damping: 20 }}
                  className={`relative z-10 grid h-9 w-9 shrink-0 place-items-center rounded-full ${
                    done ? "bg-primary text-white" : "bg-surface2 text-subtle"
                  }`}
                >
                  {current && <span className="absolute inset-0 animate-ping2 rounded-full bg-primary/40" />}
                  <step.icon className="relative h-4 w-4" />
                </motion.div>
                <div className="pt-1">
                  <div className={`text-sm font-bold ${done ? "text-ink" : "text-subtle"}`}>{step.label}</div>
                  <div className="text-xs text-muted">{h ? timeAt(h.at) : step.sub}</div>
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      {/* Details */}
      <section className="mt-4 divide-y divide-border rounded-3xl border border-border bg-surface text-sm">
        <div className="px-5 py-3 text-xs font-bold text-muted">المستلم — {order.recipient.methodLabel}</div>
        {order.recipient.fields.map((f) => (
          <div key={f.key} className="flex items-center justify-between gap-4 px-5 py-3">
            <span className="text-muted">{f.label}</span>
            <span className="truncate font-semibold text-ink" dir="auto">{f.value}</span>
          </div>
        ))}
        <div className="flex items-center justify-between gap-4 px-5 py-3">
          <span className="text-muted">الحالة</span>
          <span className="font-bold text-primary">{STATUS_LABEL[st]}</span>
        </div>
      </section>

      {/* Actions */}
      <div className="mt-5 grid grid-cols-2 gap-2">
        <a
          href={whatsappLink(helpMsg)}
          target="_blank"
          rel="noopener noreferrer"
          className="btn-whatsapp h-12 rounded-2xl text-sm"
        >
          <WhatsAppIcon size={18} /> مساعدة
        </a>
        <button
          onClick={() => {
            const url = location.origin + "/t/" + order.id;
            if (navigator.share) navigator.share({ title: "طلب FlyRate", url }).catch(() => {});
            else navigator.clipboard?.writeText(url);
          }}
          className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-surface2 text-sm font-bold text-ink ring-1 ring-border active:scale-95"
        >
          <Share2 className="h-4 w-4" /> شارك الرابط
        </button>
      </div>
      <p className="mt-4 text-center text-[11px] text-subtle">احفظ الرابط ده — تقدر ترجع تتابع طلبك أي وقت</p>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-bg pb-12">
      <header className="sticky top-0 z-30 border-b border-border/60 bg-bg/80 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-lg items-center justify-between px-4">
          <Link href="/" className="flex items-center gap-2">
            <Image src="/logo-icon.png" alt="FlyRate" width={28} height={28} className="rounded-lg" />
            <span className="text-sm font-extrabold text-ink">FlyRate</span>
          </Link>
          <Link href="/me" className="flex items-center gap-1.5 rounded-full bg-surface2 px-3 py-1.5 text-[12px] font-bold text-ink ring-1 ring-border/70">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" /> طلباتي
          </Link>
        </div>
      </header>
      <div className="mx-auto max-w-lg px-4 pt-5">{children}</div>
    </main>
  );
}

function Confetti() {
  const bits = Array.from({ length: 22 });
  return (
    <div className="pointer-events-none absolute inset-0">
      {bits.map((_, i) => (
        <motion.span
          key={i}
          className="absolute h-2 w-1.5 rounded-sm"
          style={{ left: `${(i * 37) % 100}%`, top: -10, background: ["#fff", "#fde68a", "#a7f3d0", "#fecaca"][i % 4] }}
          initial={{ y: -20, rotate: 0, opacity: 1 }}
          animate={{ y: 260, rotate: 360 + i * 20, opacity: 0 }}
          transition={{ duration: 2.2 + (i % 5) * 0.3, delay: (i % 7) * 0.12, repeat: Infinity, repeatDelay: 1.5 }}
        />
      ))}
    </div>
  );
}
