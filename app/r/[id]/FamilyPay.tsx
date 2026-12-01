"use client";

import { useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ArrowLeft, Clock, Heart, Loader2, Lock, ShieldCheck, Sparkles, XCircle } from "lucide-react";
import CustomerShell from "@/components/CustomerShell";
import { CURRENCIES, FROM_CURRENCIES, isMultiplyCorridor, validToCurrencies, type CurrencyCode } from "@/lib/corridors";
import { formatRate } from "@/lib/format";
import type { RateRow } from "@/lib/rates";
import { STATUS_LABEL, type PublicRequest } from "@/lib/ordersCore";
import { addOrderId, getMe, saveMe } from "@/lib/customer";

const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

export default function FamilyPay({ id, rates, disabled }: { id: string; rates: RateRow[]; disabled: string[] }) {
  const [req, setReq] = useState<PublicRequest | null>(null);
  const [missing, setMissing] = useState(false);
  const [from, setFrom] = useState<CurrencyCode | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch(`/api/requests/${id}`, { cache: "no-store" })
      .then((r) => (r.status === 404 ? (setMissing(true), null) : r.json()))
      .then((j) => {
        if (!j?.request) return;
        setReq(j.request);
        setFrom(j.request.suggestedFrom);
      })
      .catch(() => setMissing(true));
    const me = getMe();
    if (me) {
      setName(me.name);
      setPhone(me.phone);
    }
  }, [id]);

  const options = useMemo(
    () =>
      req
        ? FROM_CURRENCIES.filter(
            (c) => c.code !== req.to && validToCurrencies(c.code).some((t) => t.code === req.to) && !disabled.includes(`${c.code}>${req.to}`)
          )
        : [],
    [req, disabled]
  );
  const row = req && from ? rates.find((r) => r.from === from && r.to === req.to) : undefined;
  const pay = row && req ? (isMultiplyCorridor(from!, req.to) ? req.amountOut / row.rate : req.amountOut * row.rate) : 0;
  const rateLine = row && req ? (isMultiplyCorridor(from!, req.to) ? `1 ${from} = ${formatRate(row.rate)} ${req.to}` : `1 ${req.to} = ${formatRate(row.rate)} ${from}`) : "";
  const ok = name.trim().length >= 2 && phone.replace(/\D/g, "").length >= 7 && pay > 0;
  const live = req?.orderId && req.orderStatus !== "cancelled";

  async function submit() {
    if (!req || !from) return;
    setBusy(true);
    setError("");
    try {
      saveMe({ name: name.trim(), phone: phone.trim() });
      const r = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: req.id, from, sender: { name: name.trim(), phone: phone.trim() } }),
      });
      const j = await r.json();
      if (!r.ok || !j.id) throw new Error(j.error || "صار خطأ، جرّب تاني");
      addOrderId(j.id);
      location.href = `/t/${j.id}?new=1`;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  if (missing)
    return (
      <CustomerShell>
        <div className="py-24 text-center">
          <XCircle className="mx-auto h-12 w-12 text-subtle" />
          <h1 className="mt-4 text-xl font-extrabold text-ink">الرابط ده ما شغال</h1>
          <p className="mt-2 text-sm text-muted">اطلب من صاحب الرابط يرسله تاني.</p>
        </div>
      </CustomerShell>
    );
  if (!req)
    return (
      <CustomerShell>
        <div className="space-y-4">
          {[220, 120, 200].map((h, i) => (
            <div key={i} className="animate-pulse rounded-3xl bg-surface2" style={{ height: h }} />
          ))}
        </div>
      </CustomerShell>
    );

  const toC = CURRENCIES[req.to];
  const input =
    "w-full rounded-2xl border border-border bg-surface px-4 py-3.5 text-[16px] text-ink outline-none transition focus:border-primary focus:ring-4 focus:ring-primary/15 placeholder:text-subtle";

  return (
    <CustomerShell>
      {/* Who's asking */}
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        className="relative overflow-hidden rounded-[28px] bg-gradient-to-br from-[#FE5200] via-[#ff6a1a] to-[#ff9a3d] p-6 text-center text-white shadow-[0_24px_50px_-24px_rgba(254,82,0,.8)]"
      >
        <div className="pointer-events-none absolute -left-16 -top-16 h-56 w-56 rounded-full bg-white/15 blur-3xl" />
        {[...Array(6)].map((_, i) => (
          <motion.span
            key={i}
            className="pointer-events-none absolute text-white/40"
            style={{ left: `${10 + i * 15}%`, bottom: -10 }}
            animate={{ y: [-10, -180], opacity: [0, 1, 0] }}
            transition={{ duration: 4 + i * 0.4, repeat: Infinity, delay: i * 0.7 }}
          >
            <Heart className="h-3.5 w-3.5" fill="currentColor" />
          </motion.span>
        ))}
        <motion.div
          initial={{ scale: 0.5 }}
          animate={{ scale: 1 }}
          transition={{ type: "spring", stiffness: 260, damping: 14, delay: 0.1 }}
          className="relative mx-auto grid h-16 w-16 place-items-center rounded-full bg-white text-2xl font-extrabold text-primary shadow-lg"
        >
          {req.requester.name.charAt(0)}
        </motion.div>
        <p className="relative mt-3 text-[15px] font-semibold text-white/90">{req.requester.name} محتاج 💛</p>
        <p className="relative mt-1 font-mono text-[40px] font-extrabold leading-none" dir="ltr">
          {fmt(req.amountOut)} <span className="text-lg text-white/80">{req.to}</span> {toC.flag}
        </p>
        {req.message && (
          <p className="relative mx-auto mt-4 w-fit max-w-full rounded-2xl rounded-tr-sm bg-white/20 px-4 py-2 text-[14px] backdrop-blur">“{req.message}”</p>
        )}
      </motion.div>

      {live ? (
        <motion.a
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          href={`/t/${req.orderId}`}
          className="mt-5 flex items-center gap-3 rounded-3xl border border-border bg-surface p-4"
        >
          <span className="grid h-11 w-11 place-items-center rounded-full bg-emerald-500/15 text-emerald-500">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <span className="flex-1">
            <span className="block text-[15px] font-bold text-ink">الطلب ده اتدفع</span>
            <span className="block text-[12px] text-muted">الحالة: {STATUS_LABEL[req.orderStatus!]}</span>
          </span>
          <ArrowLeft className="h-5 w-5 text-muted" />
        </motion.a>
      ) : (
        <>
          {/* Pay with */}
          <motion.section initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.12 }} className="mt-5 rounded-3xl border border-border bg-surface p-5">
            <p className="text-[13px] font-bold text-ink">بتدفع بأي عملة؟</p>
            <div className="no-scrollbar -mx-5 mt-3 flex gap-2 overflow-x-auto px-5">
              {options.map((c) => (
                <button
                  key={c.code}
                  onClick={() => setFrom(c.code)}
                  className={`relative flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-[13px] font-bold transition ${
                    from === c.code ? "text-white" : "bg-surface2 text-muted"
                  }`}
                >
                  {from === c.code && <motion.span layoutId="payfrom" className="absolute inset-0 rounded-full bg-ink" transition={{ duration: 0.25 }} />}
                  <span className="relative text-base">{CURRENCIES[c.code].flag}</span>
                  <span className="relative font-mono">{c.code}</span>
                </button>
              ))}
            </div>
            <div className="mt-4 rounded-2xl bg-surface2 p-4">
              <p className="text-[12px] text-muted">المبلغ اللي بتدفعه</p>
              <AnimatePresence mode="wait">
                <motion.p
                  key={from}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  className="mt-1 font-mono text-[30px] font-extrabold text-ink"
                  dir="ltr"
                  style={{ textAlign: "right" }}
                >
                  {pay > 0 ? `${fmt(Math.ceil(pay))} ${from}` : "—"}
                </motion.p>
              </AnimatePresence>
              {rateLine && (
                <p className="mt-1 font-mono text-[12px] text-muted" dir="ltr" style={{ textAlign: "right" }}>
                  {rateLine}
                </p>
              )}
            </div>
            <div className="mt-3 flex items-center gap-3 rounded-2xl border border-border p-3">
              <span className="grid h-10 w-10 place-items-center rounded-full bg-primary/10 font-extrabold text-primary">{req.recipient.name.charAt(0)}</span>
              <div className="flex-1 text-[13px]">
                <p className="text-subtle">بيستلم</p>
                <p className="font-bold text-ink">
                  {req.recipient.name} · <span className="font-normal text-muted">{req.recipient.methodLabel}</span>{" "}
                  {req.recipient.hint && <span className="font-mono text-muted" dir="ltr">{req.recipient.hint}</span>}
                </p>
              </div>
            </div>
          </motion.section>

          {/* Payer */}
          <motion.section initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }} className="mt-4 space-y-3 rounded-3xl border border-border bg-surface p-5">
            <p className="text-[13px] font-bold text-ink">بياناتك</p>
            <input className={input} value={name} onChange={(e) => setName(e.target.value)} placeholder="اسمك" autoComplete="name" />
            <input
              className={input + " text-left font-mono"}
              dir="ltr"
              inputMode="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="رقم واتساب +249…"
              autoComplete="tel"
            />
          </motion.section>

          {error && <p className="mt-3 rounded-2xl bg-red-500/10 px-4 py-3 text-sm font-semibold text-red-500">{error}</p>}

          <div className="mt-4 grid grid-cols-3 gap-2 text-center">
            {[
              { I: Lock, t: "سعر مثبّت" },
              { I: Clock, t: "أقل من 30 دقيقة" },
              { I: Sparkles, t: "بدون رسوم" },
            ].map(({ I, t }) => (
              <div key={t} className="rounded-2xl bg-surface2 px-2 py-2.5 text-[11.5px] font-semibold text-ink">
                <I className="mx-auto mb-1 h-4 w-4 text-primary" />
                {t}
              </div>
            ))}
          </div>

          <div className="sticky bottom-0 -mx-4 mt-5 bg-gradient-to-t from-bg via-bg to-transparent px-4 pb-[max(env(safe-area-inset-bottom),14px)] pt-4">
            <motion.button
              whileTap={{ scale: 0.97 }}
              disabled={!ok || busy}
              onClick={submit}
              className="relative flex h-14 w-full items-center justify-center gap-2 overflow-hidden rounded-2xl bg-primary text-[16px] font-extrabold text-white shadow-[0_14px_30px_-12px_rgba(254,82,0,.85)] disabled:opacity-40 disabled:shadow-none"
            >
              {busy ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <>
                  <span className="pointer-events-none absolute inset-0 animate-sweep bg-gradient-to-r from-transparent via-white/25 to-transparent" />
                  <Heart className="relative h-4 w-4" fill="currentColor" />
                  <span className="relative">ادفع لـ {req.requester.name}</span>
                </>
              )}
            </motion.button>
            <p className="mt-2 text-center text-[11px] text-subtle">بعد الضغط بتظهر ليك حسابات الدفع — حوّل وارفع الإيصال</p>
          </div>
        </>
      )}
    </CustomerShell>
  );
}
