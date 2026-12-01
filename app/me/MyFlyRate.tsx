"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowLeft,
  Check,
  Copy,
  Heart,
  ImagePlus,
  Inbox,
  Loader2,
  Pencil,
  Plus,
  QrCode,
  RefreshCw,
  Repeat2,
  Search,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import CustomerShell from "@/components/CustomerShell";
import WhatsAppIcon from "@/components/WhatsAppIcon";
import { CURRENCIES, type CurrencyCode } from "@/lib/corridors";
import { PAYOUT_METHODS, QR_FRIENDLY, mask } from "@/lib/payout";
import { STATUS_LABEL, isOrderId, type OrderStatus, type PublicOrder, type PublicRequest } from "@/lib/ordersCore";
import { compressImage } from "@/lib/imageCompress";
import { formatRelativeTime } from "@/lib/relativeTime";
import { whatsappLink } from "@/lib/whatsapp";
import {
  CUSTOMER_EVENT,
  accountTitle,
  addOrderId,
  getAccounts,
  getMe,
  getOrderIds,
  getRequestIds,
  removeAccount,
  setRepeat,
  upsertAccount,
  type SavedAccount,
} from "@/lib/customer";

const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const TONE: Record<OrderStatus, string> = {
  awaiting_payment: "bg-amber-500/12 text-amber-600 dark:text-amber-400",
  proof_uploaded: "bg-primary/12 text-primary",
  processing: "bg-sky-500/12 text-sky-600 dark:text-sky-400",
  delivered: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400",
  cancelled: "bg-zinc-500/12 text-muted",
};
const RECEIVE_CURRENCIES = (Object.keys(PAYOUT_METHODS) as CurrencyCode[]).filter((c) => c !== "USD");
type Tab = "orders" | "accounts" | "family";

export default function MyFlyRate() {
  const [tab, setTab] = useState<Tab>("orders");
  const [orders, setOrders] = useState<PublicOrder[] | null>(null);
  const [requests, setRequests] = useState<PublicRequest[]>([]);
  const [accounts, setAccounts] = useState<SavedAccount[]>([]);
  const [name, setName] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    const ids = getOrderIds(), rq = getRequestIds();
    if (!ids.length && !rq.length) {
      setOrders([]);
      setRefreshing(false);
      return;
    }
    try {
      const r = await fetch("/api/orders/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids, requests: rq }),
      });
      const j = await r.json();
      setOrders((j.orders ?? []).sort((a: PublicOrder, b: PublicOrder) => (a.createdAt < b.createdAt ? 1 : -1)));
      setRequests(j.requests ?? []);
    } catch {
      setOrders((o) => o ?? []);
    }
    setRefreshing(false);
  }, []);

  useEffect(() => {
    setName(getMe()?.name?.split(" ")[0] ?? "");
    const sync = () => setAccounts(getAccounts());
    sync();
    load();
    window.addEventListener(CUSTOMER_EVENT, sync);
    const t = setInterval(() => document.visibilityState === "visible" && load(), 20000);
    return () => {
      window.removeEventListener(CUSTOMER_EVENT, sync);
      clearInterval(t);
    };
  }, [load]);

  const active = (orders ?? []).filter((o) => o.status !== "delivered" && o.status !== "cancelled");
  const delivered = (orders ?? []).filter((o) => o.status === "delivered");

  return (
    <CustomerShell
      right={
        <button onClick={load} className="grid h-9 w-9 place-items-center rounded-full bg-surface2 text-muted" aria-label="تحديث">
          <RefreshCw size={16} className={refreshing ? "animate-spin" : ""} />
        </button>
      }
    >
      {/* Greeting */}
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="flex items-end justify-between gap-3">
        <div>
          <p className="text-[13px] text-muted">أهلاً{name ? ` ${name}` : ""} 👋</p>
          <h1 className="text-[28px] font-extrabold leading-tight text-ink">FlyRate حقي</h1>
        </div>
        <a
          href="/#calculator"
          className="flex items-center gap-1.5 rounded-full bg-primary px-4 py-2.5 text-[13px] font-bold text-white shadow-[0_10px_22px_-10px_rgba(254,82,0,.9)]"
        >
          <Plus size={15} /> تحويل جديد
        </a>
      </motion.div>

      {/* Stats */}
      <div className="mt-4 grid grid-cols-3 gap-2">
        {[
          { k: "شغالة هسي", v: active.length },
          { k: "وصلت", v: delivered.length },
          { k: "حسابات محفوظة", v: accounts.length },
        ].map((s, i) => (
          <motion.div
            key={s.k}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.05 * i }}
            className="rounded-2xl border border-border bg-surface p-3"
          >
            <p className="text-[11px] text-subtle">{s.k}</p>
            <p className="font-mono text-[22px] font-bold text-ink">{s.v}</p>
          </motion.div>
        ))}
      </div>

      {/* Tabs */}
      <div className="relative mt-4 grid grid-cols-3 rounded-2xl bg-surface2 p-1">
        {(
          [
            ["orders", "طلباتي"],
            ["accounts", "حساباتي"],
            ["family", "روابط الأهل"],
          ] as [Tab, string][]
        ).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`relative z-10 rounded-xl py-2.5 text-[13px] font-bold ${tab === k ? "text-ink" : "text-muted"}`}>
            {tab === k && <motion.span layoutId="metab" className="absolute inset-0 -z-10 rounded-xl bg-surface shadow-sm" transition={{ duration: 0.25 }} />}
            {l}
          </button>
        ))}
      </div>

      <AnimatePresence mode="wait">
        <motion.div key={tab} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.18 }} className="mt-4">
          {tab === "orders" && <Orders orders={orders} onImported={load} />}
          {tab === "accounts" && <Accounts accounts={accounts} />}
          {tab === "family" && <Family requests={requests} />}
        </motion.div>
      </AnimatePresence>
    </CustomerShell>
  );
}

function Orders({ orders, onImported }: { orders: PublicOrder[] | null; onImported: () => void }) {
  const [code, setCode] = useState("");
  if (!orders)
    return (
      <div className="space-y-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-24 animate-pulse rounded-3xl bg-surface2" />
        ))}
      </div>
    );
  return (
    <div className="space-y-2.5">
      {orders.length === 0 && (
        <div className="flex flex-col items-center gap-2 rounded-3xl border border-dashed border-border py-12 text-center">
          <Inbox className="h-9 w-9 text-subtle" />
          <p className="font-bold text-ink">لسه ما عملت أي تحويل</p>
          <a href="/#calculator" className="mt-2 rounded-full bg-primary px-5 py-2.5 text-[13px] font-bold text-white">
            احسب واطلب
          </a>
        </div>
      )}
      {orders.map((o, i) => {
        const rName = o.recipient.fields.find((f) => f.key === "name")?.value ?? "";
        return (
          <motion.div
            key={o.id}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: Math.min(i, 8) * 0.04 }}
            className="overflow-hidden rounded-3xl border border-border bg-surface"
          >
            <a href={`/t/${o.id}`} className="block p-4">
              <div className="flex items-center justify-between">
                <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${TONE[o.status]}`}>{STATUS_LABEL[o.status]}</span>
                <span className="text-[11px] text-subtle">{formatRelativeTime(o.createdAt)}</span>
              </div>
              <div className="mt-3 flex items-end justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-[14px] font-bold text-ink">لـ {rName}</p>
                  <p className="font-mono text-[12px] text-muted" dir="ltr" style={{ textAlign: "right" }}>
                    {CURRENCIES[o.from].flag} {fmt(o.amountIn)} {o.from}
                  </p>
                </div>
                <p className="font-mono text-[19px] font-extrabold text-ink" dir="ltr">
                  {fmt(o.amountOut)} <span className="text-[12px] text-muted">{o.to}</span> {CURRENCIES[o.to].flag}
                </p>
              </div>
              {o.requestedBy && <p className="mt-2 text-[11px] text-primary">💛 دفعة من الأهل لـ {o.requestedBy}</p>}
            </a>
            <div className="flex border-t border-border text-[12.5px] font-bold">
              <a href={`/t/${o.id}`} className="flex flex-1 items-center justify-center gap-1.5 py-2.5 text-ink">
                تتبع <ArrowLeft size={14} />
              </a>
              {!o.requestId && (
                <button
                  onClick={() => {
                    setRepeat({
                      from: o.from,
                      to: o.to,
                      amount: o.amountIn,
                      recipient: { method: o.recipient.method, fields: Object.fromEntries(o.recipient.fields.map((f) => [f.key, f.value])) },
                    });
                    location.href = "/#calculator";
                  }}
                  className="flex flex-1 items-center justify-center gap-1.5 border-r border-border py-2.5 text-primary"
                >
                  <Repeat2 size={15} /> كرر الطلب
                </button>
              )}
            </div>
          </motion.div>
        );
      })}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          const c = code.trim().toUpperCase().replace(/^#/, "");
          if (isOrderId(c)) {
            addOrderId(c);
            setCode("");
            onImported();
          }
        }}
        className="mt-4 flex items-center gap-2 rounded-2xl bg-surface2 p-1.5 pr-3"
      >
        <Search size={16} className="text-subtle" />
        <input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="عندك رقم طلب؟ FR…"
          dir="ltr"
          className="min-w-0 flex-1 bg-transparent py-2 text-right font-mono text-[16px] text-ink outline-none placeholder:font-sans placeholder:text-subtle"
        />
        <button className="rounded-xl bg-surface px-3 py-2 text-[12px] font-bold text-ink">إضافة</button>
      </form>
    </div>
  );
}

function Accounts({ accounts }: { accounts: SavedAccount[] }) {
  const [edit, setEdit] = useState<Partial<SavedAccount> | null>(null);
  return (
    <div className="space-y-2.5">
      {accounts.length === 0 && !edit && (
        <div className="flex flex-col items-center gap-2 rounded-3xl border border-dashed border-border py-10 text-center">
          <Wallet className="h-9 w-9 text-subtle" />
          <p className="font-bold text-ink">احفظ حسابك مرة وحدة</p>
          <p className="max-w-xs text-[12px] text-muted">وبعدها أي تحويل ليك أو لأهلك بيكون بضغطة</p>
        </div>
      )}
      {accounts.map((a) => {
        const m = PAYOUT_METHODS[a.to]?.find((x) => x.id === a.method);
        const num = Object.entries(a.fields).find(([k]) => !["name", "bank", "network", "university"].includes(k))?.[1];
        return (
          <motion.div layout key={a.id} className={`flex items-center gap-3 rounded-3xl border p-3.5 ${a.mine ? "border-primary/40 bg-primary/[.04]" : "border-border bg-surface"}`}>
            {a.qr ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={a.qr} alt="QR" className="h-12 w-12 rounded-xl bg-white object-contain ring-1 ring-border" />
            ) : (
              <span className="grid h-12 w-12 place-items-center rounded-xl bg-surface2 text-[18px] font-extrabold text-primary">{(a.fields.name || "؟").charAt(0)}</span>
            )}
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 truncate text-[14px] font-bold text-ink">
                {accountTitle(a)}
                {a.mine && <span className="rounded-full bg-primary px-1.5 py-0.5 text-[9.5px] text-white">انت</span>}
              </p>
              <p className="truncate text-[12px] text-muted">
                {CURRENCIES[a.to]?.flag} {m?.label} {num && <span className="font-mono" dir="ltr">{mask(num)}</span>}
              </p>
            </div>
            <button onClick={() => setEdit(a)} className="grid h-9 w-9 place-items-center rounded-full bg-surface2 text-muted" aria-label="تعديل">
              <Pencil size={15} />
            </button>
          </motion.div>
        );
      })}
      {edit ? (
        <AccountForm initial={edit} onDone={() => setEdit(null)} />
      ) : (
        <button
          onClick={() => setEdit({ to: "MYR", mine: accounts.every((a) => !a.mine), fields: { name: getMe()?.name ?? "" } })}
          className="flex w-full items-center justify-center gap-2 rounded-3xl border border-dashed border-border py-4 text-[14px] font-bold text-ink"
        >
          <Plus size={17} className="text-primary" /> أضف حساب
        </button>
      )}
    </div>
  );
}

function AccountForm({ initial, onDone }: { initial: Partial<SavedAccount>; onDone: () => void }) {
  const [to, setTo] = useState<CurrencyCode>(initial.to ?? "MYR");
  const methods = PAYOUT_METHODS[to] ?? [];
  const [method, setMethod] = useState(initial.method ?? methods[0]?.id ?? "");
  const [fields, setFields] = useState<Record<string, string>>(initial.fields ?? {});
  const [qr, setQr] = useState<string | undefined>(initial.qr);
  const [mine, setMine] = useState(!!initial.mine);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const m = methods.find((x) => x.id === method) ?? methods[0];
  const ok = !!m && m.fields.every((f) => (fields[f.key] ?? "").trim() || (qr && f.key !== "name"));
  const input = "w-full rounded-2xl border border-border bg-surface px-4 py-3 text-[16px] text-ink outline-none focus:border-primary placeholder:text-subtle";

  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-3 rounded-3xl border border-primary/40 bg-surface p-4">
      <div className="flex items-center justify-between">
        <p className="text-[15px] font-extrabold text-ink">{initial.id ? "تعديل الحساب" : "حساب جديد"}</p>
        <button onClick={onDone} className="grid h-8 w-8 place-items-center rounded-full bg-surface2 text-muted">
          <X size={16} />
        </button>
      </div>
      <div className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4">
        {RECEIVE_CURRENCIES.map((c) => (
          <button
            key={c}
            onClick={() => {
              setTo(c);
              setMethod(PAYOUT_METHODS[c][0]?.id ?? "");
            }}
            className={`shrink-0 rounded-full px-3 py-1.5 text-[12px] font-bold ${to === c ? "bg-ink text-bg" : "bg-surface2 text-muted"}`}
          >
            {CURRENCIES[c].flag} {c}
          </button>
        ))}
      </div>
      {methods.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          {methods.map((x) => (
            <button
              key={x.id}
              onClick={() => setMethod(x.id)}
              className={`rounded-full px-3.5 py-2 text-[12.5px] font-bold ${method === x.id ? "bg-primary text-white" : "bg-surface2 text-muted"}`}
            >
              {x.label}
            </button>
          ))}
        </div>
      )}
      {m?.fields.map((f) => (
        <input
          key={method + f.key}
          className={input + (f.ltr ? " text-left font-mono" : "")}
          dir={f.ltr ? "ltr" : "rtl"}
          inputMode={f.inputMode}
          placeholder={f.label}
          value={fields[f.key] ?? ""}
          onChange={(e) => setFields((p) => ({ ...p, [f.key]: e.target.value }))}
        />
      ))}
      {m && QR_FRIENDLY.has(m.id) && (
        <>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              setBusy(true);
              try {
                setQr(await compressImage(f, 900));
              } catch {}
              setBusy(false);
            }}
          />
          {qr ? (
            <div className="flex items-center gap-3 rounded-2xl bg-emerald-500/5 p-2 ring-1 ring-emerald-500/30">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={qr} alt="QR" className="h-14 w-14 rounded-xl bg-white object-contain" />
              <span className="flex-1 text-[13px] font-bold text-ink">QR محفوظ ✓</span>
              <button onClick={() => setQr(undefined)} className="p-2 text-red-500">
                <Trash2 size={16} />
              </button>
            </div>
          ) : (
            <button onClick={() => fileRef.current?.click()} className="flex w-full items-center gap-2 rounded-2xl border border-dashed border-border p-3 text-[13px] font-bold text-muted">
              {busy ? <Loader2 size={18} className="animate-spin" /> : <QrCode size={18} className="text-primary" />} ارفع QR الحساب (DuitNow / بنكك…)
              <ImagePlus size={16} className="mr-auto" />
            </button>
          )}
        </>
      )}
      <label className="flex items-center gap-2.5 text-[13px] text-ink">
        <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} className="h-4 w-4 accent-[#FE5200]" />
        ده حسابي أنا
      </label>
      <div className="flex gap-2">
        {initial.id && (
          <button
            onClick={() => {
              removeAccount(initial.id!);
              onDone();
            }}
            className="grid h-12 w-12 place-items-center rounded-2xl bg-red-500/10 text-red-500"
            aria-label="حذف"
          >
            <Trash2 size={17} />
          </button>
        )}
        <button
          disabled={!ok}
          onClick={() => {
            upsertAccount({ id: initial.id, to, method: m!.id, fields, qr, mine });
            onDone();
          }}
          className="h-12 flex-1 rounded-2xl bg-primary text-[14px] font-extrabold text-white disabled:opacity-40"
        >
          حفظ
        </button>
      </div>
    </motion.div>
  );
}

function Family({ requests }: { requests: PublicRequest[] }) {
  const [copied, setCopied] = useState<string | null>(null);
  return (
    <div className="space-y-2.5">
      <a href="/#calculator" className="flex items-center gap-3 rounded-3xl bg-gradient-to-l from-emerald-500 to-teal-500 p-4 text-white shadow-[0_14px_30px_-16px_rgba(16,185,129,.9)]">
        <span className="grid h-11 w-11 place-items-center rounded-2xl bg-white/20">
          <Heart size={20} fill="currentColor" />
        </span>
        <span className="flex-1">
          <span className="block text-[15px] font-extrabold">اطلب من أهلك</span>
          <span className="block text-[12px] text-white/85">احسب المبلغ ← اطلب الآن ← «أهلي بيدفعوا»</span>
        </span>
        <ArrowLeft size={18} />
      </a>
      {requests.length === 0 && <p className="py-6 text-center text-[13px] text-muted">لسه ما أرسلت أي رابط</p>}
      {requests.map((r) => {
        const link = `${typeof location !== "undefined" ? location.origin : ""}/r/${r.id}`;
        const paid = !!r.orderId && r.orderStatus !== "cancelled";
        return (
          <div key={r.id} className="rounded-3xl border border-border bg-surface p-4">
            <div className="flex items-center justify-between">
              <span
                className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                  paid ? TONE[r.orderStatus ?? "processing"] : "bg-amber-500/12 text-amber-600 dark:text-amber-400"
                }`}
              >
                {paid ? STATUS_LABEL[r.orderStatus!] : "بانتظار أهلك"}
              </span>
              <span className="text-[11px] text-subtle">{formatRelativeTime(r.createdAt)}</span>
            </div>
            <p className="mt-2 font-mono text-[20px] font-extrabold text-ink" dir="ltr" style={{ textAlign: "right" }}>
              {fmt(r.amountOut)} {r.to} {CURRENCIES[r.to].flag}
            </p>
            {r.message && <p className="text-[12px] text-muted">“{r.message}”</p>}
            <div className="mt-3 flex gap-2">
              {paid ? (
                <a href={`/t/${r.orderId}`} className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-surface2 text-[13px] font-bold text-ink">
                  تتبع التحويل <ArrowLeft size={14} />
                </a>
              ) : (
                <>
                  <a
                    href={whatsappLink(`السلام عليكم 💛\nمحتاج ${fmt(r.amountOut)} ${r.to}${r.message ? ` — ${r.message}` : ""}.\nادفعوا من هنا:\n${link}`, "")}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-whatsapp h-10 flex-1 rounded-xl text-[13px]"
                  >
                    <WhatsAppIcon size={16} /> أرسل تاني
                  </a>
                  <button
                    onClick={() => navigator.clipboard?.writeText(link).then(() => (setCopied(r.id), setTimeout(() => setCopied(null), 1400)))}
                    className="flex h-10 items-center gap-1.5 rounded-xl bg-surface2 px-4 text-[13px] font-bold text-ink"
                  >
                    {copied === r.id ? <Check size={15} className="text-emerald-500" /> : <Copy size={15} />}
                  </button>
                </>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
