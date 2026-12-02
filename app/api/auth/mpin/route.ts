import { NextRequest, NextResponse } from "next/server";
import { normalizeMobileNumber } from "@/lib/permissions";
import { SESSION_COOKIE_NAME, hashMpin, verifySessionToken } from "@/lib/session";

export async function POST(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = await verifySessionToken(token);

  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (session.role !== "admin") {
    return NextResponse.json({ error: "Forbidden: Admin access required." }, { status: 403 });
  }

  try {
    const body = (await req.json()) as { mobile?: string; mpin?: string };
    const normalizedMobile = normalizeMobileNumber(body?.mobile || "");
    const mpin = (body?.mpin || "").trim();

    if (!normalizedMobile || normalizedMobile.length < 10) {
      return NextResponse.json({ error: "Valid 10-digit mobile number is required." }, { status: 400 });
    }
    if (!/^\d{4,6}$/.test(mpin)) {
      return NextResponse.json({ error: "MPIN must be 4 to 6 digits." }, { status: 400 });
    }

    const mpinHash = await hashMpin(normalizedMobile, mpin);
    return NextResponse.json({ normalizedMobile, mpinHash });
  } catch {
    return NextResponse.json({ error: "Failed to process MPIN." }, { status: 500 });
  }
}
