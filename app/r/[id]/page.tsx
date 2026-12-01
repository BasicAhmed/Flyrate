import type { Metadata } from "next";
import { getRates } from "@/lib/rates";
import { getDisabledFlows } from "@/lib/flows";
import FamilyPay from "./FamilyPay";

export const revalidate = 60;
export const metadata: Metadata = {
  title: "طلب دفع 💛 — FlyRate",
  description: "ادفع لابنك أو بنتك بأفضل سعر، وتابع التحويل لحدي ما يوصل.",
  robots: { index: false },
  openGraph: { title: "طلب دفع 💛 — FlyRate", description: "ادفع بعملتك وتابع التحويل لحدي ما يوصل.", images: ["/logo-full.png"] },
};

export default async function RequestPage({ params }: { params: { id: string } }) {
  const [rates, disabled] = await Promise.all([getRates(), getDisabledFlows()]);
  return <FamilyPay id={params.id.toUpperCase()} rates={rates} disabled={disabled} />;
}
