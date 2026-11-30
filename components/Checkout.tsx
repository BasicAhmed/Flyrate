"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ArrowLeft, Check, ChevronRight, Loader2, Lock, ShieldCheck, User, Wallet, X, Zap } from "lucide-react";
import { CURRENCIES, type CurrencyCode } from "@/lib/corridors";
import { PAYOUT_METHODS } from "@/lib/payout";
import { PRICE_LOCK_MIN } from "@/lib/ordersCore";

const SENDER_KEY = "flyrate:sender";
const RECIPIENTS_KEY = "flyrate:recipients";

interface SavedRecipient {
  to: CurrencyCode;
  method: string;
  fields: Record<string, string>;
}

const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

/** Full-screen 3-step checkout: who receives → who sends → confirm.
 *  The server re-prices the order; we only send amount + direction. */
export default function Checkout(props: {
  open: boolean;
  onClose: () => void;
  from: CurrencyCode;
  to: CurrencyCode;
  amount: number;
  mode: "send" | "receive";
  amountSent: number;
  amountReceived: number;
  discount: number;
  rateLine: string;
}) {
  const { open, onClose, from, to } = props;
  const methods = PAYOUT_METHODS[to] ?? [];
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [method, setMethod] = useState(methods[0]?.id ?? "");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const [saved, setSaved] = useState<SavedRecipient[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const firstInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setStep(0);
    setError("");
    setMethod(PAYOUT_METHODS[to]?.[0]?.id ?? "");
    setFields({});
    try {
      const s = JSON.parse(localStorage.getItem(SENDER_KEY) ?? "null");
      if (s?.name) setName(s.name);
      if (s?.phone) setPhone(s.phone);
      const r: SavedRecipient[] = JSON.parse(localStorage.getItem(RECIPIENTS_KEY) ?? "[]");
      setSaved(Array.isArray(r) ? r.filter((x) => x.to === to) : []);
    } catch {}
  }, [open, to]);

  // Close on browser back (phones)
  useEffect(() => {
    if (!open) return;
    history.pushState({ checkout: 1 }, "");
    const onPop = () => onClose();
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [open, onClose]);
  const close = () => {
    if (history.state?.checkout) history.back();
    else onClose();
  };

  const m = methods.find((x) => x.id === method);
  const recipientOk = !!m && m.fields.every((f) => (fields[f.key] ?? "").trim().length > 0);
  const senderOk = name.trim().length >= 2 && phone.replace(/\D/g, "").length >= 7;

  function go(n: number) {
    setDir(n > step ? 1 : -1);
    setStep(n);
    setError("");
  }

  async function submit() {
    if (!m) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          from,
          to,
          amount: props.amount,
          mode: props.mode,
          sender: { name: name.trim(), phone: phone.trim() },
          recipient: { method: m.id, fields },
          note: note.trim() || undefined,
        }),
      });
      const j = await res.json();
      if (!res.ok || !j.id) throw new Error(j.error || "صار خطأ، جرّب تاني");
      try {
        localStorage.setItem(SENDER_KEY, JSON.stringify({ name: name.trim(), phone: phone.trim() }));
        const all: SavedRecipient[] = JSON.parse(localStorage.getItem(RECIPIENTS_KEY) ?? "[]");
        const key = (r: SavedRecipient) => r.to + r.method + JSON.stringify(r.fields);
        const mine = { to, method: m.id, fields };
        const next = [mine, ...all.filter((r) => key(r) !== key(mine))].slice(0, 12);
        localStorage.setItem(RECIPIENTS_KEY, JSON.stringify(next));
        const orders: string[] = JSON.parse(localStorage.getItem("flyrate:orders") ?? "[]");
        localStorage.setItem("flyrate:orders", JSON.stringify([j.id, ...orders.filter((o) => o !== j.id)].slice(0, 20)));
      } catch {}
      window.location.href = `/t/${j.id}?new=1`;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  const fromC = CURRENCIES[from], toC = CURRENCIES[to];
  const steps = ["المستلم", "بياناتك", "التأكيد"];

  const Summary = useMemo(
    () => (
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#FE5200] to-[#ff7a2f] p-5 text-white shadow-[0_18px_40px_-18px_rgba(254,82,0,.7)]">
        <div className="pointer-events-none absolute -left-10 -top-10 h-40 w-40 rounded-full bg-white/15 blur-2xl" />
        <div className="flex items-center justify-between text-xs font-semibold text-white/80">
          <span>بترسل</span>
          <span>بيوصل</span>
        </div>
        <div className="mt-1 flex items-end justify-between gap-3">
          <div className="font-mono text-lg font-bold" dir="ltr">
            {fromC.flag} {fmt(props.amountSent)} <span className="text-sm text-white/80">{from}</span>
          </div>
          <ArrowLeft className="mb-1 h-4 w-4 shrink-0 text-white/70" />
          <div className="text-left font-mono text-2xl font-extrabold" dir="ltr">
            {fmt(props.amountReceived)} <span className="text-sm text-white/80">{to}</span> {toC.flag}
          </div>
        </div>
        <div className="mt-3 flex items-center justify-between rounded-2xl bg-black/15 px-3 py-2 text-xs">
          <span className="font-mono" dir="ltr">{props.rateLine}</span>
          <span className="flex items-center gap-1 font-semibold"><Lock className="h-3.5 w-3.5" /> مثبّت {PRICE_LOCK_MIN} دقيقة</span>
        </div>
        {props.discount > 0 && (
          <div className="mt-2 text-xs font-semibold text-white/90">🎁 شامل خصم {fmt(props.discount)} {to}</div>
        )}
      </div>
    ),
    [fromC, toC, from, to, props.amountSent, props.amountReceived, props.rateLine, props.discount]
  );

  const input =
    "w-full rounded-2xl border border-border bg-surface px-4 py-3.5 text-[16px] text-ink outline-none transition focus:border-primary focus:ring-4 focus:ring-primary/15 placeholder:text-subtle";

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[80] flex flex-col bg-bg"
          initial={{ opacity: 0, y: 40 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 40 }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
        >
          {/* Header */}
          <div className="mx-auto w-full max-w-lg px-4 pt-[max(env(safe-area-inset-top),14px)]">
            <div className="flex items-center justify-between">
              <button
                onClick={() => (step === 0 ? close() : go(step - 1))}
                className="grid h-10 w-10 place-items-center rounded-full bg-surface2 text-ink active:scale-95"
                aria-label="رجوع"
              >
                {step === 0 ? <X className="h-5 w-5" /> : <ChevronRight className="h-5 w-5" />}
              </button>
              <div className="text-sm font-bold text-ink">{steps[step]}</div>
              <div className="w-10 text-left text-xs font-semibold text-muted">{step + 1}/3</div>
            </div>
            <div className="mt-3 flex gap-1.5">
              {steps.map((s, i) => (
                <div key={s} className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface2">
                  <motion.div
                    className="h-full rounded-full bg-primary"
                    initial={false}
                    animate={{ width: i <= step ? "100%" : "0%" }}
                    transition={{ duration: 0.35, ease: "easeOut" }}
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Body */}
          <div className="no-scrollbar flex-1 overflow-y-auto">
            <div className="mx-auto w-full max-w-lg px-4 pb-6 pt-5">
              {Summary}
              <AnimatePresence mode="wait" custom={dir}>
                <motion.div
                  key={step}
                  custom={dir}
                  initial={{ opacity: 0, x: dir * -30 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: dir * 30 }}
                  transition={{ duration: 0.22, ease: "easeOut" }}
                  className="mt-5"
                >
                  {step === 0 && (
                    <div className="space-y-4">
                      <h2 className="flex items-center gap-2 text-lg font-extrabold text-ink">
                        <Wallet className="h-5 w-5 text-primary" /> وين نرسل القروش؟
                      </h2>
                      {saved.length > 0 && (
                        <div>
                          <div className="mb-2 text-xs font-semibold text-muted">مستلمين سابقين</div>
                          <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
                            {saved.map((r, i) => (
                              <button
                                key={i}
                                onClick={() => {
                                  setMethod(r.method);
                                  setFields(r.fields);
                                }}
                                className="shrink-0 rounded-2xl border border-border bg-surface px-3 py-2 text-right active:scale-95"
                              >
                                <div className="text-sm font-bold text-ink">{r.fields.name || "مستلم"}</div>
                                <div className="text-[11px] text-muted">
                                  {methods.find((x) => x.id === r.method)?.label}
                                </div>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      {methods.length > 1 && (
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                          {methods.map((x) => (
                            <button
                              key={x.id}
                              onClick={() => setMethod(x.id)}
                              className={`relative rounded-2xl border px-3 py-3 text-sm font-bold transition active:scale-95 ${
                                method === x.id ? "border-primary bg-primary/10 text-primary" : "border-border bg-surface text-ink"
                              }`}
                            >
                              {x.label}
                              {method === x.id && (
                                <motion.span layoutId="mcheck" className="absolute left-2 top-2 grid h-4 w-4 place-items-center rounded-full bg-primary text-white">
                                  <Check className="h-3 w-3" />
                                </motion.span>
                              )}
                            </button>
                          ))}
                        </div>
                      )}
                      {m?.hint && <p className="text-xs text-muted">{m.hint}</p>}
                      {m?.fields.map((f, i) => (
                        <label key={m.id + f.key} className="block">
                          <span className="mb-1.5 block text-xs font-semibold text-muted">{f.label}</span>
                          <input
                            ref={i === 0 ? firstInput : undefined}
                            className={input + (f.ltr ? " text-left font-mono" : "")}
                            dir={f.ltr ? "ltr" : "rtl"}
                            inputMode={f.inputMode}
                            placeholder={f.placeholder}
                            value={fields[f.key] ?? ""}
                            onChange={(e) => setFields((p) => ({ ...p, [f.key]: e.target.value }))}
                          />
                        </label>
                      ))}
                    </div>
                  )}

                  {step === 1 && (
                    <div className="space-y-4">
                      <h2 className="flex items-center gap-2 text-lg font-extrabold text-ink">
                        <User className="h-5 w-5 text-primary" /> بياناتك
                      </h2>
                      <label className="block">
                        <span className="mb-1.5 block text-xs font-semibold text-muted">اسمك</span>
                        <input className={input} value={name} onChange={(e) => setName(e.target.value)} placeholder="الاسم الكامل" autoComplete="name" />
                      </label>
                      <label className="block">
                        <span className="mb-1.5 block text-xs font-semibold text-muted">رقم واتساب</span>
                        <input
                          className={input + " text-left font-mono"}
                          dir="ltr"
                          inputMode="tel"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="+60 1x xxx xxxx"
                          autoComplete="tel"
                        />
                        <span className="mt-1.5 block text-[11px] text-subtle">بنراسلك عليه لو احتجنا أي حاجة</span>
                      </label>
                      <label className="block">
                        <span className="mb-1.5 block text-xs font-semibold text-muted">ملاحظة (اختياري)</span>
                        <input className={input} value={note} onChange={(e) => setNote(e.target.value)} placeholder="مثلاً: مصاريف الجامعة" />
                      </label>
                    </div>
                  )}

                  {step === 2 && m && (
                    <div className="space-y-3">
                      <h2 className="flex items-center gap-2 text-lg font-extrabold text-ink">
                        <ShieldCheck className="h-5 w-5 text-primary" /> راجع وأكّد
                      </h2>
                      <div className="divide-y divide-border rounded-3xl border border-border bg-surface">
                        <Row k="المستلم" v={fields.name ?? ""} />
                        <Row k="طريقة الاستلام" v={m.label} />
                        {m.fields.filter((f) => f.key !== "name").map((f) => (
                          <Row key={f.key} k={f.label} v={fields[f.key] ?? ""} ltr={f.ltr} />
                        ))}
                        <Row k="المرسل" v={name} />
                        <Row k="واتساب" v={phone} ltr />
                        {note && <Row k="ملاحظة" v={note} />}
                      </div>
                      <div className="flex gap-3 rounded-2xl bg-surface2 p-3 text-xs leading-relaxed text-muted">
                        <Zap className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                        بعد التأكيد بتظهر ليك حسابات الدفع. حوّل وارفع صورة الإيصال — وبتتابع طلبك خطوة بخطوة.
                      </div>
                    </div>
                  )}
                </motion.div>
              </AnimatePresence>
              {error && (
                <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="mt-4 rounded-2xl bg-red-500/10 px-4 py-3 text-sm font-semibold text-red-500">
                  {error}
                </motion.div>
              )}
            </div>
          </div>

          {/* Footer CTA */}
          <div className="border-t border-border bg-bg/90 backdrop-blur">
            <div className="mx-auto w-full max-w-lg px-4 pb-[max(env(safe-area-inset-bottom),14px)] pt-3">
              <motion.button
                whileTap={{ scale: 0.97 }}
                disabled={busy || (step === 0 && !recipientOk) || (step === 1 && !senderOk)}
                onClick={() => (step < 2 ? go(step + 1) : submit())}
                className="relative flex h-14 w-full items-center justify-center gap-2 overflow-hidden rounded-2xl bg-primary text-base font-extrabold text-white shadow-[0_12px_30px_-12px_rgba(254,82,0,.8)] transition disabled:opacity-40 disabled:shadow-none"
              >
                {busy ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : step < 2 ? (
                  "متابعة"
                ) : (
                  <>
                    <Lock className="h-4 w-4" /> أكّد الطلب وثبّت السعر
                  </>
                )}
                {!busy && step === 2 && (
                  <span className="pointer-events-none absolute inset-0 animate-sweep bg-gradient-to-r from-transparent via-white/25 to-transparent" />
                )}
              </motion.button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Row({ k, v, ltr }: { k: string; v: string; ltr?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3 text-sm">
      <span className="shrink-0 text-muted">{k}</span>
      <span className={`truncate font-semibold text-ink ${ltr ? "font-mono" : ""}`} dir={ltr ? "ltr" : undefined}>
        {v}
      </span>
    </div>
  );
}
