"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, ReceiptText } from "lucide-react";
import { CUSTOMER_EVENT, getOrderIds, getRequestIds } from "@/lib/customer";

/** Phones: once the calculator scrolls away, a bar brings it back. */
export default function StickyOrderBar() {
  const [show, setShow] = useState(false);
  const [hasOrders, setHasOrders] = useState(false);

  useEffect(() => {
    const el = document.getElementById("calculator");
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setShow(!e.isIntersecting && e.boundingClientRect.top < 0), { threshold: 0 });
    io.observe(el);
    const sync = () => setHasOrders(getOrderIds().length + getRequestIds().length > 0);
    sync();
    window.addEventListener(CUSTOMER_EVENT, sync);
    return () => {
      io.disconnect();
      window.removeEventListener(CUSTOMER_EVENT, sync);
    };
  }, []);

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ y: 100 }}
          animate={{ y: 0 }}
          exit={{ y: 100 }}
          transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-x-0 bottom-0 z-40 px-3 md:hidden"
          style={{ paddingBottom: "max(env(safe-area-inset-bottom), 12px)" }}
        >
          <div className="flex gap-2 rounded-[22px] border border-border/60 bg-surface/90 p-2 shadow-[0_12px_40px_-12px_rgba(0,0,0,0.35)] backdrop-blur-xl">
            {hasOrders && (
              <a href="/me" className="flex h-12 items-center gap-1.5 rounded-2xl bg-surface2 px-4 text-[13px] font-bold text-ink">
                <ReceiptText size={17} /> طلباتي
              </a>
            )}
            <a
              href="#calculator"
              className="relative flex h-12 flex-1 items-center justify-center gap-2 overflow-hidden rounded-2xl bg-primary text-[15px] font-extrabold text-white"
            >
              <span className="pointer-events-none absolute inset-0 animate-sweep bg-gradient-to-r from-transparent via-white/25 to-transparent" />
              <span className="relative">احسب واطلب</span>
              <ArrowLeft size={17} className="relative" />
            </a>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
