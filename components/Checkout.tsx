"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Check,
  ChevronRight,
  Copy,
  CreditCard,
  Heart,
  ImagePlus,
  Loader2,
  Lock,
  Pencil,
  Plane,
  Plus,
  QrCode,
  ShieldCheck,
  Trash2,
  User,
  Users,
  X,
} from "lucide-react";
import { CURRENCIES, type CurrencyCode } from "@/lib/corridors";
import { PAYOUT_METHODS, QR_FRIENDLY, mask } from "@/lib/payout";
import { PRICE_LOCK_MIN } from "@/lib/ordersCore";
import { compressImage } from "@/lib/imageCompress";
import {
  accountTitle,
  addOrderId,
  addRequestId,
  getAccounts,
  getMe,
  getRef,
  saveMe,
  upsertAccount,
  type SavedAccount,
} from "@/lib/customer";
import { whatsappLink } from "@/lib/whatsapp";
import WhatsAppIcon from "./WhatsAppIcon";

const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const STEPS = ["المستلم", "مين بيدفع", "التأكيد"];
const MSG_CHIPS = ["مصاريف الشهر 🍽️", "رسوم الجامعة 🎓", "إيجار السكن 🏠", "تذكرة سفر ✈️"];

type Draft = { method: string; fields: Record<string, string>; qr?: string };

/** Full-screen checkout:
 *  1. who receives (me / someone else, saved accounts, QR)
 *  2. who pays (me now / send my family a pay link)
 *  3. confirm → order + tracking page, or a link to share on WhatsApp */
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
  preset?: { method: string; fields: Record<string, string> } | null;
}) {
  const { open, onClose, from, to } = props;
  const methods = PAYOUT_METHODS[to] ?? [];
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [forMe, setForMe] = useState(false);
  const [accounts, setAccounts] = useState<SavedAccount[]>([]);
  const [picked, setPicked] = useState<string | null>(null); // saved account id
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Draft>({ method: methods[0]?.id ?? "", fields: {} });
  const [saveIt, setSaveIt] = useState(true);
  const [payer, setPayer] = useState<"me" | "family">("me");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [meEdit, setMeEdit] = useState(true);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [qrBusy, setQrBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Fresh state each time it opens
  useEffect(() => {
    if (!open) return;
    const all = getAccounts().filter((a) => a.to === to);
    setAccounts(all);
    setStep(0);
    setError("");
    setLink(null);
    setPayer("me");
    setNote("");
    const me = getMe();
    setName(me?.name ?? "");
    setPhone(me?.phone ?? "");
    setMeEdit(!me);
    const preset = props.preset;
    const match = preset && all.find((a) => a.method === preset.method && JSON.stringify(a.fields) === JSON.stringify(preset.fields));
    if (match) {
      setForMe(!!match.mine);
      setPicked(match.id);
      setEditing(false);
    } else if (preset) {
      setForMe(false);
      setPicked(null);
      setDraft({ method: preset.method, fields: preset.fields });
      setEditing(true);
    } else {
      const mine = all.some((a) => a.mine);
      setForMe(mine);
      const first = all.find((a) => !!a.mine === mine);
      setPicked(first?.id ?? null);
      setEditing(!first);
      setDraft({ method: methods[0]?.id ?? "", fields: {} });
    }
    setSaveIt(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, to]);

  // Phone back button closes the sheet
  useEffect(() => {
    if (!open) return;
    history.pushState({ checkout: 1 }, "");
    const onPop = () => onClose();
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [open, onClose]);
  const close = () => (history.state?.checkout ? history.back() : onClose());

  const visible = accounts.filter((a) => !!a.mine === forMe);
  const chosen: Draft | null = useMemo(() => {
    if (!editing && picked) {
      const a = accounts.find((x) => x.id === picked);
      return a ? { method: a.method, fields: a.fields, qr: a.qr } : null;
    }
    return draft;
  }, [editing, picked, accounts, draft]);
  const m = methods.find((x) => x.id === chosen?.method);
  const recipientOk =
    !!m && !!chosen && m.fields.every((f) => (chosen.fields[f.key] ?? "").trim() || (chosen.qr && f.key !== "name"));
  const meOk = name.trim().length >= 2 && phone.replace(/\D/g, "").length >= 7;

  function selectFor(v: boolean) {
    setForMe(v);
    const first = accounts.find((a) => !!a.mine === v);
    setPicked(first?.id ?? null);
    setEditing(!first);
    if (!first) setDraft({ method: draft.method || methods[0]?.id || "", fields: v && name ? { name } : {} });
  }
  function go(n: number) {
    setDir(n > step ? 1 : -1);
    setStep(n);
    setError("");
  }
  async function pickQr(f: File) {
    setQrBusy(true);
    try {
      const qr = await compressImage(f, 900);
      setDraft((d) => ({ ...d, qr }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setQrBusy(false);
  }

  async function submit() {
    if (!chosen || !m) return;
    setBusy(true);
    setError("");
    const recipient = { method: m.id, fields: chosen.fields, ...(chosen.qr ? { qr: chosen.qr } : {}) };
    try {
      saveMe({ name: name.trim(), phone: phone.trim() });
      if (editing && saveIt) upsertAccount({ to, method: m.id, fields: chosen.fields, qr: chosen.qr, mine: forMe });
      else if (picked) {
        const a = accounts.find((x) => x.id === picked);
        if (a) upsertAccount(a);
      }
      if (payer === "family") {
        const res = await fetch("/api/requests", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            to,
            amount: props.amountReceived,
            suggestedFrom: from,
            requester: { name: name.trim(), phone: phone.trim() },
            recipient,
            message: note.trim() || undefined,
          }),
        });
        const j = await res.json();
        if (!res.ok || !j.id) throw new Error(j.error || "صار خطأ، جرّب تاني");
        addRequestId(j.id);
        setLink(`${location.origin}/r/${j.id}`);
        setBusy(false);
        return;
      }
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          from,
          to,
          amount: props.amount,
          mode: props.mode,
          sender: { name: name.trim(), phone: phone.trim() },
          recipient,
          note: note.trim() || undefined,
          ref: getRef(),
        }),
      });
      const j = await res.json();
      if (!res.ok || !j.id) throw new Error(j.error || "صار خطأ، جرّب تاني");
      addOrderId(j.id);
      window.location.href = `/t/${j.id}?new=1`;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  const fromC = CURRENCIES[from], toC = CURRENCIES[to];
  const familyText = link
    ? [
        `السلام عليكم 💛`,
        `محتاج ${fmt(props.amountReceived)} ${to}${note ? ` — ${note}` : ""}.`,
        `تقدروا تدفعوا من الرابط ده بأفضل سعر، وتتابعوا التحويل لحدي ما يوصلني:`,
        link,
      ].join("\n")
    : "";

  const input =
    "w-full rounded-2xl border border-border bg-surface px-4 py-3.5 text-[16px] text-ink outline-none transition focus:border-primary focus:ring-4 focus:ring-primary/15 placeholder:text-subtle";

  const ctaLabel =
    step < 2 ? "متابعة" : payer === "family" ? "أنشئ رابط لأهلي" : "أكّد الطلب وثبّت السعر";
  const ctaDisabled = busy || (step === 0 && !recipientOk) || (step === 1 && !meOk);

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
                onClick={() => (step === 0 || link ? close() : go(step - 1))}
                className="grid h-10 w-10 place-items-center rounded-full bg-surface2 text-ink active:scale-95"
                aria-label="رجوع"
              >
                {step === 0 || link ? <X className="h-5 w-5" /> : <ChevronRight className="h-5 w-5" />}
              </button>
              <div className="text-sm font-bold text-ink">{link ? "الرابط جاهز" : STEPS[step]}</div>
              <div className="flex w-10 items-center justify-end gap-1 text-[11px] font-semibold text-emerald-500">
                <ShieldCheck className="h-4 w-4" />
              </div>
            </div>
            {!link && (
              <div className="mt-3 flex gap-1.5">
                {STEPS.map((s, i) => (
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
            )}
          </div>

          {/* Body */}
          <div className="no-scrollbar flex-1 overflow-y-auto">
            <div className="mx-auto w-full max-w-lg px-4 pb-6 pt-5">
              {/* Ticket */}
              <div className="relative overflow-hidden rounded-[26px] bg-gradient-to-br from-[#FE5200] via-[#ff6a1a] to-[#ff8a3d] p-5 text-white shadow-[0_18px_40px_-18px_rgba(254,82,0,.75)]">
                <div className="pointer-events-none absolute -left-10 -top-12 h-40 w-40 rounded-full bg-white/15 blur-2xl" />
                <div className="relative flex items-center justify-between text-[11px] font-semibold text-white/80">
                  <span>{payer === "family" ? "أهلك بيدفعوا" : "بترسل"}</span>
                  <span>{forMe ? "بتستلم" : "بيستلم"}</span>
                </div>
                <div className="relative mt-1 flex items-end justify-between gap-2">
                  <div className="font-mono text-[17px] font-bold" dir="ltr">
                    {fromC.flag} {fmt(props.amountSent)} <span className="text-xs text-white/75">{from}</span>
                  </div>
                  <div className="relative mb-2 h-px flex-1 border-t border-dashed border-white/50">
                    <motion.span
                      className="absolute -top-[9px]"
                      initial={{ right: "0%" }}
                      animate={{ right: ["0%", "88%"] }}
                      transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut", repeatDelay: 0.6 }}
                    >
                      <Plane className="h-4 w-4 -scale-x-100" />
                    </motion.span>
                  </div>
                  <div className="text-left font-mono text-[22px] font-extrabold" dir="ltr">
                    {fmt(props.amountReceived)} <span className="text-xs text-white/75">{to}</span> {toC.flag}
                  </div>
                </div>
                <div className="relative mt-3 flex items-center justify-between rounded-2xl bg-black/15 px-3 py-2 text-[11px]">
                  <span className="font-mono" dir="ltr">{props.rateLine}</span>
                  <span className="flex items-center gap-1 font-semibold">
                    <Lock className="h-3.5 w-3.5" /> مثبّت {PRICE_LOCK_MIN} دقيقة
                  </span>
                </div>
                {props.discount > 0 && <div className="relative mt-2 text-[11px] font-semibold text-white/90">🎁 شامل خصم {fmt(props.discount)} {to}</div>}
              </div>

              {link ? (
                <FamilyDone link={link} text={familyText} copied={copied} setCopied={setCopied} />
              ) : (
                <AnimatePresence mode="wait" custom={dir}>
                  <motion.div
                    key={step}
                    initial={{ opacity: 0, x: dir * -28 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: dir * 28 }}
                    transition={{ duration: 0.22, ease: "easeOut" }}
                    className="mt-5"
                  >
                    {step === 0 && (
                      <div className="space-y-4">
                        <h2 className="text-[19px] font-extrabold text-ink">القروش دي لمين؟</h2>
                        <div className="grid grid-cols-2 gap-2">
                          {[
                            { v: true, t: "ليّ أنا", s: "لحسابي", I: User },
                            { v: false, t: "لشخص تاني", s: "أهل، صاحب، جامعة", I: Users },
                          ].map(({ v, t, s, I }) => (
                            <button
                              key={t}
                              onClick={() => selectFor(v)}
                              className={`relative flex items-center gap-3 rounded-2xl border p-3.5 text-right transition active:scale-[.98] ${
                                forMe === v ? "border-primary bg-primary/[.07]" : "border-border bg-surface"
                              }`}
                            >
                              <span className={`grid h-10 w-10 place-items-center rounded-xl ${forMe === v ? "bg-primary text-white" : "bg-surface2 text-muted"}`}>
                                <I className="h-5 w-5" />
                              </span>
                              <span>
                                <span className="block text-[14px] font-bold text-ink">{t}</span>
                                <span className="block text-[11px] text-muted">{s}</span>
                              </span>
                            </button>
                          ))}
                        </div>

                        {/* Saved accounts */}
                        {visible.length > 0 && (
                          <div className="space-y-2">
                            <div className="text-xs font-semibold text-muted">{forMe ? "حساباتك المحفوظة" : "مستلمين سابقين"}</div>
                            {visible.map((a) => {
                              const on = !editing && picked === a.id;
                              const mm = methods.find((x) => x.id === a.method);
                              const num = Object.entries(a.fields).find(([k]) => !["name", "bank", "network", "university"].includes(k))?.[1];
                              return (
                                <motion.button
                                  layout
                                  key={a.id}
                                  onClick={() => {
                                    setPicked(a.id);
                                    setEditing(false);
                                  }}
                                  className={`flex w-full items-center gap-3 rounded-2xl border p-3 text-right transition ${
                                    on ? "border-primary bg-primary/[.06] ring-4 ring-primary/10" : "border-border bg-surface"
                                  }`}
                                >
                                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-gradient-to-br from-primary/20 to-primary/5 text-[15px] font-extrabold text-primary">
                                    {(a.fields.name || "؟").trim().charAt(0)}
                                  </span>
                                  <span className="min-w-0 flex-1">
                                    <span className="block truncate text-[14px] font-bold text-ink">{accountTitle(a)}</span>
                                    <span className="flex items-center gap-1.5 text-[11.5px] text-muted">
                                      {mm?.label}
                                      {num && <span className="font-mono" dir="ltr">{mask(num)}</span>}
                                      {a.qr && <QrCode className="h-3.5 w-3.5 text-primary" />}
                                    </span>
                                  </span>
                                  <span className={`grid h-6 w-6 place-items-center rounded-full border-2 ${on ? "border-primary bg-primary text-white" : "border-border"}`}>
                                    {on && <Check className="h-3.5 w-3.5" />}
                                  </span>
                                </motion.button>
                              );
                            })}
                            {!editing && (
                              <button
                                onClick={() => {
                                  setEditing(true);
                                  setDraft({ method: methods[0]?.id ?? "", fields: forMe && name ? { name } : {} });
                                }}
                                className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-border py-3 text-[13px] font-bold text-muted active:scale-[.99]"
                              >
                                <Plus className="h-4 w-4" /> {forMe ? "حساب جديد ليّ" : "مستلم جديد"}
                              </button>
                            )}
                          </div>
                        )}

                        {/* New account form */}
                        <AnimatePresence initial={false}>
                          {editing && (
                            <motion.div
                              initial={{ opacity: 0, height: 0 }}
                              animate={{ opacity: 1, height: "auto" }}
                              exit={{ opacity: 0, height: 0 }}
                              className="space-y-3 overflow-hidden"
                            >
                              {methods.length > 1 && (
                                <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
                                  {methods.map((x) => (
                                    <button
                                      key={x.id}
                                      onClick={() => setDraft((d) => ({ ...d, method: x.id }))}
                                      className={`relative shrink-0 rounded-full px-4 py-2.5 text-[13px] font-bold transition ${
                                        draft.method === x.id ? "text-white" : "bg-surface2 text-muted"
                                      }`}
                                    >
                                      {draft.method === x.id && (
                                        <motion.span layoutId="method" className="absolute inset-0 rounded-full bg-primary" transition={{ duration: 0.25 }} />
                                      )}
                                      <span className="relative">{x.label}</span>
                                    </button>
                                  ))}
                                </div>
                              )}
                              {methods.find((x) => x.id === draft.method)?.hint && (
                                <p className="text-[12px] text-muted">{methods.find((x) => x.id === draft.method)!.hint}</p>
                              )}
                              {methods
                                .find((x) => x.id === draft.method)
                                ?.fields.map((f) => (
                                  <label key={draft.method + f.key} className="block">
                                    <span className="mb-1.5 block text-xs font-semibold text-muted">
                                      {f.label}
                                      {draft.qr && f.key !== "name" && <span className="mr-1 text-subtle">(اختياري مع الـ QR)</span>}
                                    </span>
                                    <input
                                      className={input + (f.ltr ? " text-left font-mono" : "")}
                                      dir={f.ltr ? "ltr" : "rtl"}
                                      inputMode={f.inputMode}
                                      placeholder={f.placeholder}
                                      value={draft.fields[f.key] ?? ""}
                                      onChange={(e) => setDraft((d) => ({ ...d, fields: { ...d.fields, [f.key]: e.target.value } }))}
                                    />
                                  </label>
                                ))}

                              {QR_FRIENDLY.has(draft.method) && (
                                <>
                                  <input
                                    ref={fileRef}
                                    type="file"
                                    accept="image/*"
                                    className="hidden"
                                    onChange={(e) => {
                                      const f = e.target.files?.[0];
                                      e.target.value = "";
                                      if (f) pickQr(f);
                                    }}
                                  />
                                  {draft.qr ? (
                                    <div className="flex items-center gap-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/5 p-2.5">
                                      {/* eslint-disable-next-line @next/next/no-img-element */}
                                      <img src={draft.qr} alt="QR" className="h-14 w-14 rounded-xl bg-white object-contain" />
                                      <span className="flex-1 text-[13px] font-bold text-ink">الـ QR مرفق ✓</span>
                                      <button onClick={() => setDraft((d) => ({ ...d, qr: undefined }))} className="grid h-9 w-9 place-items-center rounded-full text-red-500">
                                        <Trash2 className="h-4 w-4" />
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      onClick={() => fileRef.current?.click()}
                                      className="flex w-full items-center gap-3 rounded-2xl border border-dashed border-border p-3 text-right active:scale-[.99]"
                                    >
                                      <span className="grid h-10 w-10 place-items-center rounded-xl bg-surface2 text-primary">
                                        {qrBusy ? <Loader2 className="h-5 w-5 animate-spin" /> : <ImagePlus className="h-5 w-5" />}
                                      </span>
                                      <span>
                                        <span className="block text-[13px] font-bold text-ink">ارفع QR أو صورة الفاتورة</span>
                                        <span className="block text-[11px] text-muted">اختياري — أسرع وما في غلط في الأرقام</span>
                                      </span>
                                    </button>
                                  )}
                                </>
                              )}

                              <label className="flex items-center gap-2.5 px-1 text-[13px] text-ink">
                                <input type="checkbox" checked={saveIt} onChange={(e) => setSaveIt(e.target.checked)} className="h-4 w-4 accent-[#FE5200]" />
                                احفظ الحساب للمرات الجاية
                              </label>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    )}

                    {step === 1 && (
                      <div className="space-y-4">
                        <h2 className="text-[19px] font-extrabold text-ink">مين بيدفع؟</h2>
                        <div className="grid grid-cols-2 gap-2">
                          {[
                            { v: "me" as const, t: "أنا بدفع", s: "حوّل وارفع الإيصال", I: CreditCard },
                            { v: "family" as const, t: "أهلي بيدفعوا", s: "نرسل ليهم رابط", I: Heart },
                          ].map(({ v, t, s, I }) => (
                            <button
                              key={v}
                              onClick={() => setPayer(v)}
                              className={`relative flex flex-col items-start gap-2 rounded-2xl border p-3.5 text-right transition active:scale-[.98] ${
                                payer === v ? "border-primary bg-primary/[.07]" : "border-border bg-surface"
                              }`}
                            >
                              <span className={`grid h-10 w-10 place-items-center rounded-xl ${payer === v ? "bg-primary text-white" : "bg-surface2 text-muted"}`}>
                                <I className="h-5 w-5" />
                              </span>
                              <span>
                                <span className="block text-[14px] font-bold text-ink">{t}</span>
                                <span className="block text-[11px] text-muted">{s}</span>
                              </span>
                              {v === "family" && (
                                <span className="absolute left-2.5 top-2.5 rounded-full bg-emerald-500 px-2 py-0.5 text-[9.5px] font-bold text-white">جديد</span>
                              )}
                            </button>
                          ))}
                        </div>
                        {payer === "family" && (
                          <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="rounded-2xl bg-surface2 p-3 text-[12px] leading-relaxed text-muted">
                            بنعمل ليك رابط ترسله لأهلك في واتساب. بيشوفوا المبلغ بعملتهم، يدفعوا ويرفعوا الإيصال — وانت تتابع لحدي ما القروش توصلك.
                          </motion.p>
                        )}

                        {!meEdit ? (
                          <div className="flex items-center gap-3 rounded-2xl border border-border bg-surface p-3">
                            <span className="grid h-11 w-11 place-items-center rounded-full bg-primary/10 text-[15px] font-extrabold text-primary">
                              {name.trim().charAt(0)}
                            </span>
                            <span className="flex-1">
                              <span className="block text-[14px] font-bold text-ink">{name}</span>
                              <span className="block font-mono text-[12px] text-muted" dir="ltr" style={{ textAlign: "right" }}>
                                {phone}
                              </span>
                            </span>
                            <button onClick={() => setMeEdit(true)} className="grid h-9 w-9 place-items-center rounded-full bg-surface2 text-muted" aria-label="تعديل">
                              <Pencil className="h-4 w-4" />
                            </button>
                          </div>
                        ) : (
                          <>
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
                            </label>
                          </>
                        )}

                        <div>
                          <span className="mb-1.5 block text-xs font-semibold text-muted">{payer === "family" ? "رسالة لأهلك (اختياري)" : "ملاحظة (اختياري)"}</span>
                          <input className={input} value={note} onChange={(e) => setNote(e.target.value)} placeholder={payer === "family" ? "مثلاً: مصاريف الشهر" : "مثلاً: رسوم الجامعة"} />
                          <div className="no-scrollbar -mx-4 mt-2 flex gap-1.5 overflow-x-auto px-4">
                            {MSG_CHIPS.map((c) => (
                              <button key={c} onClick={() => setNote(c)} className="shrink-0 rounded-full bg-surface2 px-3 py-1.5 text-[12px] text-muted active:scale-95">
                                {c}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}

                    {step === 2 && m && chosen && (
                      <div className="space-y-3">
                        <h2 className="text-[19px] font-extrabold text-ink">راجع وأكّد</h2>
                        <div className="divide-y divide-border overflow-hidden rounded-3xl border border-border bg-surface">
                          <div className="flex items-center gap-3 p-4">
                            <span className="grid h-11 w-11 place-items-center rounded-full bg-primary/10 text-[15px] font-extrabold text-primary">
                              {(chosen.fields.name || "؟").charAt(0)}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="text-[11px] text-subtle">المستلم {forMe && "· انت"}</p>
                              <p className="truncate text-[15px] font-bold text-ink">{chosen.fields.name}</p>
                              <p className="text-[12px] text-muted">{m.label}</p>
                            </div>
                            {chosen.qr && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={chosen.qr} alt="QR" className="h-12 w-12 rounded-lg bg-white object-contain" />
                            )}
                          </div>
                          {m.fields
                            .filter((f) => f.key !== "name" && chosen.fields[f.key])
                            .map((f) => (
                              <Row key={f.key} k={f.label} v={chosen.fields[f.key]} ltr={f.ltr} />
                            ))}
                          <Row k={payer === "family" ? "بيدفع" : "المرسل"} v={payer === "family" ? "أهلك عن طريق الرابط 💛" : name} />
                          {note && <Row k="ملاحظة" v={note} />}
                        </div>
                        <div className="grid grid-cols-3 gap-2 text-center">
                          {[
                            { t: "سعر مثبّت", s: `${PRICE_LOCK_MIN} دقيقة` },
                            { t: "بدون رسوم", s: "ولا مخفي" },
                            { t: "تتبع مباشر", s: "خطوة بخطوة" },
                          ].map((x) => (
                            <div key={x.t} className="rounded-2xl bg-surface2 px-2 py-2.5">
                              <p className="text-[12px] font-bold text-ink">{x.t}</p>
                              <p className="text-[10.5px] text-muted">{x.s}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </motion.div>
                </AnimatePresence>
              )}
              {error && (
                <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="mt-4 rounded-2xl bg-red-500/10 px-4 py-3 text-sm font-semibold text-red-500">
                  {error}
                </motion.div>
              )}
            </div>
          </div>

          {/* Footer CTA */}
          {!link && (
            <div className="border-t border-border bg-bg/90 backdrop-blur">
              <div className="mx-auto w-full max-w-lg px-4 pb-[max(env(safe-area-inset-bottom),14px)] pt-3">
                <motion.button
                  whileTap={{ scale: 0.97 }}
                  disabled={ctaDisabled}
                  onClick={() => {
                    if (step === 1) saveMe({ name: name.trim(), phone: phone.trim() });
                    step < 2 ? go(step + 1) : submit();
                  }}
                  className={`relative flex h-14 w-full items-center justify-center gap-2 overflow-hidden rounded-2xl text-base font-extrabold text-white transition disabled:opacity-40 disabled:shadow-none ${
                    step === 2 && payer === "family"
                      ? "bg-emerald-500 shadow-[0_12px_30px_-12px_rgba(16,185,129,.8)]"
                      : "bg-primary shadow-[0_12px_30px_-12px_rgba(254,82,0,.8)]"
                  }`}
                >
                  {busy ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : (
                    <>
                      {step === 2 && (payer === "family" ? <Heart className="h-4 w-4" /> : <Lock className="h-4 w-4" />)}
                      {ctaLabel}
                    </>
                  )}
                  {!busy && step === 2 && (
                    <span className="pointer-events-none absolute inset-0 animate-sweep bg-gradient-to-r from-transparent via-white/25 to-transparent" />
                  )}
                </motion.button>
              </div>
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function FamilyDone({ link, text, copied, setCopied }: { link: string; text: string; copied: boolean; setCopied: (v: boolean) => void }) {
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="mt-6 space-y-4 text-center">
      <motion.div
        initial={{ scale: 0.4, rotate: -20 }}
        animate={{ scale: 1, rotate: 0 }}
        transition={{ type: "spring", stiffness: 260, damping: 16 }}
        className="mx-auto grid h-20 w-20 place-items-center rounded-full bg-emerald-500 text-white shadow-[0_16px_36px_-14px_rgba(16,185,129,.9)]"
      >
        <Heart className="h-9 w-9" fill="currentColor" />
      </motion.div>
      <div>
        <h2 className="text-[21px] font-extrabold text-ink">رابطك جاهز 💛</h2>
        <p className="mt-1 text-[13px] text-muted">أرسله لأهلك — يدفعوا بعملتهم وانت تتابع من «طلباتي»</p>
      </div>
      <div className="flex items-center gap-2 rounded-2xl border border-border bg-surface p-2 pr-4">
        <span className="min-w-0 flex-1 truncate text-left font-mono text-[13px] text-ink" dir="ltr">
          {link.replace(/^https?:\/\//, "")}
        </span>
        <button
          onClick={() => navigator.clipboard?.writeText(link).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1500)))}
          className="flex shrink-0 items-center gap-1.5 rounded-xl bg-surface2 px-3 py-2 text-[12px] font-bold text-ink"
        >
          {copied ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
          {copied ? "اتنسخ" : "نسخ"}
        </button>
      </div>
      <a
        href={whatsappLink(text, "")}
        target="_blank"
        rel="noopener noreferrer"
        className="btn-whatsapp flex h-14 w-full rounded-2xl text-[16px]"
      >
        <WhatsAppIcon size={20} /> أرسل لأهلي في واتساب
      </a>
      <a href="/me" className="block py-2 text-[13px] font-bold text-primary">
        تابع من طلباتي ←
      </a>
    </motion.div>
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
