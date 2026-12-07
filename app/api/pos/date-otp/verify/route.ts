import { NextRequest, NextResponse } from "next/server";
import { doc, getDoc, updateDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/session";
import {
  POS_DATE_AUTH_COOKIE,
  POS_DATE_AUTH_TTL_MS,
  POS_DATE_OTP_COOKIE,
  computeOtpDigest,
  signHmacJson,
  verifyHmacJson,
  verifyOtpDigestConstantTime,
} from "@/lib/otpUtils";

interface ChallengeCookiePayload {
  challengeId: string;
  staffId: string;
  targetDate: string;
  exp: number;
}

export async function POST(req: NextRequest) {
  try {
    const sessionToken = req.cookies.get(SESSION_COOKIE_NAME)?.value;
    const session = await verifySessionToken(sessionToken);
    if (!session) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const body = (await req.json()) as { targetDate?: string; otp?: string };
    const targetDate = String(body?.targetDate || "").trim();
    const otp = String(body?.otp || "").trim();

    if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
      return NextResponse.json({ error: "Invalid billing date." }, { status: 400 });
    }
    if (!/^\d{6}$/.test(otp)) {
      return NextResponse.json({ error: "Enter the 6-digit numeric OTP." }, { status: 400 });
    }

    const challengeCookie = req.cookies.get(POS_DATE_OTP_COOKIE)?.value;
    const challengePayload = verifyHmacJson<ChallengeCookiePayload>(challengeCookie);
    if (
      !challengePayload ||
      challengePayload.staffId !== session.id ||
      challengePayload.targetDate !== targetDate
    ) {
      return NextResponse.json(
        { error: "OTP session expired or mismatched. Request a new OTP." },
        { status: 400 }
      );
    }

    const challengeRef = doc(db, "pos_date_otp_challenges", challengePayload.challengeId);
    const snap = await getDoc(challengeRef);
    if (!snap.exists()) {
      return NextResponse.json({ error: "OTP challenge not found. Request a new OTP." }, { status: 400 });
    }

    const data = snap.data() as Record<string, unknown>;
    if (Boolean(data.used)) {
      return NextResponse.json(
        { error: "This OTP has already been used. Request a new OTP." },
        { status: 400 }
      );
    }

    const expiresAt = Number(data.expiresAt) || 0;
    if (Date.now() > expiresAt) {
      return NextResponse.json({ error: "OTP expired. Request a new OTP." }, { status: 400 });
    }

    const attempts = Number(data.attempts) || 0;
    const maxAttempts = Number(data.maxAttempts) || 5;
    if (attempts >= maxAttempts) {
      return NextResponse.json(
        { error: "Maximum OTP attempts exceeded. Request a new OTP." },
        { status: 429 }
      );
    }

    if (String(data.staffId || "") !== session.id || String(data.targetDate || "") !== targetDate) {
      return NextResponse.json({ error: "OTP challenge mismatch." }, { status: 403 });
    }

    const expectedHash = String(data.otpHash || "");
    const salt = String(data.salt || "");
    const actualHash = computeOtpDigest({
      challengeId: challengePayload.challengeId,
      staffId: session.id,
      targetDate,
      salt,
      otp,
    });

    const isMatch = verifyOtpDigestConstantTime(expectedHash, actualHash);
    if (!isMatch) {
      const nextAttempts = attempts + 1;
      await updateDoc(challengeRef, {
        attempts: nextAttempts,
        lastFailedAt: new Date().toISOString(),
      }).catch(() => {});
      const remaining = Math.max(0, maxAttempts - nextAttempts);
      return NextResponse.json(
        {
          error:
            remaining > 0
              ? `Invalid OTP. ${remaining} attempt${remaining === 1 ? "" : "s"} remaining.`
              : "Invalid OTP. Maximum attempts reached — please request a new OTP.",
        },
        { status: 401 }
      );
    }

    // Mark OTP as single-use consumed
    await updateDoc(challengeRef, {
      used: true,
      attempts: attempts + 1,
      verifiedAt: new Date().toISOString(),
    });

    const authExp = Date.now() + POS_DATE_AUTH_TTL_MS;
    const authToken = signHmacJson({
      staffId: session.id,
      targetDate,
      challengeId: challengePayload.challengeId,
      exp: authExp,
    });

    const res = NextResponse.json({
      ok: true,
      verifiedDate: targetDate,
      expiresInSeconds: Math.floor(POS_DATE_AUTH_TTL_MS / 1000),
    });

    res.cookies.delete(POS_DATE_OTP_COOKIE);
    res.cookies.set(POS_DATE_AUTH_COOKIE, authToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: req.nextUrl.protocol === "https:",
      path: "/",
      maxAge: Math.floor(POS_DATE_AUTH_TTL_MS / 1000),
    });

    return res;
  } catch (err) {
    console.error("POS date OTP verify error:", err);
    return NextResponse.json({ error: "Failed to verify OTP." }, { status: 500 });
  }
}
