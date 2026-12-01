import Link from "next/link";
import Image from "next/image";
import { ShieldCheck } from "lucide-react";

/** Light header + narrow column used by the customer pages (/me, /r). */
export default function CustomerShell({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-bg pb-16">
      <header className="sticky top-0 z-30 border-b border-border/60 bg-bg/80 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-lg items-center justify-between px-4">
          <Link href="/" className="flex items-center gap-2">
            <Image src="/logo-icon.png" alt="FlyRate" width={30} height={25} className="h-7 w-auto" />
            <span className="font-display text-[15px] font-bold text-ink" dir="ltr">
              Fly<span className="text-primary">Rate</span>
            </span>
          </Link>
          {right ?? (
            <span className="flex items-center gap-1 text-[11px] font-semibold text-muted">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" /> آمن ومضمون
            </span>
          )}
        </div>
      </header>
      <div className="mx-auto max-w-lg px-4 pt-5">{children}</div>
    </main>
  );
}
