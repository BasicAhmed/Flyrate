"use client";

import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Bell, BellOff, BellRing, Loader2, Share, SquarePlus } from "lucide-react";
import { disablePush, enablePush, getPushState, iosDevice, sendTestPush, type PushState } from "@/lib/pushClient";

/** On/off switch for phone notifications, with Add-to-Home-Screen help on iPhone. */
export default function PushCard({ onError }: { onError: (m: string) => void }) {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    getPushState().then(setState).catch(() => setState("unsupported"));
  }, []);

  if (!state) return null;

  async function run(fn: () => Promise<PushState | unknown>) {
    setBusy(true);
    try {
      const r = await fn();
      if (typeof r === "string") setState(r as PushState);
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  }

  if (state === "on")
    return (
      <div className="card flex items-center gap-3 p-3">
        <span className="relative grid h-9 w-9 place-items-center rounded-xl bg-emerald-500/12 text-emerald-500">
          <BellRing size={17} />
        </span>
        <span className="flex-1 text-right">
          <span className="block text-[13px] font-bold text-ink">إشعارات الجوال شغالة</span>
          <span className="block text-[11px] text-muted">بتجيك حتى لو الموقع مقفول</span>
        </span>
        <button
          onClick={() => run(async () => { await sendTestPush(); setSent(true); setTimeout(() => setSent(false), 2000); })}
          className="rounded-full bg-surface2 px-3 py-1.5 text-[11px] font-bold text-ink"
        >
          {sent ? "اترسلت ✓" : "تجربة"}
        </button>
        <button onClick={() => run(disablePush)} aria-label="إيقاف" className="grid h-8 w-8 place-items-center rounded-full text-subtle">
          <BellOff size={15} />
        </button>
      </div>
    );

  if (state === "ios-install")
    return (
      <div className="card space-y-3 p-4">
        <div className="flex items-center gap-3">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-primary/10 text-primary">
            <Bell size={17} />
          </span>
          <div>
            <p className="text-[13px] font-bold text-ink">عشان تجيك الإشعارات في الآيفون</p>
            <p className="text-[11px] text-muted">مرة واحدة بس — ضيف لوحة التحكم للشاشة الرئيسية</p>
          </div>
        </div>
        <ol className="space-y-2 text-[12.5px] text-ink">
          <li className="flex items-center gap-2 rounded-xl bg-surface2 px-3 py-2">
            <span className="font-mono text-primary">1</span> افتح الصفحة دي في <b>Safari</b> واضغط <Share size={15} className="inline text-sky-500" /> (مشاركة)
          </li>
          <li className="flex items-center gap-2 rounded-xl bg-surface2 px-3 py-2">
            <span className="font-mono text-primary">2</span> اختار <b>إضافة إلى الشاشة الرئيسية</b> <SquarePlus size={15} className="inline" />
          </li>
          <li className="flex items-center gap-2 rounded-xl bg-surface2 px-3 py-2">
            <span className="font-mono text-primary">3</span> افتح FlyRate من الأيقونة الجديدة واضغط «فعّل الإشعارات»
          </li>
        </ol>
      </div>
    );

  if (state === "unsupported") return null;

  return (
    <AnimatePresence>
      <motion.button
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        onClick={() => state === "off" && run(enablePush)}
        disabled={busy || state === "blocked"}
        className="card relative flex w-full items-center gap-3 overflow-hidden p-3 text-right ring-2 ring-primary/50"
      >
        <span className="relative grid h-10 w-10 place-items-center rounded-xl bg-primary text-white">
          {state !== "blocked" && <span className="absolute inset-0 animate-ping2 rounded-xl bg-primary/50" />}
          {busy ? <Loader2 size={18} className="relative animate-spin" /> : <Bell size={18} className="relative" />}
        </span>
        <span className="flex-1">
          <span className="block text-[13.5px] font-bold text-ink">
            {state === "blocked" ? "الإشعارات مقفولة في المتصفح" : "فعّل إشعارات الجوال"}
          </span>
          <span className="block text-[11px] text-muted">
            {state === "blocked"
              ? iosDevice()
                ? "الإعدادات ← الإشعارات ← FlyRate ← سماح"
                : "اضغط القفل 🔒 جنب الرابط ← الإشعارات ← سماح"
              : "أي طلب أو إيصال جديد يوصلك فوراً، حتى لو الجوال مقفول"}
          </span>
        </span>
      </motion.button>
    </AnimatePresence>
  );
}
