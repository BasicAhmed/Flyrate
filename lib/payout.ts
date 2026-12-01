import type { CurrencyCode } from "./corridors";

/** How the recipient gets paid, per destination currency, and which
 *  details the checkout asks for. */
export interface PayoutField {
  key: string;
  label: string;
  placeholder?: string;
  ltr?: boolean; // numbers, IBANs, wallet addresses
  inputMode?: "text" | "numeric" | "tel";
}
export interface PayoutMethod {
  id: string;
  label: string;
  hint?: string;
  fields: PayoutField[];
}

const NAME: PayoutField = { key: "name", label: "اسم المستلم (كما في الحساب)", placeholder: "الاسم الكامل" };
const BANK: PayoutField = { key: "bank", label: "اسم البنك", placeholder: "مثلاً Maybank" };

export const PAYOUT_METHODS: Record<CurrencyCode, PayoutMethod[]> = {
  SDG: [
    {
      id: "bankak",
      label: "بنكك",
      hint: "تحويل لحساب بنك الخرطوم",
      fields: [NAME, { key: "account", label: "رقم الحساب", placeholder: "رقم حساب بنكك", ltr: true, inputMode: "numeric" }],
    },
  ],
  EGP: [
    { id: "instapay", label: "إنستاباي", fields: [NAME, { key: "handle", label: "عنوان إنستاباي أو رقم الموبايل", placeholder: "name@instapay", ltr: true }] },
    { id: "vodafone", label: "فودافون كاش", fields: [NAME, { key: "phone", label: "رقم فودافون كاش", placeholder: "01xxxxxxxxx", ltr: true, inputMode: "tel" }] },
    { id: "bank", label: "حساب بنكي", fields: [NAME, BANK, { key: "account", label: "رقم الحساب / IBAN", ltr: true }] },
  ],
  MYR: [
    { id: "bank", label: "تحويل بنكي", fields: [NAME, BANK, { key: "account", label: "رقم الحساب", ltr: true, inputMode: "numeric" }] },
    { id: "duitnow", label: "DuitNow", hint: "أو ارفع صورة DuitNow QR بدل الرقم", fields: [NAME, { key: "duitnow", label: "رقم الموبايل أو DuitNow ID", placeholder: "01xxxxxxxx", ltr: true }] },
    {
      id: "fees",
      label: "رسوم الجامعة",
      hint: "بندفع الرسوم مباشرة لحساب الجامعة — ارفع الفاتورة أو QR الدفع",
      fields: [
        { key: "name", label: "اسم الطالب", placeholder: "كما في الجامعة" },
        { key: "university", label: "الجامعة", placeholder: "MMU / UPM / UIA…" },
        { key: "studentId", label: "الرقم الجامعي", ltr: true },
      ],
    },
  ],
  ZAR: [
    {
      id: "bank",
      label: "تحويل بنكي",
      fields: [NAME, { ...BANK, placeholder: "FNB / Absa / Capitec…" }, { key: "account", label: "رقم الحساب", ltr: true, inputMode: "numeric" }],
    },
  ],
  SAR: [{ id: "bank", label: "تحويل بنكي", fields: [NAME, BANK, { key: "iban", label: "IBAN", placeholder: "SA…", ltr: true }] }],
  AED: [{ id: "bank", label: "تحويل بنكي", fields: [NAME, BANK, { key: "iban", label: "IBAN", placeholder: "AE…", ltr: true }] }],
  QAR: [{ id: "bank", label: "تحويل بنكي", fields: [NAME, BANK, { key: "iban", label: "IBAN", placeholder: "QA…", ltr: true }] }],
  KES: [{ id: "mpesa", label: "M-Pesa", fields: [NAME, { key: "phone", label: "رقم M-Pesa", placeholder: "07xxxxxxxx", ltr: true, inputMode: "tel" }] }],
  USDT: [
    {
      id: "wallet",
      label: "محفظة USDT",
      fields: [
        { key: "network", label: "الشبكة", placeholder: "TRC20 / BEP20", ltr: true },
        { key: "address", label: "عنوان المحفظة", ltr: true },
      ],
    },
    { id: "binance", label: "Binance Pay", fields: [NAME, { key: "payId", label: "Binance Pay ID", ltr: true, inputMode: "numeric" }] },
  ],
  USD: [{ id: "other", label: "حسب الاتفاق", fields: [NAME, { key: "details", label: "تفاصيل الاستلام" }] }],
};

/** Methods where a QR / invoice picture can replace the account number. */
export const QR_FRIENDLY = new Set(["duitnow", "fees", "bankak", "instapay", "wallet", "binance", "bank"]);

/** Hides most of an account number: "1234567890" → "•••• 7890". */
export function mask(v: string) {
  const t = v.replace(/\s/g, "");
  return t.length <= 5 ? t : "•••• " + t.slice(-4);
}
