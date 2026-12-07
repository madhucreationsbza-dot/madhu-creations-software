import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import nodemailer from "nodemailer";
import { doc, setDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/session";
import {
  OTP_MAX_ATTEMPTS,
  OTP_TTL_MS,
  POS_DATE_OTP_COOKIE,
  computeOtpDigest,
  generateOtpSalt,
  generateSecureSixDigitOtp,
  maskEmailAddress,
  resolveSmtpAndAdminConfig,
  signHmacJson,
} from "@/lib/otpUtils";

function getTodayYMDServer(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export async function POST(req: NextRequest) {
  try {
    const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
    const session = await verifySessionToken(token);
    if (!session) {
      return NextResponse.json({ error: "Unauthorized. Please log in again." }, { status: 401 });
    }

    const body = (await req.json()) as { targetDate?: string };
    const targetDate = String(body?.targetDate || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
      return NextResponse.json({ error: "Invalid billing date format (YYYY-MM-DD)." }, { status: 400 });
    }

    if (session.role === "admin") {
      return NextResponse.json({
        ok: true,
        bypassed: true,
        message: "Super Admin can bill for any date without OTP.",
      });
    }

    const todayYmd = getTodayYMDServer();
    if (targetDate === todayYmd) {
      return NextResponse.json({
        ok: true,
        bypassed: true,
        message: "Today's date does not require OTP.",
      });
    }

    const cfg = await resolveSmtpAndAdminConfig();
    if (!cfg.adminEmail) {
      return NextResponse.json(
        {
          error:
            "Admin email ID is not configured. Please set Admin OTP Email in Settings → Email & Admin OTP (or ADMIN_OTP_EMAIL in .env).",
        },
        { status: 400 }
      );
    }

    if (!cfg.smtpUser || !cfg.smtpPass) {
      return NextResponse.json(
        {
          error:
            "SMTP mail credentials are not configured. Please configure SMTP User & App Password in Settings → Email & Admin OTP (or .env).",
        },
        { status: 400 }
      );
    }

    const challengeId = crypto.randomUUID();
    const otp = generateSecureSixDigitOtp();
    const salt = generateOtpSalt();
    const otpHash = computeOtpDigest({
      challengeId,
      staffId: session.id,
      targetDate,
      salt,
      otp,
    });
    const expiresAt = Date.now() + OTP_TTL_MS;

    await setDoc(doc(db, "pos_date_otp_challenges", challengeId), {
      challengeId,
      staffId: session.id,
      staffName: session.name,
      staffMobile: session.mobile || "",
      targetDate,
      adminEmail: cfg.adminEmail,
      salt,
      otpHash,
      attempts: 0,
      maxAttempts: OTP_MAX_ATTEMPTS,
      used: false,
      expiresAt,
      createdAt: new Date().toISOString(),
    });

    const transporter = nodemailer.createTransport({
      host: cfg.smtpHost,
      port: cfg.smtpPort,
      secure: cfg.smtpSecure,
      auth: {
        user: cfg.smtpUser,
        pass: cfg.smtpPass,
      },
    });

    const formattedTarget = new Date(`${targetDate}T12:00:00`).toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });

    await transporter.sendMail({
      from: cfg.smtpFrom || cfg.smtpUser,
      to: cfg.adminEmail,
      subject: `[${cfg.businessName}] POS Backdate/Future Billing OTP: ${otp}`,
      text: [
        `${cfg.businessName} - POS Billing Date Authorization`,
        ``,
        `Staff Member: ${session.name}${session.mobile ? ` (${session.mobile})` : ""}`,
        `Requested Billing Date: ${formattedTarget} (${targetDate})`,
        ``,
        `Your One-Time Password (OTP): ${otp}`,
        ``,
        `This OTP is valid for 5 minutes and can be used only once (max ${OTP_MAX_ATTEMPTS} attempts).`,
        `If you did not authorize this request, do not share this OTP.`,
      ].join("\n"),
      html: `
        <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;border:1px solid #e4e4e7;border-radius:12px;padding:24px;color:#18181b;">
          <h2 style="margin:0 0 8px;font-size:18px;color:#107548;">${cfg.businessName}</h2>
          <p style="margin:0 0 16px;font-size:13px;color:#52525b;">POS Past / Future Billing Date Authorization</p>
          <div style="background:#f4f4f5;border-radius:8px;padding:12px 14px;font-size:13px;margin-bottom:18px;">
            <div><strong>Staff:</strong> ${session.name}${session.mobile ? ` (${session.mobile})` : ""}</div>
            <div style="margin-top:4px;"><strong>Requested Bill Date:</strong> ${formattedTarget} (${targetDate})</div>
          </div>
          <div style="text-align:center;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:10px;padding:16px;margin-bottom:16px;">
            <div style="font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#065f46;font-weight:bold;">Admin Approval OTP</div>
            <div style="font-size:30px;font-weight:900;letter-spacing:6px;color:#107548;margin-top:6px;font-family:monospace;">${otp}</div>
          </div>
          <p style="margin:0;font-size:11px;color:#71717a;">Valid for 5 minutes • Single-use • Max ${OTP_MAX_ATTEMPTS} verification attempts.</p>
        </div>
      `,
    });

    const challengeToken = signHmacJson({
      challengeId,
      staffId: session.id,
      targetDate,
      exp: expiresAt,
    });

    const res = NextResponse.json({
      ok: true,
      maskedAdminEmail: maskEmailAddress(cfg.adminEmail),
      expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
    });

    res.cookies.set(POS_DATE_OTP_COOKIE, challengeToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: req.nextUrl.protocol === "https:",
      path: "/",
      maxAge: Math.floor(OTP_TTL_MS / 1000),
    });

    return res;
  } catch (err) {
    console.error("Failed to send POS date OTP:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to send OTP email." },
      { status: 500 }
    );
  }
}
