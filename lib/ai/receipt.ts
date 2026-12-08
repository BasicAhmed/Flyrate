import type { Firestore } from "firebase-admin/firestore";
import { aiJSON, arr, bool, imageBlock, num, obj, oneOf, str } from "./core";
import { fileDoc, loadPayAccounts, ordersCol } from "../ordersServer";

export interface ReceiptCheck {
  verdict: "ok" | "check" | "reject";
  summary: string;
  issues: string[];
  amount: number;
  currency: string;
  date: string;
  bank: string;
  reference: string;
  payeeName: string;
  senderName: string;
  duplicateOf?: string;
  checkedAt: string;
}

const SCHEMA = obj({
  isReceipt: bool("Is this a payment/transfer receipt or confirmation screenshot?"),
  amount: num("Amount transferred as shown (0 if unreadable)"),
  currency: str("Currency code shown or implied, e.g. SDG, MYR, ZAR, EGP, SAR. Empty if unknown"),
  date: str("Transfer date as YYYY-MM-DD, empty if not shown"),
  bank: str("Bank / app name, e.g. Bankak, Maybank, FNB, InstaPay"),
  reference: str("Transaction reference / ID exactly as shown, empty if none"),
  payeeName: str("Receiver / beneficiary name as shown"),
  payeeAccount: str("Receiver account number as shown (may be partial)"),
  senderName: str("Sender name as shown"),
  amountMatches: bool("Does the amount equal the expected amount (allow tiny rounding)?"),
  payeeMatches: bool("Does the receiver match one of the expected FlyRate accounts? true if no accounts were given"),
  dateOk: bool("Is the date on/after the order date (or not shown)?"),
  looksEdited: bool("Any sign the image was edited, cropped to hide details, or is not a real receipt?"),
  verdict: oneOf(["ok", "check", "reject"], "ok = all good; check = something unclear; reject = wrong amount, wrong payee, edited or not a receipt"),
  summary: str("One short sentence in Arabic for the admin"),
  issues: arr(str(), "Short Arabic issues, empty if none"),
});

type Raw = {
  isReceipt: boolean; amount: number; currency: string; date: string; bank: string; reference: string;
  payeeName: string; payeeAccount: string; senderName: string; amountMatches: boolean; payeeMatches: boolean;
  dateOk: boolean; looksEdited: boolean; verdict: "ok" | "check" | "reject"; summary: string; issues: string[];
};

/** Reads the customer's uploaded receipt and checks it against the order. */
export async function checkReceipt(db: Firestore, orderId: string): Promise<ReceiptCheck> {
  const ref = ordersCol(db).doc(orderId);
  const [snap, file] = await Promise.all([ref.get(), fileDoc(db, orderId, "proof").get()]);
  if (!snap.exists) throw new Error("الطلب غير موجود");
  const img = file.data()?.data as string | undefined;
  if (!img) throw new Error("لا يوجد إيصال");
  const o = snap.data()!;
  const accounts = await loadPayAccounts(db, o.from);
  const created = o.createdAt?.toDate?.()?.toISOString?.().slice(0, 10) ?? "";

  const r = await aiJSON<Raw>(db, {
    feature: "receipt",
    model: "fast",
    effort: "medium",
    system:
      "You verify payment receipts for FlyRate, a money transfer service. Read the receipt image carefully and compare it with the expected payment. Be strict about amount and receiver; be fair about formatting differences (commas, spaces, Arabic numerals). Never invent fields you cannot read.",
    content: [
      imageBlock(img),
      {
        type: "text",
        text: [
          `Expected payment: ${o.amountIn} ${o.from}`,
          `Order created: ${created}`,
          `Customer (sender) name on the order: ${o.sender?.name ?? ""}`,
          accounts.length
            ? `FlyRate receiving accounts for ${o.from}:\n${accounts.map((a) => `- ${a.label}: ${a.details.replace(/\n/g, " | ")}`).join("\n")}`
            : "No FlyRate accounts were provided — set payeeMatches true.",
        ].join("\n"),
      },
    ],
    schema: SCHEMA,
  });

  const issues = [...(r.issues ?? [])];
  let verdict = r.isReceipt ? r.verdict : "reject";
  if (!r.isReceipt && !issues.length) issues.push("الصورة ليست إيصال دفع");

  // Same receipt used on another order?
  let duplicateOf: string | undefined;
  const refNo = (r.reference ?? "").trim();
  if (refNo.length >= 4) {
    const dup = await ordersCol(db).where("receiptRef", "==", refNo).limit(3).get();
    const other = dup.docs.find((d) => d.id !== orderId);
    if (other) {
      duplicateOf = other.id;
      verdict = "reject";
      issues.unshift(`نفس رقم العملية مستخدم في الطلب ${other.id}`);
    }
  }

  const check: ReceiptCheck = {
    verdict,
    summary: r.summary,
    issues,
    amount: r.amount,
    currency: r.currency,
    date: r.date,
    bank: r.bank,
    reference: refNo,
    payeeName: r.payeeName,
    senderName: r.senderName,
    ...(duplicateOf ? { duplicateOf } : {}),
    checkedAt: new Date().toISOString(),
  };
  await ref.update({ receiptCheck: check, receiptRef: refNo || null, updatedAt: new Date() });
  return check;
}
