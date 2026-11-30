import type { Metadata } from "next";
import Tracker from "./Tracker";

export const metadata: Metadata = {
  title: "تتبع طلبك — FlyRate",
  robots: { index: false },
};

export default function TrackPage({ params }: { params: { id: string } }) {
  return <Tracker id={params.id.toUpperCase()} />;
}
