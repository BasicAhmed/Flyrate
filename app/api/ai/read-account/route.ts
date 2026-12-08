import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/** Public: fill the recipient form from a photo. */
export async function POST(request: Request) {
  try {
    const { to, image } = await request.json();
    const [{ getAdminDb }, { readAccountFromImage }, { checkImage }] = await Promise.all([
      import("@/lib/firebaseAdmin"),
      import("@/lib/ai/account"),
      import("@/lib/ordersServer"),
    ]);
    const ip = (request.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
    const out = await readAccountFromImage(getAdminDb(), to, checkImage(image), ip);
    return NextResponse.json(out);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 400 });
  }
}
