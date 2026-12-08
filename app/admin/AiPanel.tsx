"use client";

import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Bot, Camera, Check, Loader2, RefreshCw, Sparkles, Sun, TrendingDown, TrendingUp, Wand2 } from "lucide-react";
import { CURRENCIES, type CurrencyCode } from "@/lib/corridors";
import { aiAction, aiState, type AiState } from "@/lib/ordersAdmin";
import { compressImage } from "@/lib/imageCompress";
import { formatRelativeTime } from "@/lib/relativeTime";

const flag = (c: string) => CURRENCIES[c as CurrencyCode]?.flag ?? "";
const FlowLabel = ({ flow }: { flow: string }) => {
  const [a, b] = flow.split(">");
  return (
    <span className="font-mono text-[12.5px] font-semibold text-ink" dir="ltr">
      {flag(a)} {a} → {b} {flag(b)}
    </span>
  );
};

/** Admin "AI" screen: morning brief, pricing autopilot, competitor reader, usage. */
export default function AiPanel({ authReady, onError }: { authReady: boolean; onError: (m: string) => void }) {
  const [s, setS] = useState<AiState | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [pick, setPick] = useState<Set<string>>(new Set());
  const [compNote, setCompNote] = useState("");
  const [lastRead, setLastRead] = useState<AiState["competitors"] | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const refresh = () =>
    aiState()
      .then((x) => {
        setS(x);
        setPick(new Set((x.pricing.last?.suggestions ?? []).filter((g) => !g.applied && g.confidence !== "low").map((g) => g.flow)));
      })
      .catch((e) => onError(e.message));
  useEffect(() => {
    if (authReady) refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady]);

  async function run<T>(key: string, fn: () => Promise<T>) {
    setBusy(key);
    try {
      await fn();
      await refresh();
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    }
    setBusy(null);
  }

  if (!s)
    return (
      <div className="space-y-3">
        {[120, 200, 160].map((h, i) => (
          <div key={i} className="card animate-pulse" style={{ height: h }} />
        ))}
      </div>
    );

  if (!s.enabled)
    return (
      <div className="card space-y-2 p-5">
        <p className="flex items-center gap-2 text-[15px] font-bold text-ink">
          <Bot size={18} className="text-primary" /> الذكاء الاصطناعي غير مفعّل
        </p>
        <p className="text-[13px] leading-relaxed text-muted">
          أضف مفتاح Claude API في Vercel باسم <b className="font-mono">ANTHROPIC_API_KEY</b> ثم أعد النشر. بعدها تشتغل: فحص الإيصالات، الملء من صورة، ملخص الصباح، التسعير الذكي، وقراءة أسعار المنافسين.
        </p>
      </div>
    );

  const sug = s.pricing.last?.suggestions ?? [];
  const pct = s.usage.cap ? Math.min(100, (s.usage.used / s.usage.cap) * 100) : 0;

  return (
    <div className="space-y-3">
      {/* Morning brief */}
      <div className="card overflow-hidden p-0">
        <div className="flex items-center justify-between bg-gradient-to-l from-amber-500/15 to-transparent px-4 py-3">
          <p className="flex items-center gap-2 text-[14px] font-bold text-ink">
            <Sun size={17} className="text-amber-500" /> ملخص الصباح
          </p>
          <button onClick={() => run("brief", () => aiAction({ action: "brief.run" }))} disabled={!!busy} className="flex items-center gap-1 text-[12px] font-bold text-primary">
            {busy === "brief" ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} تحديث
          </button>
        </div>
        {s.brief ? (
          <div className="space-y-2.5 px-4 pb-4 pt-2">
            <p className="text-[15px] font-bold leading-snug text-ink">{s.brief.headline}</p>
            <ul className="space-y-1.5 text-[13px] text-ink">
              {s.brief.bullets.map((b, i) => (
                <li key={i} className="flex gap-2">
                  <span className="mt-2 size-1.5 shrink-0 rounded-full bg-subtle" />
                  {b}
                </li>
              ))}
            </ul>
            {s.brief.actions.length > 0 && (
              <div className="rounded-xl bg-primary/[.06] p-3">
                <p className="mb-1 text-[11.5px] font-bold text-primary">اليوم:</p>
                {s.brief.actions.map((a, i) => (
                  <p key={i} className="text-[13px] text-ink">
                    {i + 1}. {a}
                  </p>
                ))}
              </div>
            )}
            <p className="text-[11px] text-subtle">{formatRelativeTime(s.brief.at)} · يصلك تلقائياً كل صباح 8:00</p>
          </div>
        ) : (
          <p className="px-4 pb-4 pt-2 text-[13px] text-muted">يصلك كل صباح على الجوال. اضغط «تحديث» لتجربته الآن.</p>
        )}
      </div>

      {/* Pricing autopilot */}
      <div className="card overflow-hidden p-0">
        <div className="flex items-center justify-between px-4 pt-4">
          <p className="flex items-center gap-2 text-[14px] font-bold text-ink">
            <Wand2 size={17} className="text-primary" /> التسعير بالذكاء الاصطناعي
          </p>
          <button onClick={() => run("pricing", () => aiAction({ action: "pricing.run" }))} disabled={!!busy} className="flex items-center gap-1 text-[12px] font-bold text-primary">
            {busy === "pricing" ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />} حلّل الآن
          </button>
        </div>
        <div className="flex items-center justify-between gap-3 px-4 pb-3 pt-3">
          <div>
            <p className="text-[13px] font-semibold text-ink">طيار آلي</p>
            <p className="text-[11px] text-muted">يطبّق الاقتراحات كل صباح (±{s.pricing.maxStep}% كحد أقصى لكل مسار)</p>
          </div>
          <button
            onClick={() => run("auto", () => aiAction({ action: "pricing.settings", autopilot: !s.pricing.autopilot, maxStep: s.pricing.maxStep }))}
            className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${s.pricing.autopilot ? "bg-primary" : "bg-border"}`}
            aria-label="طيار آلي"
          >
            <motion.span layout className={`absolute top-0.5 size-6 rounded-full bg-white shadow ${s.pricing.autopilot ? "right-0.5" : "left-0.5"}`} />
          </button>
        </div>
        {s.pricing.last && (
          <div className="border-t border-border px-4 py-3">
            <p className="text-[12.5px] leading-relaxed text-muted">{s.pricing.last.summary}</p>
            {sug.length === 0 ? (
              <p className="mt-2 text-[12.5px] text-ink">لا تغييرات مقترحة — هوامشك مناسبة الآن.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {sug.map((g) => {
                  const up = g.suggested > g.current;
                  const on = pick.has(g.flow);
                  return (
                    <li key={g.flow}>
                      <button
                        disabled={g.applied}
                        onClick={() => setPick((p) => (p.has(g.flow) ? (p.delete(g.flow), new Set(p)) : new Set(p.add(g.flow))))}
                        className={`flex w-full items-start gap-2.5 rounded-xl p-2.5 text-right ring-1 transition ${
                          g.applied ? "bg-emerald-500/[.06] ring-emerald-500/30" : on ? "bg-primary/[.05] ring-primary/40" : "bg-surface2 ring-transparent"
                        }`}
                      >
                        <span
                          className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border-2 ${
                            g.applied ? "border-emerald-500 bg-emerald-500 text-white" : on ? "border-primary bg-primary text-white" : "border-border"
                          }`}
                        >
                          {(on || g.applied) && <Check size={12} strokeWidth={3} />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center justify-between gap-2">
                            <FlowLabel flow={g.flow} />
                            <span className="flex items-center gap-1 font-mono text-[12.5px]" dir="ltr">
                              <span className="text-subtle">{g.current}%</span>→
                              <b className={up ? "text-emerald-600" : "text-sky-600"}>{g.suggested}%</b>
                              {up ? <TrendingUp size={13} className="text-emerald-600" /> : <TrendingDown size={13} className="text-sky-600" />}
                            </span>
                          </span>
                          <span className="mt-0.5 block text-[11.5px] text-muted">
                            {g.reason}
                            {g.confidence === "low" && " · ثقة منخفضة"}
                            {g.applied && " · ✓ مطبّق"}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {sug.some((g) => !g.applied) && (
              <button
                onClick={() => run("apply", () => aiAction({ action: "pricing.apply", flows: Array.from(pick) }))}
                disabled={!pick.size || !!busy}
                className="btn-primary mt-3 h-11 w-full text-[13px] disabled:opacity-40"
              >
                {busy === "apply" ? <Loader2 size={15} className="animate-spin" /> : `تطبيق ${pick.size} تغيير`}
              </button>
            )}
            <p className="mt-2 text-[11px] text-subtle">
              {formatRelativeTime(s.pricing.last.at)}
              {s.pricing.last.auto ? " · طُبّق تلقائياً" : ""}
            </p>
          </div>
        )}
      </div>

      {/* Competitor reader */}
      <div className="card space-y-3 p-4">
        <p className="flex items-center gap-2 text-[14px] font-bold text-ink">
          <Camera size={17} className="text-primary" /> أسعار المنافسين
        </p>
        <p className="text-[12px] text-muted">ارفع لقطة شاشة لإعلان منافس من قروب واتساب — نقرأ الأسعار ونقارنها بأسعارك، وتدخل في تحليل التسعير.</p>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={async (e) => {
            const files = Array.from(e.target.files ?? []).slice(0, 4);
            e.target.value = "";
            if (!files.length) return;
            await run("comp", async () => {
              const images = await Promise.all(files.map((f) => compressImage(f, 1600)));
              const r = await aiAction<{ table: AiState["competitors"]; entries: AiState["competitors"] }>({ action: "competitors.read", images, note: compNote || undefined });
              setLastRead(r.entries);
            });
          }}
        />
        <input
          value={compNote}
          onChange={(e) => setCompNote(e.target.value)}
          placeholder="ملاحظة اختيارية (مثال: هذا سعر شراء الرينقت)"
          className="w-full rounded-xl border border-border bg-surface2 px-3 py-2.5 text-[16px] text-ink outline-none focus:border-primary"
        />
        <button onClick={() => fileRef.current?.click()} disabled={!!busy} className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-ink text-[13px] font-bold text-bg">
          {busy === "comp" ? <Loader2 size={15} className="animate-spin" /> : <Camera size={15} />} رفع لقطة شاشة
        </button>
        {lastRead && <p className="text-[12px] font-semibold text-emerald-600">قرأنا {lastRead.length} سعر من الصورة ✓</p>}
        {s.competitors.length > 0 && (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {s.competitors.slice(0, 12).map((c) => (
              <li key={c.flow} className="flex items-center justify-between gap-2 px-3 py-2.5">
                <div className="min-w-0">
                  <FlowLabel flow={c.flow} />
                  <p className="truncate text-[11px] text-muted">
                    {c.source} · {formatRelativeTime(c.at)}
                  </p>
                </div>
                <div className="text-left">
                  <p className="font-mono text-[12px] text-ink" dir="ltr">
                    {c.rate} <span className="text-subtle">vs</span> {c.ours ?? "—"}
                  </p>
                  {c.diffPct !== null && (
                    <p className={`text-[11px] font-bold ${c.diffPct >= 0 ? "text-emerald-600" : "text-red-500"}`}>
                      {c.diffPct >= 0 ? `أفضل منهم ${c.diffPct}%` : `أغلى منهم ${Math.abs(c.diffPct)}%`}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Usage */}
      <div className="card p-4">
        <div className="flex items-center justify-between text-[13px]">
          <span className="font-bold text-ink">استخدام هذا الشهر</span>
          <span className="font-mono text-muted" dir="ltr">
            {s.usage.used} / {s.usage.cap}
          </span>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface2">
          <div className={`h-full rounded-full ${pct > 85 ? "bg-red-500" : "bg-primary"}`} style={{ width: `${pct}%` }} />
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] text-muted">
          {Object.entries(s.usage.byFeature).map(([k, v]) => (
            <span key={k} className="rounded-full bg-surface2 px-2 py-0.5">
              {{ receipt: "إيصالات", account: "ملء من صورة", pricing: "تسعير", competitors: "منافسين", brief: "ملخص", reply: "رسائل" }[k] ?? k}: {v}
            </span>
          ))}
        </div>
        <button
          onClick={() => {
            const v = prompt("الحد الشهري لعدد طلبات الذكاء الاصطناعي", String(s.usage.cap));
            if (v !== null) run("cap", () => aiAction({ action: "usage.cap", cap: Number(v) }));
          }}
          className="mt-2 text-[12px] font-bold text-primary"
        >
          تغيير الحد
        </button>
      </div>
    </div>
  );
}
