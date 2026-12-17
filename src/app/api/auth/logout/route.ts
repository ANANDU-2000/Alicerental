import { NextResponse, type NextRequest } from "next/server";
import { assertSameOrigin, errorResponse } from "@/lib/api";
import { endSession } from "@/lib/auth";

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    await endSession();
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
