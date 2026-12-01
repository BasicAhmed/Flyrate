"use client";

import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Brain, ChevronDown, Loader2, RefreshCw } from "lucide-react";
import { auth } from "@/lib/firebase";
import { CURRENCIES, type CurrencyCode } from "@/lib/corridors";
import { DEFAULT_SMART, monthPhase, type SmartConfig, type SmartResult } from "@/lib/smartPricing";
import { formatRelativeTime } from "@/lib/relativeTime";

type Flows = Record<string, SmartResult & { base: number }>;
interface State {
  config: SmartConfig;
  flows: Flows;
  lastRunAt: string | null;
  autoCancelled: number;
}

async function call(body?: object): Promise<State> {
  const token = await auth?.currentUser?.getIdToken();
  if (!token) throw new Error("سجّل الدخول مرة تانية");
  const r = await fetch("/api/admin/smart-pricing", {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j) throw new Error(j?.error || `HTTP ${r.status}`);
  return j;
}

const PHASE = {
  peak: { t: "بداية/نهاية الشهر — الطلب عالي", e: "🔥" },
  normal: { t: "أيام عادية", e: "🌤️" },
  quiet: { t: "نص الشهر — الطلب هادي", e: "🌙" },
};

/** Admin: turn smart pricing on/off, tune it, and see what it's doing per flow. */
export default function SmartPricingCard({ authReady, onError, onChanged }: { authReady: boolean; onError: (m: string) => void; onChanged?: () => void }) {
  const [s, setS] = useState<State | null>(null);
  const [cfg, setCfg] = useState<SmartConfig>(DEFAULT_SMART);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!authReady) return;
    call()
      .then((x) => {
        setS(x);
        setCfg(x.config);
      })
      .catch(() => {});
  }, [authReady]);

  async function save(next: SmartConfig) {
    setBusy(true);
    try {
      const x = await call({ config: next });
      setS(x);
      setCfg(x.config);
      onChanged?.();
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  }

  const ph = PHASE[monthPhase().phase];
  const moved = Object.entries(s?.flows ?? {})
    .filter(([, f]) => f.adj !== 0)
    .sort((a, b) => Math.abs(b[1].adj) - Math.abs(a[1].adj));
  const num = (k: keyof SmartConfig, label: string, step = 0.1) => (
    <label className="flex items-center justify-between gap-3 py-1.5 text-[13px]">
      <span className="text-muted">{label}</span>
      <input
        type="number"
        inputMode="decimal"
        step={step}
        value={cfg[k] as number}
        onChange={(e) => setCfg((c) => ({ ...c, [k]: Number(e.target.value) }))}
        className="w-20 rounded-lg border border-border bg-surface2 px-2 py-1.5 text-center font-mono text-[16px] text-ink"
      />
    </label>
  );

  return (
    <div className="card overflow-hidden p-0">
      <div className="flex items-center gap-3 p-4">
        <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${cfg.enabled ? "bg-gradient-to-br from-primary to-[#ff9a3d] text-white" : "bg-surface2 text-muted"}`}>
          <Brain size={19} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-bold text-ink">التسعير الذكي</p>
          <p className="truncate text-[11px] text-muted">
            {ph.e} {ph.t}
          </p>
        </div>
        <button
          onClick={() => save({ ...cfg, enabled: !cfg.enabled })}
          disabled={busy || !s}
          className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${cfg.enabled ? "bg-primary" : "bg-border"}`}
          aria-label="تشغيل التسعير الذكي"
        >
          <motion.span layout className={`absolute top-0.5 size-6 rounded-full bg-white shadow ${cfg.enabled ? "right-0.5" : "left-0.5"}`} />
        </button>
      </div>

      {cfg.enabled && (
        <div className="border-t border-border px-4 py-3">
          {moved.length === 0 ? (
            <p className="text-[12px] text-muted">كل المسارات على هامشك العادي حالياً.</p>
          ) : (
            <ul className="space-y-2">
              {moved.slice(0, 8).map(([flow, f]) => {
                const [a, b] = flow.split(">") as [CurrencyCode, CurrencyCode];
                return (
                  <li key={flow} className="rounded-xl bg-surface2 px-3 py-2">
                    <div className="flex items-center justify-between text-[12.5px]">
                      <span className="font-mono font-semibold text-ink" dir="ltr">
                        {CURRENCIES[a]?.flag} {a} → {b} {CURRENCIES[b]?.flag}
                      </span>
                      <span className="font-mono" dir="ltr">
                        <span className="text-subtle">{f.base}%</span> →{" "}
                        <b className={f.adj > 0 ? "text-emerald-500" : "text-sky-500"}>{f.margin}%</b>
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-muted">{f.why.join(" · ")}</p>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="mt-2 flex items-center justify-between text-[11px] text-subtle">
            <span>
              {s?.lastRunAt ? `اتحسب ${formatRelativeTime(s.lastRunAt)}` : ""}
              {s?.autoCancelled ? ` · اتلغى ${s.autoCancelled} طلب ما اتدفع` : ""}
            </span>
            <button onClick={() => save(cfg)} disabled={busy} className="flex items-center gap-1 font-bold text-primary">
              {busy ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />} احسب هسي
            </button>
          </div>
        </div>
      )}

      <button onClick={() => setOpen((v) => !v)} className="flex w-full items-center justify-between border-t border-border px-4 py-3 text-[13px] font-semibold text-ink">
        كيف بيشتغل؟ والإعدادات
        <ChevronDown size={16} className={`text-subtle transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0 }} animate={{ height: "auto" }} exit={{ height: 0 }} className="overflow-hidden">
            <div className="space-y-3 px-4 pb-4">
              <p className="text-[12px] leading-relaxed text-muted">
                بيعدّل هامش كل مسار فوق الهامش اللي انت محدده — تلقائياً كل ما الأسعار تتحدث:
                <br />🔥 <b>بداية ونهاية الشهر</b> (الطلاب محتاجين قروش) يرفع شوية.
                <br />🌙 <b>نص الشهر</b> ينزّل شوية عشان يجذب طلبات أكتر.
                <br />📈 <b>الطلب</b>: لو مسار طلباته أكتر من العادي يرفع، ولو أقل ينزّل.
                <br />⚡ <b>التقلب</b>: لو السعر بيتحرك كتير يضيف هامش أمان عشان تثبيت الـ30 دقيقة ما يخسّرك.
                <br />وما بيطلع أبداً برّا الحد الأدنى والأعلى.
              </p>
              <div className="divide-y divide-border rounded-xl border border-border px-3">
                {num("peakBoost", "زيادة أيام الذروة (%)")}
                {num("quietCut", "تخفيض نص الشهر (%)")}
                {num("demandMax", "أقصى تعديل للطلب (%)")}
                {num("volMax", "أقصى هامش أمان للتقلب (%)")}
                {num("minMargin", "الحد الأدنى للهامش (%)")}
                {num("maxMargin", "الحد الأعلى للهامش (%)")}
              </div>
              <div className="flex gap-4 text-[13px] text-ink">
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={cfg.demand} onChange={(e) => setCfg((c) => ({ ...c, demand: e.target.checked }))} className="accent-[#FE5200]" />
                  حسب الطلب
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={cfg.volatility} onChange={(e) => setCfg((c) => ({ ...c, volatility: e.target.checked }))} className="accent-[#FE5200]" />
                  حسب التقلب
                </label>
              </div>
              <button onClick={() => save(cfg)} disabled={busy} className="btn-primary h-11 w-full text-[13px]">
                {busy ? <Loader2 size={15} className="animate-spin" /> : "حفظ وتطبيق"}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
