import type { DocumentData, Firestore } from "firebase-admin/firestore";
import { PAIRS, isMultiplyCorridor, pairKey, type CurrencyCode } from "../corridors";
import { loadServerRates, ordersCol } from "../ordersServer";
import { dailyMove, monthPhase, readSmartConfig } from "../smartPricing";
import { STATUS_LABEL } from "../ordersCore";
import { aiJSON, arr, imageBlock, num, obj, oneOf, str } from "./core";

/* ───────────────────────── shared data ───────────────────────── */

const MYT = 8 * 3600_000;
const dayMYT = (offsetDays = 0) => new Date(Date.now() + MYT + offsetDays * 864e5).toISOString().slice(0, 10);
const r2 = (n: number) => Math.round(n * 100) / 100;

export function allFlows() {
  return PAIRS.flatMap(({ a, b }) => [`${a}>${b}`, `${b}>${a}`]);
}

/** How we quote a flow, so the AI reads/writes prices in the same unit. */
function unitOf(flow: string) {
  const [a, b] = flow.split(">") as [CurrencyCode, CurrencyCode];
  return isMultiplyCorridor(a, b) ? `${b} per 1 ${a}` : `${a} per 1 ${b}`;
}

/** + means we're better for the customer than the competitor. */
export function compareRate(flow: string, ours: number, theirs: number) {
  const [a, b] = flow.split(">") as [CurrencyCode, CurrencyCode];
  const pct = isMultiplyCorridor(a, b) ? (ours - theirs) / theirs : (theirs - ours) / theirs;
  return r2(pct * 100);
}

async function flowStats(db: Firestore, days = 30) {
  const since = new Date(Date.now() - days * 864e5);
  const snap = await ordersCol(db).where("createdAt", ">=", since).get();
  const s: Record<string, { orders: number; delivered: number; cancelled: number; usd: number; profit: number }> = {};
  snap.forEach((d) => {
    const o = d.data();
    const k = `${o.from}>${o.to}`;
    const x = (s[k] ??= { orders: 0, delivered: 0, cancelled: 0, usd: 0, profit: 0 });
    x.orders++;
    if (o.status === "cancelled") x.cancelled++;
    if (o.status === "delivered") {
      x.delivered++;
      x.usd += Number(o.usdIn ?? 0);
      x.profit += Number(o.profitUsd ?? 0);
    }
  });
  return { stats: s, docs: snap.docs };
}

/* ───────────────────────── competitors ───────────────────────── */

export async function readCompetitors(db: Firestore, images: string[], note?: string) {
  const flows = allFlows();
  const { rates } = await loadServerRates(db);
  const r = await aiJSON<{ source: string; entries: { flow: string; rate: number; raw: string }[] }>(db, {
    feature: "competitors",
    model: "smart",
    effort: "medium",
    system:
      "You read competitor exchange-rate posts (often Arabic WhatsApp messages from Sudanese/Arab money changers in Malaysia, South Africa, Egypt). Extract every price you can map to one of the given flows. A flow A>B means the customer pays A and receives B. Convert each price into the flow's unit exactly as given. If a post gives 'buy' and 'sell' prices, map each to the correct direction. Skip anything you cannot map confidently.",
    content: [
      ...images.slice(0, 4).map(imageBlock),
      {
        type: "text",
        text:
          (note ? `Admin note: ${note}\n` : "") +
          "Flows and their units:\n" +
          flows.map((f) => `${f}: ${unitOf(f)}`).join("\n"),
      },
    ],
    schema: obj({
      source: str("Competitor name if visible, else a short description"),
      entries: arr(obj({ flow: oneOf(flows), rate: num("Price in the flow's unit"), raw: str("The original text this came from") })),
    }),
  });
  const at = new Date().toISOString();
  const ref = db.doc("settings/competitors");
  const cur = (await ref.get()).data()?.entries ?? {};
  for (const e of r.entries) if (e.rate > 0) cur[e.flow] = { rate: e.rate, source: r.source, raw: e.raw, at };
  await ref.set({ entries: cur }, { merge: true });
  return r.entries
    .filter((e) => e.rate > 0)
    .map((e) => {
      const [a, b] = e.flow.split(">");
      const ours = rates.find((x) => x.from === a && x.to === b)?.rate;
      return { ...e, source: r.source, ours: ours ?? null, diffPct: ours ? compareRate(e.flow, ours, e.rate) : null };
    });
}

export async function competitorTable(db: Firestore) {
  const [{ rates }, snap] = await Promise.all([loadServerRates(db), db.doc("settings/competitors").get()]);
  const entries: Record<string, { rate: number; source: string; raw: string; at: string }> = snap.data()?.entries ?? {};
  return Object.entries(entries)
    .map(([flow, e]) => {
      const [a, b] = flow.split(">");
      const ours = rates.find((x) => x.from === a && x.to === b)?.rate;
      return { flow, ...e, unit: unitOf(flow), ours: ours ?? null, diffPct: ours ? compareRate(flow, ours, e.rate) : null };
    })
    .sort((x, y) => (x.at < y.at ? 1 : -1));
}

/* ───────────────────────── pricing autopilot ───────────────────────── */

export interface PriceSuggestion {
  flow: string;
  current: number;
  suggested: number;
  reason: string;
  confidence: "high" | "medium" | "low";
  applied?: boolean;
}

export async function aiPricing(db: Firestore, { apply }: { apply: boolean }) {
  const [{ rates }, { stats }, histSnap, compSnap, smartSnap, cfgSnap] = await Promise.all([
    loadServerRates(db),
    flowStats(db, 30),
    db.collection("rateHistory").get(),
    db.doc("settings/competitors").get(),
    db.doc("settings/smartPricing").get(),
    db.doc("settings/aiPricing").get(),
  ]);
  const smart = readSmartConfig(smartSnap.data()?.config);
  const maxStep = Number(cfgSnap.data()?.maxStep ?? 0.5);
  const comps: Record<string, { rate: number; at: string; source: string }> = compSnap.data()?.entries ?? {};
  const moves: Record<string, number | null> = {};
  histSnap.forEach((d) => (moves[d.id] = dailyMove(Array.isArray(d.data().entries) ? d.data().entries : [])));
  const { phase, day, days } = monthPhase();

  const lines = rates.map((r) => {
    const flow = `${r.from}>${r.to}`;
    const base = r2(r.marginPercent - (r.smartAdj ?? 0));
    const st = stats[flow];
    const c = comps[flow];
    const mv = moves[pairKey(r.from, r.to)];
    return [
      flow,
      `base ${base}%`,
      r.smartAdj ? `smart ${r.smartAdj > 0 ? "+" : ""}${r.smartAdj}` : "",
      `our ${r.rate} (${unitOf(flow)})`,
      st ? `30d: ${st.orders} orders, ${st.delivered} delivered, ${st.cancelled} cancelled, $${r2(st.usd)} volume, $${r2(st.profit)} profit` : "30d: no orders",
      c ? `competitor ${c.rate} (${c.source}, ${c.at.slice(0, 10)}) → we are ${compareRate(flow, r.rate, c.rate)}% vs them` : "",
      mv != null ? `market moves ±${r2(mv)}%/day` : "",
    ]
      .filter(Boolean)
      .join(" | ");
  });

  const out = await aiJSON<{ summary: string; flows: { flow: string; margin: number; reason: string; confidence: "high" | "medium" | "low" }[] }>(db, {
    feature: "pricing",
    model: "smart",
    effort: "medium",
    maxTokens: 12000,
    system: [
      "You are FlyRate's pricing analyst. FlyRate is a small money-transfer business serving Sudanese and Arab students/workers in Malaysia, South Africa and Egypt. Competitors post prices in WhatsApp groups and customers compare.",
      "Goal: maximise monthly profit = volume × margin, while staying competitive and protecting against market moves during the 30-minute price lock.",
      `Rules: margins are percentages over the Binance P2P price. Keep every margin between ${smart.minMargin}% and ${smart.maxMargin}%. Change any flow by at most ${maxStep} percentage points from its current base. Busy, price-sensitive routes with competitors can take lower margins; quiet routes with no competition can take higher ones; volatile routes need a buffer. The 'smart' value is an automatic adjustment already added on top — set the BASE margin.`,
      "Only return flows you would change or that matter (orders or competitor data). Reasons: one short Arabic sentence each.",
    ].join("\n"),
    content: [
      {
        type: "text",
        text: `Today: day ${day} of ${days} (${phase}).\nFlows:\n${lines.join("\n")}`,
      },
    ],
    schema: obj({
      summary: str("2–3 short Arabic sentences: the overall pricing view"),
      flows: arr(obj({ flow: oneOf(rates.map((r) => `${r.from}>${r.to}`)), margin: num(), reason: str(), confidence: oneOf(["high", "medium", "low"]) })),
    }),
  });

  const suggestions: PriceSuggestion[] = [];
  for (const f of out.flows) {
    const [a, b] = f.flow.split(">");
    const row = rates.find((x) => x.from === a && x.to === b);
    if (!row) continue;
    const current = r2(row.marginPercent - (row.smartAdj ?? 0));
    const lo = Math.max(smart.minMargin, current - maxStep), hi = Math.min(smart.maxMargin, current + maxStep);
    const suggested = Math.round(Math.min(hi, Math.max(lo, f.margin)) * 20) / 20;
    if (Math.abs(suggested - current) < 0.05) continue;
    suggestions.push({ flow: f.flow, current, suggested, reason: f.reason, confidence: f.confidence });
  }
  if (apply) await applyMargins(db, suggestions.filter((s) => s.confidence !== "low"));
  const last = { at: new Date().toISOString(), summary: out.summary, suggestions, auto: apply };
  await db.doc("settings/aiPricing").set({ last }, { merge: true });
  return last;
}

export async function applyMargins(db: Firestore, list: PriceSuggestion[]) {
  const batch = db.batch();
  for (const s of list) {
    const [a, b] = s.flow.split(">") as [CurrencyCode, CurrencyCode];
    batch.set(db.collection("rates").doc(pairKey(a, b)), { flowMargins: { [s.flow]: s.suggested } }, { merge: true });
    s.applied = true;
  }
  await batch.commit();
  const ref = db.doc("settings/aiPricing");
  const last = (await ref.get()).data()?.last;
  if (last?.suggestions) {
    const done = new Set(list.map((x) => x.flow));
    last.suggestions = last.suggestions.map((x: PriceSuggestion) => (done.has(x.flow) ? { ...x, applied: true } : x));
    await ref.set({ last }, { merge: true });
  }
  return list.length;
}

/* ───────────────────────── morning brief ───────────────────────── */

export async function morningBrief(db: Firestore) {
  const y = dayMYT(-1);
  const [{ stats, docs }, salesSnap, aiPricingSnap, histSnap] = await Promise.all([
    flowStats(db, 8),
    db.collection("sales").where("date", "==", y).get(),
    db.doc("settings/aiPricing").get(),
    db.collection("rateHistory").get(),
  ]);
  const ymd = (d: DocumentData) => new Date((d.createdAt?.toDate?.() ?? new Date(0)).getTime() + MYT).toISOString().slice(0, 10);
  const yOrders = docs.filter((d) => ymd(d.data()) === y).map((d) => d.data());
  const open: Record<string, unknown>[] = docs.map((d) => ({ id: d.id, ...d.data() } as Record<string, unknown>)).filter((o) => !["delivered", "cancelled"].includes(String(o.status)));
  const waitMin = (o: Record<string, unknown>) => Math.round((Date.now() - ((o.createdAt as { toDate: () => Date })?.toDate?.().getTime() ?? Date.now())) / 60000);
  const warnings = docs.map((d) => d.data()).filter((o) => o.receiptCheck && o.receiptCheck.verdict !== "ok" && o.status !== "cancelled");
  const sales = salesSnap.docs.map((d) => d.data());
  const profit = r2(sales.reduce((s, x) => s + Number(x.profit ?? 0), 0));
  const volume = r2(sales.reduce((s, x) => s + Number(x.usd ?? 0), 0));
  const moves: string[] = [];
  histSnap.forEach((d) => {
    const e = Array.isArray(d.data().entries) ? d.data().entries : [];
    if (e.length >= 2) {
      const a = e[e.length - 2].marketPrice, b = e[e.length - 1].marketPrice;
      if (a > 0 && b > 0 && Math.abs(b / a - 1) > 0.005) moves.push(`${d.id}: ${r2((b / a - 1) * 100)}%`);
    }
  });
  const top = Object.entries(stats).sort((a, b) => b[1].usd - a[1].usd).slice(0, 5).map(([f, x]) => `${f}: ${x.delivered} delivered, $${r2(x.usd)}`);

  const data = [
    `Yesterday (${y}): ${yOrders.length} new orders, ${sales.length} sales recorded, volume $${volume}, profit $${profit}.`,
    `Open now: ${open.length} — ` + open.slice(0, 12).map((o) => `${o.id} ${STATUS_LABEL[o.status as keyof typeof STATUS_LABEL] ?? o.status} ${waitMin(o)}min`).join("; "),
    warnings.length ? `Receipt warnings: ${warnings.map((o) => `${o.receiptCheck.verdict}: ${o.receiptCheck.issues?.[0] ?? ""}`).join("; ")}` : "No receipt warnings.",
    `Top routes (7 days): ${top.join("; ") || "none"}.`,
    `Market moves (latest day): ${moves.join("; ") || "calm"}.`,
    aiPricingSnap.data()?.last ? `Pricing view: ${aiPricingSnap.data()!.last.summary}` : "",
    `Month phase: ${monthPhase().phase}.`,
  ].join("\n");

  const out = await aiJSON<{ headline: string; bullets: string[]; actions: string[] }>(db, {
    feature: "brief",
    model: "smart",
    effort: "low",
    system:
      "You write a short morning brief in clear Arabic (no dialect, no fluff) for Ahmed, who runs FlyRate, a small money-transfer business. Be concrete with numbers. Mention problems first (waiting orders, receipt warnings, big market moves).",
    content: [{ type: "text", text: data }],
    schema: obj({
      headline: str("One line, under 90 characters, the single most important thing"),
      bullets: arr(str(), "3–6 short bullet facts"),
      actions: arr(str(), "1–3 concrete actions for today"),
    }),
  });
  const brief = { ...out, at: new Date().toISOString(), day: dayMYT(0) };
  await db.doc("settings/aiBrief").set(brief);
  return brief;
}

/* ───────────────────────── reply drafts ───────────────────────── */

export async function draftReply(db: Firestore, orderId: string, instruction?: string) {
  const snap = await ordersCol(db).doc(orderId).get();
  if (!snap.exists) throw new Error("الطلب غير موجود");
  const o = snap.data()!;
  const site = process.env.NEXT_PUBLIC_SITE_URL || "https://flyrate.vercel.app";
  const out = await aiJSON<{ message: string }>(db, {
    feature: "reply",
    model: "fast",
    system:
      "You write short, warm, professional WhatsApp messages in clear Arabic (neutral, understood by Sudanese, Egyptian and Gulf customers) from FlyRate to a customer about their transfer. 2–5 lines, no hashtags, at most one emoji. Always include the order number. Sign off as 'فريق FlyRate'.",
    content: [
      {
        type: "text",
        text: [
          `Order ${orderId}: ${o.amountIn} ${o.from} → ${o.amountOut} ${o.to}`,
          `Status: ${STATUS_LABEL[o.status as keyof typeof STATUS_LABEL] ?? o.status}`,
          `Customer: ${o.sender?.name}`,
          `Recipient: ${o.recipient?.fields?.find?.((f: { key: string }) => f.key === "name")?.value ?? ""} via ${o.recipient?.methodLabel ?? ""}`,
          o.receiptCheck ? `Receipt check: ${o.receiptCheck.verdict} — ${o.receiptCheck.issues?.join("; ") || o.receiptCheck.summary}` : "",
          o.cancelReason ? `Cancel reason: ${o.cancelReason}` : "",
          `Tracking link: ${site}/t/${orderId}`,
          instruction ? `What Ahmed wants to say: ${instruction}` : "Write the natural next message for this status.",
        ]
          .filter(Boolean)
          .join("\n"),
      },
    ],
    schema: obj({ message: str() }),
  });
  return out.message;
}
