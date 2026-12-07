import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/session";
import { POS_DATE_AUTH_COOKIE, verifyHmacJson } from "@/lib/otpUtils";

interface PosDateAuthPayload {
  staffId: string;
  targetDate: string;
  challengeId: string;
  exp: number;
}

export async function GET(req: NextRequest) {
  const session = await verifySessionToken(req.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) {
    return NextResponse.json({ authorized: false }, { status: 401 });
  }
  if (session.role === "admin") {
    return NextResponse.json({ authorized: true, role: "admin" });
  }

  const targetDate = req.nextUrl.searchParams.get("date") || "";
  const authCookie = req.cookies.get(POS_DATE_AUTH_COOKIE)?.value;
  const payload = verifyHmacJson<PosDateAuthPayload>(authCookie);
  const authorized = Boolean(
    payload && payload.staffId === session.id && (!targetDate || payload.targetDate === targetDate)
  );
  return NextResponse.json({
    authorized,
    verifiedDate: authorized && payload ? payload.targetDate : null,
  });
}
