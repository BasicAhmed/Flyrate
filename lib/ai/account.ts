import crypto from "crypto";
import type { Firestore } from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";
import { CURRENCIES, type CurrencyCode } from "../corridors";
import { PAYOUT_METHODS } from "../payout";
import { aiJSON, bool, imageBlock, obj, oneOf, str } from "./core";

const DAILY_PER_DEVICE = 12;

/** Public: a customer photographs a bank card, DuitNow QR, or a screenshot of
 *  account details; we return the payout method + fields to pre-fill. */
export async function readAccountFromImage(db: Firestore, to: CurrencyCode, image: string, ip: string) {
  if (!CURRENCIES[to] || !PAYOUT_METHODS[to]) throw new Error("العملة غير مدعومة");
  // light abuse guard: per IP per day
  const day = new Date().toISOString().slice(0, 10);
  const key = crypto.createHash("sha256").update(ip + day).digest("hex").slice(0, 32);
  const rl = db.collection("aiRate").doc(key);
  const n = (await rl.get()).data()?.n ?? 0;
  if (n >= DAILY_PER_DEVICE) throw new Error("حاول مرة أخرى غداً أو اكتب البيانات يدوياً");
  await rl.set({ n: FieldValue.increment(1), day }, { merge: true });

  const methods = PAYOUT_METHODS[to];
  const keys = Array.from(new Set(methods.flatMap((m) => m.fields.map((f) => f.key))));
  const fieldProps = Object.fromEntries(keys.map((k) => [k, str()]));
  const r = await aiJSON<{ method: string; fields: Record<string, string>; isQr: boolean; readable: boolean }>(db, {
    feature: "account",
    model: "fast",
    system:
      "You read payout details from a photo for a money transfer form. Copy names and numbers exactly as printed (keep leading zeros, no spaces inside account numbers). Leave a field empty if it is not visible. Never guess.",
    content: [
      imageBlock(image),
      {
        type: "text",
        text:
          `Currency the recipient receives: ${to}. Choose the best matching method and fill its fields.\nMethods:\n` +
          methods.map((m) => `- ${m.id} (${m.label}): ${m.fields.map((f) => `${f.key} = ${f.label}`).join("; ")}`).join("\n"),
      },
    ],
    schema: obj({
      readable: bool("Could you read payout details from the image?"),
      method: oneOf(methods.map((m) => m.id)),
      isQr: bool("Is the image a payment QR code (e.g. DuitNow QR)?"),
      fields: obj(fieldProps),
    }),
  });
  if (!r.readable) throw new Error("ما قدرنا نقرأ البيانات من الصورة — جرّب صورة أوضح");
  const m = methods.find((x) => x.id === r.method) ?? methods[0];
  const fields = Object.fromEntries(m.fields.map((f) => [f.key, String(r.fields?.[f.key] ?? "").trim()]).filter(([, v]) => v));
  return { method: m.id, fields, isQr: !!r.isQr };
}
