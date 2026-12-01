import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Public: a customer creates a "family, please pay this" link. */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const [{ getAdminDb }, { createRequest }] = await Promise.all([import("@/lib/firebaseAdmin"), import("@/lib/ordersServer")]);
    const id = await createRequest(getAdminDb(), body);
    return NextResponse.json({ id });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 400 });
  }
}
