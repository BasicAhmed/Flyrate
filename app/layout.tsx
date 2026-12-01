import type { Metadata, Viewport } from "next";
import { IBM_Plex_Sans_Arabic, IBM_Plex_Mono } from "next/font/google";
import Providers from "./providers";
import "./globals.css";

/** Fonts are bundled with the site (no extra trip to Google before the
 *  page can show) and swap in without blocking the first paint. */
const plex = IBM_Plex_Sans_Arabic({
  subsets: ["arabic", "latin"],
  weight: ["400", "600", "700"],
  display: "swap",
  variable: "--font-plex",
});
const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["500", "700"],
  display: "swap",
  preload: false, // numbers swap in a moment later; keeps the first paint light
  variable: "--font-plex-mono",
});

/** maximumScale 1 stops iPhone Safari from zooming in whenever a text box
 *  is tapped (it does that for inputs under 16px). Pinch-zoom still works
 *  on iPhone. */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
};

export const metadata: Metadata = {
  title: "FlyRate Exchange — تحويل أموال أسرع وأفضل سعر للطلاب",
  description:
    "أرسل واستقبل الأموال بين السودان ومصر والسعودية وقطر والإمارات، مع تحويلات إلى جنوب أفريقيا وماليزيا و USDT. أفضل الأسعار، تحويل سريع، دعم عبر واتساب.",
  metadataBase: new URL("https://flyrate.exchange"),
  icons: {
    icon: "/icon.png",
  },
  openGraph: {
    title: "FlyRate Exchange",
    description: "تحويل أموال سريع وعادل للطلاب الدوليين.",
    type: "website",
    images: ["/logo-full.png"],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl" suppressHydrationWarning className={`${plex.variable} ${plexMono.variable}`}>
      <body className="bg-bg text-ink font-body antialiased selection:bg-primary selection:text-bg">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
