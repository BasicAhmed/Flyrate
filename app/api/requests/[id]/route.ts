import { NextResponse } from "next/server";
import { isRequestId } from "@/lib/ordersCore";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Public: what the family sees when they open the link. */
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  if (!isRequestId(params.id)) return NextResponse.json({ error: "not found" }, { status: 404 });
  try {
    const [{ getAdminDb }, { getPublicRequest }] = await Promise.all([import("@/lib/firebaseAdmin"), import("@/lib/ordersServer")]);
    const r = await getPublicRequest(getAdminDb(), params.id);
    if (!r) return NextResponse.json({ error: "not found" }, { status: 404 });
    return NextResponse.json({ request: r });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
