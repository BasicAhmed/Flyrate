import type { Firestore } from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";

/** Thin Claude API client for FlyRate's server routes.
 *  - Structured JSON output (output_config.format) so answers are always parseable
 *  - Monthly call cap stored in settings/aiUsage (admin can change it)
 *  - Never sends temperature/prefill (not supported on current models) */

export const MODELS = { fast: "claude-haiku-5-5", smart: "claude-sonnet-5-5" } as const;
export const DEFAULT_MONTHLY_CAP = 3000;

export type Block =
  | { type: "text"; text: string }
  | { type: "image"; source: { type: "base64"; media_type: string; data: string } };

export const aiEnabled = () => !!process.env.ANTHROPIC_API_KEY;

export function imageBlock(dataUrl: string): Block {
  const m = /^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/.exec(dataUrl);
  if (!m) throw new Error("صورة غير صالحة");
  return { type: "image", source: { type: "base64", media_type: m[1], data: m[2] } };
}

const monthKey = () => new Date().toISOString().slice(0, 7);

export async function aiUsage(db: Firestore) {
  const d = (await db.doc("settings/aiUsage").get()).data() ?? {};
  const month = monthKey();
  return {
    month,
    used: d.month === month ? Number(d.total ?? 0) : 0,
    byFeature: d.month === month ? (d.byFeature ?? {}) : {},
    cap: typeof d.cap === "number" ? d.cap : DEFAULT_MONTHLY_CAP,
  };
}

export async function aiJSON<T>(
  db: Firestore,
  opts: {
    feature: string;
    model?: keyof typeof MODELS;
    system: string;
    content: Block[];
    schema: Record<string, unknown>;
    maxTokens?: number;
    effort?: "low" | "medium" | "high";
    timeoutMs?: number;
  }
): Promise<T> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("الذكاء الاصطناعي غير مفعّل — أضف ANTHROPIC_API_KEY في Vercel");
  const usage = await aiUsage(db);
  if (usage.used >= usage.cap) throw new Error(`وصلت حد الاستخدام الشهري (${usage.cap})`);

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: MODELS[opts.model ?? "fast"],
      max_tokens: opts.maxTokens ?? 4000,
      system: opts.system,
      messages: [{ role: "user", content: opts.content }],
      output_config: {
        effort: opts.effort ?? "low",
        format: { type: "json_schema", schema: opts.schema },
      },
    }),
    signal: AbortSignal.timeout(opts.timeoutMs ?? 45_000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`AI ${res.status}: ${data?.error?.message ?? "request failed"}`);

  // count the call (month resets automatically)
  const ref = db.doc("settings/aiUsage");
  const cur = (await ref.get()).data();
  if (cur?.month !== usage.month) await ref.set({ month: usage.month, total: 0, byFeature: {}, cap: usage.cap }, { merge: true });
  await ref.set({ total: FieldValue.increment(1), byFeature: { [opts.feature]: FieldValue.increment(1) } }, { merge: true });

  const text = (data?.content ?? []).find((b: { type: string }) => b.type === "text")?.text;
  if (!text) throw new Error("AI: empty answer");
  return JSON.parse(text) as T;
}

/** Helper for strict JSON schemas: every property required, no extras. */
export function obj(props: Record<string, unknown>) {
  return { type: "object", properties: props, required: Object.keys(props), additionalProperties: false };
}
export const str = (description?: string) => ({ type: "string", ...(description ? { description } : {}) });
export const num = (description?: string) => ({ type: "number", ...(description ? { description } : {}) });
export const bool = (description?: string) => ({ type: "boolean", ...(description ? { description } : {}) });
export const oneOf = (values: string[], description?: string) => ({ type: "string", enum: values, ...(description ? { description } : {}) });
export const arr = (items: unknown, description?: string) => ({ type: "array", items, ...(description ? { description } : {}) });
