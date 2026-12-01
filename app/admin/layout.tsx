import type { Metadata } from "next";

/** Lets the admin be added to the phone's Home Screen as an app —
 *  needed on iPhone for push notifications. */
export const metadata: Metadata = {
  title: "FlyRate Admin",
  manifest: "/admin.webmanifest",
  robots: { index: false },
  appleWebApp: { capable: true, title: "FlyRate", statusBarStyle: "default" },
  icons: { apple: "/admin-apple.png" },
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return children;
}
