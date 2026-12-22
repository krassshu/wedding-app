import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Compatibility for already-open clients from before guest codes were removed.
export async function GET() {
  return NextResponse.json(
    { authorized: true },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST() {
  return GET();
}
