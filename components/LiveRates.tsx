"use client";

import { createContext, useContext, useEffect, useState } from "react";
import type { RateRow } from "@/lib/rates";

interface Live {
  rates: RateRow[];
  disabledFlows: string[];
}

const LiveRatesContext = createContext<Live | null>(null);

/** Starts from the server-rendered prices (instant first paint), then keeps
 *  them live: any change saved in /admin or by the daily cron reaches every
 *  open page within a second, no reload. The listener attaches just after
 *  first paint so it never delays the page becoming usable. */
export function LiveRatesProvider({
  initialRates,
  initialFlows,
  children,
}: {
  initialRates: RateRow[];
  initialFlows: string[];
  children: React.ReactNode;
}) {
  const [rates, setRates] = useState(initialRates);
  const [disabledFlows, setDisabledFlows] = useState(initialFlows);

  // A fresh server render (router refresh / revalidation) wins over old state
  useEffect(() => setRates(initialRates), [initialRates]);
  useEffect(() => setDisabledFlows(initialFlows), [initialFlows]);

  useEffect(() => {
    let offRates = () => {};
    let offFlows = () => {};
    let alive = true;
    let ping: (() => void) | null = null;
    // The page already has prices from the server; the database library is
    // loaded only once the page is idle, so it never slows the first paint.
    const start = async () => {
      const [r, f, st] = await Promise.all([import("@/lib/rates"), import("@/lib/flows"), import("@/lib/settings")]);
      if (!alive) return;
      offRates = r.subscribeLiveRates(setRates);
      offFlows = f.subscribeDisabledFlows(setDisabledFlows);
      ping = () => st.pingAutoUpdate();
      // Ask the server to refresh from Binance if prices are due; any new
      // price then arrives through the live listener above.
      ping();
    };
    const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    const timer = window.setTimeout(() => (idle ? idle(() => start(), { timeout: 4000 }) : start()), 1800);
    const every5min = window.setInterval(() => {
      if (document.visibilityState === "visible") ping?.();
    }, 5 * 60_000);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      window.clearInterval(every5min);
      offRates();
      offFlows();
    };
  }, []);

  return <LiveRatesContext.Provider value={{ rates, disabledFlows }}>{children}</LiveRatesContext.Provider>;
}

/** Live values when inside the provider; otherwise the props passed in. */
export function useLiveRates(fallbackRates: RateRow[], fallbackFlows: string[] = []): Live {
  const live = useContext(LiveRatesContext);
  return live ?? { rates: fallbackRates, disabledFlows: fallbackFlows };
}
