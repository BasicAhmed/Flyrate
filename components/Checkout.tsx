"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Check,
  ChevronRight,
  Clock,
  Copy,
  CreditCard,
  Crown,
  Heart,
  ImagePlus,
  Loader2,
  Lock,
  Pencil,
  Plus,
  QrCode,
  ShieldCheck,
  Sparkles,
  Trash2,
  User,
  Users,
  X,
} from "lucide-react";
import { CURRENCIES, type CurrencyCode } from "@/lib/corridors";
import { PAYOUT_METHODS, QR_FRIENDLY, mask } from "@/lib/payout";
import { PRICE_LOCK_MIN } from "@/lib/ordersCore";
import { compressImage } from "@/lib/imageCompress";
import { accountTitle, addOrderId, addRequestId, getAccounts, getMe, getRef, saveMe, upsertAccount, type SavedAccount } from "@/lib/customer";
import { whatsappLink } from "@/lib/whatsapp";
import WhatsAppIcon from "./WhatsAppIcon";

const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
type Draft = { method: string; fields: Record<string, string>; qr?: string };
const HIDDEN_KEYS = ["name", "bank", "network", "university"];

/** Checkout in two steps, like a proper remittance app:
 *   1. Recipient — mine / someone else, saved accounts, or a new one (QR ok)
 *   2. Review & pay — clear breakdown, VIP offer, who pays, your details
 *  The server re-prices everything; the browser only sends amount + direction. */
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
  vip?: boolean;
  vipSaving?: number;
  vipSavingCode?: string;
  vipAddLocal?: number;
  onBumpToVip?: () => void;
}) {
  const { open, onClose, from, to } = props;
  const methods = PAYOUT_METHODS[to] ?? [];
  const [step, setStep] = useState(0);
  const [forMe, setForMe] = useState(false);
  const [accounts, setAccounts] = useState<SavedAccount[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Draft>({ method: methods[0]?.id ?? "", fields: {} });
  const [saveIt, setSaveIt] = useState(true);
  const [payer, setPayer] = useState<"me" | "family">("me");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [meEdit, setMeEdit] = useState(true);
  const [note, setNote] = useState("");
  const [noteOpen, setNoteOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [qrBusy, setQrBusy] = useState(false);
  const [readBusy, setReadBusy] = useState(false);
  const readRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const all = getAccounts().filter((a) => a.to === to);
    setAccounts(all);
    setStep(0);
    setError("");
    setLink(null);
    setPayer("me");
    setNote("");
    setNoteOpen(false);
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

  // Phone back button closes
  useEffect(() => {
    if (!open) return;
    history.pushState({ checkout: 1 }, "");
    const onPop = () => onClose();
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [open, onClose]);
  const close = () => (history.state?.checkout ? history.back() : onClose());

  useEffect(() => bodyRef.current?.scrollTo({ top: 0 }), [step]);

  const visible = accounts.filter((a) => !!a.mine === forMe);
  const chosen: Draft | null = useMemo(() => {
    if (!editing && picked) {
      const a = accounts.find((x) => x.id === picked);
      return a ? { method: a.method, fields: a.fields, qr: a.qr } : null;
    }
    return draft;
  }, [editing, picked, accounts, draft]);
  const m = methods.find((x) => x.id === chosen?.method);
  const recipientOk = !!m && !!chosen && m.fields.every((f) => (chosen.fields[f.key] ?? "").trim() || (chosen.qr && f.key !== "name"));
  const meOk = name.trim().length >= 2 && phone.replace(/\D/g, "").length >= 7;

  function selectFor(v: boolean) {
    setForMe(v);
    const first = accounts.find((a) => !!a.mine === v);
    setPicked(first?.id ?? null);
    setEditing(!first);
    if (!first) setDraft({ method: draft.method || methods[0]?.id || "", fields: v && name ? { name } : {} });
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

  /** AI: fill the recipient form from a photo of a card, QR or screenshot */
  async function readFromPhoto(f: File) {
    setReadBusy(true);
    setError("");
    try {
      const image = await compressImage(f, 1400);
      const r = await fetch("/api/ai/read-account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to, image }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "تعذرت القراءة");
      setDraft((d) => ({ method: j.method, fields: { ...d.fields, ...j.fields }, qr: j.isQr ? image : d.qr }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setReadBusy(false);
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
        if (!res.ok || !j.id) throw new Error(j.error || "حدث خطأ، حاول مرة أخرى");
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
      if (!res.ok || !j.id) throw new Error(j.error || "حدث خطأ، حاول مرة أخرى");
      addOrderId(j.id);
      window.location.href = `/t/${j.id}?new=1`;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  const fromC = CURRENCIES[from], toC = CURRENCIES[to];
  const familyText = link
    ? [`السلام عليكم،`, `أحتاج ${fmt(props.amountReceived)} ${to}${note ? ` (${note})` : ""}.`, `يمكنكم الدفع من هذا الرابط ومتابعة التحويل حتى يصلني:`, link].join("\n")
    : "";
  const firstName = name.trim().split(/\s+/)[0];

  const input =
    "w-full rounded-xl border border-border bg-surface px-4 py-3.5 text-[16px] text-ink outline-none transition focus:border-primary focus:ring-4 focus:ring-primary/10 placeholder:text-subtle";
  const ctaDisabled = busy || (step === 0 && !recipientOk) || (step === 1 && (!meOk || !recipientOk));

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[80] flex flex-col bg-bg"
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 30 }}
          transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
        >
          {/* ── Header ── */}
          <header className="border-b border-border bg-surface pt-[env(safe-area-inset-top)]">
            <div className="mx-auto flex h-14 w-full max-w-lg items-center gap-3 px-4">
              <button
                onClick={() => (step === 0 || link ? close() : setStep(0))}
                className="grid size-9 place-items-center rounded-full text-ink hover:bg-surface2 active:scale-95"
                aria-label="رجوع"
              >
                {step === 0 || link ? <X className="size-5" /> : <ChevronRight className="size-5" />}
              </button>
              <div className="flex-1">
                <p className="text-[15px] font-bold text-ink">{link ? "رابط الدفع جاهز" : step === 0 ? "إلى من تُرسل؟" : "المراجعة والتأكيد"}</p>
                {!link && <p className="text-[11px] text-muted">الخطوة {step + 1} من 2</p>}
              </div>
              <span className="flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                <ShieldCheck className="size-4" /> آمن
              </span>
            </div>
            {!link && (
              <div className="h-0.5 bg-surface2">
                <motion.div className="h-full bg-primary" initial={false} animate={{ width: step === 0 ? "50%" : "100%" }} transition={{ duration: 0.3 }} />
              </div>
            )}
          </header>

          {/* ── Body ── */}
          <div ref={bodyRef} className="no-scrollbar flex-1 overflow-y-auto">
            <div className="mx-auto w-full max-w-lg space-y-4 px-4 pb-8 pt-4">
              {/* Transfer summary — always visible */}
              <div className="rounded-2xl border border-border bg-surface p-4 shadow-card">
                <div className="space-y-2">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-[12.5px] text-muted">{payer === "family" ? "يدفع أهلك" : "ترسل"}</span>
                    <span className="font-mono text-[16px] font-bold text-ink" dir="ltr">
                      {fromC.flag} {fmt(props.amountSent)} <span className="text-[12px] font-semibold text-muted">{from}</span>
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-[12.5px] text-muted">{forMe ? "تستلم" : "يستلم"}</span>
                    <span className="font-mono text-[21px] font-extrabold text-primary" dir="ltr">
                      {toC.flag} {fmt(props.amountReceived)} <span className="text-[12px] font-semibold text-muted">{to}</span>
                    </span>
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-border pt-3 text-[11.5px] text-muted">
                  <span className="font-mono" dir="ltr">
                    {props.rateLine}
                  </span>
                  {props.vip ? (
                    <span className="flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 font-bold text-amber-600 dark:text-amber-400">
                      <Crown className="size-3.5" /> سعر VIP
                    </span>
                  ) : (
                    <span className="flex items-center gap-1">
                      <Lock className="size-3.5" /> مثبّت {PRICE_LOCK_MIN} دقيقة
                    </span>
                  )}
                </div>
              </div>

              {link ? (
                <FamilyDone link={link} text={familyText} copied={copied} setCopied={setCopied} />
              ) : step === 0 ? (
                /* ── Step 1: recipient ── */
                <motion.div key="s0" initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.2 }} className="space-y-4">
                  <div className="grid grid-cols-2 gap-1 rounded-xl bg-surface2 p-1">
                    {[
                      { v: true, t: "إلى حسابي", I: User },
                      { v: false, t: "إلى شخص آخر", I: Users },
                    ].map(({ v, t, I }) => (
                      <button
                        key={t}
                        onClick={() => selectFor(v)}
                        className={`relative flex items-center justify-center gap-2 rounded-lg py-2.5 text-[13.5px] font-bold transition-colors ${forMe === v ? "text-ink" : "text-muted"}`}
                      >
                        {forMe === v && <motion.span layoutId="forseg" className="absolute inset-0 rounded-lg bg-surface shadow-card" transition={{ duration: 0.22 }} />}
                        <I className="relative size-4" />
                        <span className="relative">{t}</span>
                      </button>
                    ))}
                  </div>

                  {visible.length > 0 && (
                    <div className="overflow-hidden rounded-2xl border border-border bg-surface">
                      {visible.map((a, i) => {
                        const on = !editing && picked === a.id;
                        const mm = methods.find((x) => x.id === a.method);
                        const num = Object.entries(a.fields).find(([k]) => !HIDDEN_KEYS.includes(k))?.[1];
                        return (
                          <button
                            key={a.id}
                            onClick={() => {
                              setPicked(a.id);
                              setEditing(false);
                            }}
                            className={`flex w-full items-center gap-3 px-4 py-3.5 text-right transition-colors ${i ? "border-t border-border" : ""} ${on ? "bg-primary/[.05]" : "hover:bg-surface2"}`}
                          >
                            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface2 text-[15px] font-bold text-ink">
                              {(a.fields.name || "؟").trim().charAt(0)}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[14px] font-bold text-ink">{accountTitle(a)}</span>
                              <span className="flex items-center gap-1.5 text-[12px] text-muted">
                                {mm?.label}
                                {num && (
                                  <span className="font-mono" dir="ltr">
                                    {mask(num)}
                                  </span>
                                )}
                                {a.qr && <QrCode className="size-3.5 text-primary" />}
                              </span>
                            </span>
                            <span className={`grid size-5 place-items-center rounded-full border-2 ${on ? "border-primary bg-primary text-white" : "border-border"}`}>
                              {on && <Check className="size-3" strokeWidth={3} />}
                            </span>
                          </button>
                        );
                      })}
                      {!editing && (
                        <button
                          onClick={() => {
                            setEditing(true);
                            setDraft({ method: methods[0]?.id ?? "", fields: forMe && name ? { name } : {} });
                          }}
                          className="flex w-full items-center gap-3 border-t border-border px-4 py-3.5 text-[13.5px] font-bold text-primary hover:bg-surface2"
                        >
                          <span className="grid size-10 place-items-center rounded-full bg-primary/10">
                            <Plus className="size-4" />
                          </span>
                          {forMe ? "إضافة حساب جديد" : "إضافة مستلم جديد"}
                        </button>
                      )}
                    </div>
                  )}

                  {editing && (
                    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-3 rounded-2xl border border-border bg-surface p-4">
                      <input
                        ref={readRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = "";
                          if (f) readFromPhoto(f);
                        }}
                      />
                      <button
                        onClick={() => readRef.current?.click()}
                        disabled={readBusy}
                        className="flex w-full items-center gap-3 rounded-xl bg-gradient-to-l from-primary/[.10] to-primary/[.03] p-3 text-right ring-1 ring-primary/25 active:scale-[.99]"
                      >
                        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary text-white">
                          {readBusy ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
                        </span>
                        <span className="flex-1">
                          <span className="block text-[13px] font-bold text-ink">{readBusy ? "نقرأ البيانات…" : "املأ البيانات من صورة"}</span>
                          <span className="block text-[11px] text-muted">صورة البطاقة، QR، أو لقطة شاشة للحساب</span>
                        </span>
                      </button>
                      <p className="text-[13px] font-bold text-ink">طريقة الاستلام</p>
                      <div className="flex flex-wrap gap-2">
                        {methods.map((x) => (
                          <button
                            key={x.id}
                            onClick={() => setDraft((d) => ({ ...d, method: x.id }))}
                            className={`rounded-lg border px-3.5 py-2 text-[13px] font-semibold transition ${
                              draft.method === x.id ? "border-primary bg-primary/[.07] text-primary" : "border-border text-ink hover:bg-surface2"
                            }`}
                          >
                            {x.label}
                          </button>
                        ))}
                      </div>
                      {methods.find((x) => x.id === draft.method)?.hint && (
                        <p className="text-[12px] text-muted">{methods.find((x) => x.id === draft.method)!.hint}</p>
                      )}
                      {methods
                        .find((x) => x.id === draft.method)
                        ?.fields.map((f) => (
                          <label key={draft.method + f.key} className="block">
                            <span className="mb-1.5 block text-[12px] font-semibold text-muted">
                              {f.label}
                              {draft.qr && f.key !== "name" && <span className="mr-1 font-normal text-subtle">(اختياري مع QR)</span>}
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
                            <div className="flex items-center gap-3 rounded-xl border border-emerald-500/40 bg-emerald-500/5 p-2.5">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={draft.qr} alt="QR" className="size-12 rounded-lg bg-white object-contain" />
                              <span className="flex-1 text-[13px] font-semibold text-ink">تم إرفاق QR</span>
                              <button onClick={() => setDraft((d) => ({ ...d, qr: undefined }))} className="grid size-9 place-items-center rounded-full text-red-500" aria-label="حذف">
                                <Trash2 className="size-4" />
                              </button>
                            </div>
                          ) : (
                            <button
                              onClick={() => fileRef.current?.click()}
                              className="flex w-full items-center gap-3 rounded-xl border border-dashed border-border p-3 text-right hover:bg-surface2"
                            >
                              <span className="grid size-9 place-items-center rounded-lg bg-surface2 text-primary">
                                {qrBusy ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />}
                              </span>
                              <span className="text-[13px] font-semibold text-ink">
                                إرفاق QR أو فاتورة <span className="font-normal text-muted">(اختياري)</span>
                              </span>
                            </button>
                          )}
                        </>
                      )}
                      <label className="flex items-center gap-2.5 pt-1 text-[13px] text-ink">
                        <input type="checkbox" checked={saveIt} onChange={(e) => setSaveIt(e.target.checked)} className="size-4 accent-[#FE5200]" />
                        حفظ الحساب للتحويلات القادمة
                      </label>
                    </motion.div>
                  )}
                </motion.div>
              ) : (
                /* ── Step 2: review & pay ── */
                <motion.div key="s1" initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.2 }} className="space-y-4">
                  <section className="rounded-2xl border border-border bg-surface">
                    <h3 className="px-4 pt-4 text-[13px] font-bold text-ink">تفاصيل التحويل</h3>
                    <dl className="space-y-2.5 p-4 text-[13.5px]">
                      <Row k="المبلغ المرسل" v={`${fmt(props.amountSent)} ${from}`} mono />
                      <Row k="رسوم التحويل" v="مجاناً" tone="text-emerald-600 dark:text-emerald-400" />
                      <Row k="سعر الصرف" v={props.rateLine} mono small />
                      {props.vip && props.vipSaving ? (
                        <Row k="خصم VIP (نصف العمولة)" v={`${fmt(props.vipSaving)} ${props.vipSavingCode}`} mono tone="text-emerald-600 dark:text-emerald-400" />
                      ) : null}
                      <div className="flex items-center justify-between border-t border-border pt-3">
                        <dt className="font-bold text-ink">{forMe ? "تستلم" : "يستلم المستلم"}</dt>
                        <dd className="font-mono text-[18px] font-extrabold text-ink" dir="ltr">
                          {fmt(props.amountReceived)} {to}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between text-[12px] text-muted">
                        <dt className="flex items-center gap-1.5">
                          <Clock className="size-3.5" /> وقت الوصول
                        </dt>
                        <dd>خلال 30 دقيقة من تأكيد الدفع</dd>
                      </div>
                    </dl>
                  </section>

                  {!props.vip && props.onBumpToVip && (props.vipAddLocal ?? 0) > 0 && (
                    <button
                      onClick={props.onBumpToVip}
                      className="flex w-full items-center gap-3 rounded-2xl border border-amber-500/40 bg-gradient-to-l from-amber-500/[.12] to-amber-500/[.03] p-4 text-right active:scale-[.99]"
                    >
                      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-amber-500 text-white">
                        <Crown className="size-5" />
                      </span>
                      <span className="flex-1">
                        <span className="block text-[13.5px] font-bold text-ink">
                          أضف {fmt(Math.ceil(props.vipAddLocal ?? 0))} {from} واحصل على نصف العمولة
                        </span>
                        <span className="block text-[11.5px] text-muted">سعر VIP تلقائي لكل تحويل بقيمة $2,500 أو أكثر</span>
                      </span>
                      <span className="shrink-0 rounded-full bg-amber-500 px-3 py-1.5 text-[11.5px] font-bold text-white">رفع المبلغ</span>
                    </button>
                  )}

                  {m && chosen && (
                    <section className="flex items-center gap-3 rounded-2xl border border-border bg-surface p-4">
                      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface2 text-[15px] font-bold text-ink">
                        {(chosen.fields.name || "؟").charAt(0)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] text-muted">المستلم{forMe ? " · أنت" : ""}</p>
                        <p className="truncate text-[14px] font-bold text-ink">{chosen.fields.name}</p>
                        <p className="truncate text-[12px] text-muted">
                          {m.label}
                          {Object.entries(chosen.fields)
                            .filter(([k]) => !HIDDEN_KEYS.includes(k))
                            .slice(0, 1)
                            .map(([k, v]) => (
                              <span key={k} className="mr-1.5 font-mono" dir="ltr">
                                {mask(v)}
                              </span>
                            ))}
                          {chosen.qr && " · QR"}
                        </p>
                      </div>
                      <button onClick={() => setStep(0)} className="rounded-lg px-2.5 py-1.5 text-[12.5px] font-bold text-primary hover:bg-primary/10">
                        تغيير
                      </button>
                    </section>
                  )}

                  <section className="space-y-2">
                    <h3 className="text-[13px] font-bold text-ink">من سيدفع؟</h3>
                    <div className="grid grid-cols-2 gap-2">
                      {[
                        { v: "me" as const, t: "أنا أدفع الآن", s: "تحويل ثم رفع الإيصال", I: CreditCard },
                        { v: "family" as const, t: "أهلي يدفعون", s: "نرسل لهم رابط دفع", I: Heart },
                      ].map(({ v, t, s, I }) => (
                        <button
                          key={v}
                          onClick={() => setPayer(v)}
                          className={`flex items-start gap-2.5 rounded-xl border p-3 text-right transition ${
                            payer === v ? "border-primary bg-primary/[.05] ring-2 ring-primary/15" : "border-border bg-surface hover:bg-surface2"
                          }`}
                        >
                          <I className={`mt-0.5 size-4 shrink-0 ${payer === v ? "text-primary" : "text-muted"}`} />
                          <span>
                            <span className="block text-[13px] font-bold text-ink">{t}</span>
                            <span className="block text-[11px] text-muted">{s}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  </section>

                  <section className="space-y-2">
                    <h3 className="text-[13px] font-bold text-ink">بياناتك</h3>
                    {!meEdit ? (
                      <div className="flex items-center gap-3 rounded-2xl border border-border bg-surface p-3.5">
                        <span className="grid size-10 place-items-center rounded-full bg-gradient-to-br from-primary to-accent text-[15px] font-bold text-white">
                          {name.trim().charAt(0)}
                        </span>
                        <span className="flex-1">
                          <span className="block text-[14px] font-bold text-ink">{name}</span>
                          <span className="block font-mono text-[12px] text-muted" dir="ltr" style={{ textAlign: "right" }}>
                            {phone}
                          </span>
                        </span>
                        <button onClick={() => setMeEdit(true)} className="grid size-9 place-items-center rounded-full text-muted hover:bg-surface2" aria-label="تعديل">
                          <Pencil className="size-4" />
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-2.5 rounded-2xl border border-border bg-surface p-4">
                        <input className={input} value={name} onChange={(e) => setName(e.target.value)} placeholder="الاسم الكامل" autoComplete="name" />
                        <input
                          className={input + " text-left font-mono"}
                          dir="ltr"
                          inputMode="tel"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="WhatsApp  +60 1x xxx xxxx"
                          autoComplete="tel"
                        />
                      </div>
                    )}
                    {noteOpen ? (
                      <input
                        className={input}
                        autoFocus
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder={payer === "family" ? "رسالة لأهلك (مثال: رسوم الجامعة)" : "ملاحظة (مثال: رسوم الجامعة)"}
                      />
                    ) : (
                      <button onClick={() => setNoteOpen(true)} className="text-[12.5px] font-semibold text-primary">
                        + إضافة ملاحظة
                      </button>
                    )}
                  </section>
                </motion.div>
              )}

              {error && <div className="rounded-xl bg-red-500/10 px-4 py-3 text-[13px] font-semibold text-red-600 dark:text-red-400">{error}</div>}
            </div>
          </div>

          {/* ── Footer ── */}
          {!link && (
            <div className="border-t border-border bg-surface">
              <div className="mx-auto w-full max-w-lg px-4 pb-[max(env(safe-area-inset-bottom),12px)] pt-3">
                <motion.button
                  whileTap={{ scale: 0.98 }}
                  disabled={ctaDisabled}
                  onClick={() => (step === 0 ? setStep(1) : submit())}
                  className="flex h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-primary text-[15.5px] font-bold text-white shadow-[0_10px_24px_-12px_rgba(254,82,0,.8)] transition disabled:opacity-40 disabled:shadow-none"
                >
                  {busy ? (
                    <Loader2 className="size-5 animate-spin" />
                  ) : step === 0 ? (
                    "متابعة"
                  ) : payer === "family" ? (
                    <>
                      <Heart className="size-4" /> إنشاء رابط الدفع
                    </>
                  ) : (
                    <>
                      <Lock className="size-4" /> تأكيد التحويل{firstName && meOk ? `، ${firstName}` : ""}
                    </>
                  )}
                </motion.button>
                {step === 1 && (
                  <p className="mt-2 text-center text-[11px] text-subtle">
                    {payer === "family" ? "يدفع أهلك بعملتهم وتتابع التحويل من «طلباتي»" : "بعد التأكيد تظهر حسابات الدفع — حوّل ثم ارفع الإيصال"}
                  </p>
                )}
              </div>
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Row({ k, v, mono, tone, small }: { k: string; v: string; mono?: boolean; tone?: string; small?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <dt className="text-muted">{k}</dt>
      <dd className={`font-semibold ${tone ?? "text-ink"} ${mono ? "font-mono" : ""} ${small ? "text-[12.5px]" : ""}`} dir={mono ? "ltr" : undefined}>
        {v}
      </dd>
    </div>
  );
}

function FamilyDone({ link, text, copied, setCopied }: { link: string; text: string; copied: boolean; setCopied: (v: boolean) => void }) {
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-4 rounded-2xl border border-border bg-surface p-5 text-center">
      <motion.div
        initial={{ scale: 0.5 }}
        animate={{ scale: 1 }}
        transition={{ type: "spring", stiffness: 260, damping: 16 }}
        className="mx-auto grid size-16 place-items-center rounded-full bg-emerald-500 text-white"
      >
        <Check className="size-8" strokeWidth={3} />
      </motion.div>
      <div>
        <h2 className="text-[19px] font-bold text-ink">رابط الدفع جاهز</h2>
        <p className="mt-1 text-[13px] text-muted">أرسله لأهلك — يدفعون بعملتهم وتتابع التحويل من «طلباتي»</p>
      </div>
      <div className="flex items-center gap-2 rounded-xl border border-border bg-surface2 p-1.5 pr-3">
        <span className="min-w-0 flex-1 truncate text-left font-mono text-[13px] text-ink" dir="ltr">
          {link.replace(/^https?:\/\//, "")}
        </span>
        <button
          onClick={() => navigator.clipboard?.writeText(link).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1500)))}
          className="flex shrink-0 items-center gap-1.5 rounded-lg bg-surface px-3 py-2 text-[12px] font-bold text-ink shadow-card"
        >
          {copied ? <Check className="size-4 text-emerald-500" /> : <Copy className="size-4" />}
          {copied ? "تم النسخ" : "نسخ"}
        </button>
      </div>
      <a href={whatsappLink(text, "")} target="_blank" rel="noopener noreferrer" className="btn-whatsapp flex h-12 w-full rounded-xl text-[15px]">
        <WhatsAppIcon size={19} /> إرسال عبر واتساب
      </a>
      <a href="/me" className="block py-1 text-[13px] font-bold text-primary">
        متابعة من «طلباتي»
      </a>
    </motion.div>
  );
}
