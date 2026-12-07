import crypto from "crypto";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";

export const POS_DATE_OTP_COOKIE = "mc_pos_date_otp_challenge";
export const POS_DATE_AUTH_COOKIE = "mc_pos_date_auth";
export const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const OTP_MAX_ATTEMPTS = 5;
export const POS_DATE_AUTH_TTL_MS = 30 * 60 * 1000; // 30 minutes

function getOtpServerSecret(): string {
  const secret =
    process.env.OTP_SECRET ||
    process.env.SESSION_SECRET ||
    process.env.IMAGEKIT_PRIVATE_KEY ||
    process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  if (!secret) {
    throw new Error("Server OTP secret is not configured.");
  }
  return `mc_pos_otp_v1_${secret}`;
}

export function generateSecureSixDigitOtp(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function generateOtpSalt(): string {
  return crypto.randomBytes(16).toString("hex");
}

export function computeOtpDigest(params: {
  challengeId: string;
  staffId: string;
  targetDate: string;
  salt: string;
  otp: string;
}): string {
  const input = `${params.challengeId}:${params.staffId}:${params.targetDate}:${params.otp.trim()}`;
  const derived = crypto.scryptSync(
    `${getOtpServerSecret()}:${input}`,
    params.salt,
    32
  );
  return derived.toString("hex");
}

export function verifyOtpDigestConstantTime(expectedHex: string, actualHex: string): boolean {
  try {
    const a = Buffer.from(expectedHex, "hex");
    const b = Buffer.from(actualHex, "hex");
    if (a.length === 0 || a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function signHmacJson<T extends object>(payload: T): string {
  const json = JSON.stringify(payload);
  const b64 = Buffer.from(json, "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getOtpServerSecret())
    .update(b64)
    .digest("base64url");
  return `${b64}.${sig}`;
}

export function verifyHmacJson<T extends { exp: number }>(token: string | undefined | null): T | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [b64, sig] = parts;
  if (!b64 || !sig) return null;

  try {
    const expectedSig = crypto
      .createHmac("sha256", getOtpServerSecret())
      .update(b64)
      .digest("base64url");
    const a = Buffer.from(sig, "utf8");
    const b = Buffer.from(expectedSig, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

    const decoded = JSON.parse(Buffer.from(b64, "base64url").toString("utf8")) as T;
    if (!decoded || typeof decoded.exp !== "number" || decoded.exp <= Date.now()) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function maskEmailAddress(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return "***";
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain}`;
}

export interface ResolvedSmtpAndAdminConfig {
  adminEmail: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  smtpPass: string;
  smtpFrom: string;
  businessName: string;
}

export async function resolveSmtpAndAdminConfig(): Promise<ResolvedSmtpAndAdminConfig> {
  let fsEmailCfg: Record<string, unknown> = {};
  let fsBizCfg: Record<string, unknown> = {};

  try {
    const [emailSnap, bizSnap] = await Promise.all([
      getDoc(doc(db, "settings", "emailConfig")),
      getDoc(doc(db, "settings", "businessConfig")),
    ]);
    if (emailSnap.exists()) fsEmailCfg = emailSnap.data() as Record<string, unknown>;
    if (bizSnap.exists()) fsBizCfg = bizSnap.data() as Record<string, unknown>;
  } catch {
    // Fallback to env only
  }

  const bizProfile =
    fsBizCfg.profile && typeof fsBizCfg.profile === "object"
      ? (fsBizCfg.profile as Record<string, unknown>)
      : {};

  const businessName = String(bizProfile.businessName || "Madhu Creations");

  const adminEmail = (
    process.env.ADMIN_OTP_EMAIL ||
    process.env.ADMIN_EMAIL ||
    process.env.MAIL_ADMIN_EMAIL ||
    String(fsEmailCfg.adminEmail || "") ||
    String(fsBizCfg.adminLoginEmail || "") ||
    String(bizProfile.email || "")
  ).trim();

  const smtpUser = (
    process.env.SMTP_USER ||
    process.env.GMAIL_USER ||
    process.env.EMAIL_USER ||
    process.env.MAIL_USER ||
    String(fsEmailCfg.smtpUser || "")
  ).trim();

  const smtpPass = (
    process.env.SMTP_PASS ||
    process.env.GMAIL_APP_PASSWORD ||
    process.env.EMAIL_PASS ||
    process.env.MAIL_PASS ||
    String(fsEmailCfg.smtpPass || "")
  ).trim();

  const smtpHost = (
    process.env.SMTP_HOST ||
    process.env.EMAIL_HOST ||
    process.env.MAIL_HOST ||
    String(fsEmailCfg.smtpHost || "") ||
    "smtp.gmail.com"
  ).trim();

  const rawPort = Number(
    process.env.SMTP_PORT || process.env.EMAIL_PORT || process.env.MAIL_PORT || fsEmailCfg.smtpPort || 465
  );
  const smtpPort = Number.isFinite(rawPort) && rawPort > 0 ? rawPort : 465;

  const rawSecure =
    process.env.SMTP_SECURE !== undefined && process.env.SMTP_SECURE !== ""
      ? process.env.SMTP_SECURE
      : fsEmailCfg.smtpSecure;
  const smtpSecure =
    rawSecure !== undefined && rawSecure !== ""
      ? String(rawSecure) === "true" || rawSecure === true
      : smtpPort === 465;

  const smtpFrom = (
    process.env.SMTP_FROM ||
    process.env.EMAIL_FROM ||
    process.env.MAIL_FROM ||
    String(fsEmailCfg.smtpFrom || "") ||
    (smtpUser ? `"${businessName}" <${smtpUser}>` : "")
  ).trim();

  return {
    adminEmail,
    smtpHost,
    smtpPort,
    smtpSecure,
    smtpUser,
    smtpPass,
    smtpFrom,
    businessName,
  };
}
