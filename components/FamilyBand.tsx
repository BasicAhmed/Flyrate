"use client";

import { motion } from "framer-motion";
import { ArrowLeft, Check, Heart, Lock } from "lucide-react";
import Reveal from "./Reveal";

/** Shows the "your family pays through a link" flow as a little animated phone. */
export default function FamilyBand() {
  const appear = (d: number) => ({
    initial: { opacity: 0, y: 14, scale: 0.96 },
    whileInView: { opacity: 1, y: 0, scale: 1 },
    viewport: { once: true, margin: "-80px" },
    transition: { duration: 0.5, delay: d, ease: [0.16, 1, 0.3, 1] as [number, number, number, number] },
  });
  return (
    <section id="family" className="relative overflow-hidden border-t border-border py-20 sm:py-28">
      <div aria-hidden className="pointer-events-none absolute -left-32 top-10 size-96 rounded-full bg-emerald-500/10 blur-3xl" />
      <div className="container-page relative grid items-center gap-12 lg:grid-cols-2">
        <Reveal>
          <p className="eyebrow">جديد في FlyRate</p>
          <h2 className="section-heading mt-3">
            أهلك يدفعوا،
            <br />
            <span className="bg-brand-gradient bg-clip-text text-transparent">وانت تستلم.</span>
          </h2>
          <p className="mt-4 max-w-md text-muted">
            محتاج مصاريف من البيت؟ احسب المبلغ، اختار «أهلي بيدفعوا»، وأرسل الرابط في واتساب. بيشوفوا المبلغ بالجنيه أو بعملتهم،
            يدفعوا ويرفعوا الإيصال — وانت تتابع لحدي ما القروش تنزل في حسابك.
          </p>
          <ul className="mt-6 space-y-2.5 text-[15px] text-ink">
            {["ما محتاجين يفهموا في أسعار الصرف", "حسابك محفوظ — ما بتكتبه كل مرة", "إشعار لما الدفع يوصل ولما القروش تتسلّم"].map((t) => (
              <li key={t} className="flex items-center gap-2.5">
                <span className="grid size-6 place-items-center rounded-full bg-emerald-500/15 text-emerald-500">
                  <Check size={14} />
                </span>
                {t}
              </li>
            ))}
          </ul>
          <a
            href="#calculator"
            className="group mt-8 inline-flex items-center gap-2 rounded-full bg-ink px-7 py-4 text-sm font-bold text-bg transition-transform hover:scale-[1.03]"
          >
            <Heart size={16} className="text-primary" fill="currentColor" /> اطلب من أهلك الآن
            <ArrowLeft size={16} className="transition-transform group-hover:-translate-x-1" />
          </a>
        </Reveal>

        {/* Phone */}
        <div className="relative mx-auto w-full max-w-[330px]">
          <div className="rounded-[44px] border border-border bg-surface p-3 shadow-lift">
            <div className="overflow-hidden rounded-[34px] bg-[#efe7de] dark:bg-[#0b141a]">
              <div className="flex items-center gap-2 bg-[#008069] px-4 py-3 text-white">
                <span className="grid size-8 place-items-center rounded-full bg-white/20 text-sm">👩🏽</span>
                <span className="text-sm font-semibold">أمي 💛</span>
              </div>
              <div className="space-y-3 p-3 pb-5">
                <motion.div {...appear(0.1)} className="mr-auto max-w-[85%] rounded-2xl rounded-tl-sm bg-[#d9fdd3] p-3 text-[13px] text-[#111] shadow-sm dark:bg-[#005c4b] dark:text-white">
                  السلام عليكم يمة 💛 محتاج مصاريف الشهر — ادفعي من الرابط ده:
                  <div className="mt-2 overflow-hidden rounded-xl bg-white/70 dark:bg-black/20">
                    <div className="bg-gradient-to-l from-[#FE5200] to-[#ff8a3d] px-3 py-2 text-[11px] font-bold text-white">FlyRate · طلب دفع</div>
                    <div className="px-3 py-2">
                      <p className="font-mono text-[15px] font-extrabold" dir="ltr">1,500 MYR</p>
                      <p className="text-[11px] opacity-70">لـ أحمد · DuitNow</p>
                    </div>
                  </div>
                </motion.div>
                <motion.div {...appear(0.6)} className="ml-auto max-w-[80%] rounded-2xl rounded-tr-sm bg-white p-3 text-[13px] text-[#111] shadow-sm dark:bg-[#202c33] dark:text-white">
                  تمام يا حبيبي، دفعت ورفعت الإيصال ✅
                </motion.div>
                <motion.div {...appear(1.1)} className="mx-auto w-[92%] rounded-2xl border border-black/5 bg-white p-3 shadow-md dark:bg-[#111b21]">
                  <div className="flex items-center gap-2">
                    <span className="grid size-9 place-items-center rounded-full bg-emerald-500 text-white">
                      <Check size={18} />
                    </span>
                    <div className="text-[12px] text-[#111] dark:text-white">
                      <p className="font-bold">وصلت! 1,500 MYR</p>
                      <p className="opacity-60">FlyRate · تم التسليم</p>
                    </div>
                  </div>
                </motion.div>
              </div>
            </div>
          </div>
          <motion.div
            {...appear(1.4)}
            className="absolute -left-4 top-24 flex items-center gap-1.5 rounded-full bg-surface px-3 py-2 text-[12px] font-bold text-ink shadow-lift ring-1 ring-border sm:-left-10"
          >
            <Lock size={13} className="text-primary" /> السعر مثبّت
          </motion.div>
        </div>
      </div>
    </section>
  );
}
