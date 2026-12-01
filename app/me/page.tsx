import type { Metadata } from "next";
import MyFlyRate from "./MyFlyRate";

export const metadata: Metadata = { title: "طلباتي — FlyRate", robots: { index: false } };

export default function MePage() {
  return <MyFlyRate />;
}
