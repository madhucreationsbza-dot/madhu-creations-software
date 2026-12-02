import type { PagePermissionsMap, UserRole } from "./permissions";

export const SESSION_COOKIE_NAME = "mc_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 12; // 12 hours

export interface SessionUser {
  role: UserRole;
  id: string;
  name: string;
  email?: string;
  mobile?: string;
  permissions: PagePermissionsMap;
  exp: number;
}

function getSessionSecret(): string {
  const envSecret =
    process.env.SESSION_SECRET ||
    process.env.IMAGEKIT_PRIVATE_KEY ||
    process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  if (!envSecret) {
    throw new Error("Server session secret is not configured.");
  }
  return `mc_auth_v1_${envSecret}`;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(str: string): Uint8Array {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (str.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function importHmacKey(): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const secretBytes = encoder.encode(getSessionSecret());
  return crypto.subtle.importKey(
    "raw",
    secretBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

export async function signSessionToken(
  user: Omit<SessionUser, "exp">,
  ttlSeconds = SESSION_TTL_SECONDS
): Promise<string> {
  const payload: SessionUser = {
    ...user,
    exp: Date.now() + ttlSeconds * 1000,
  };
  const encoder = new TextEncoder();
  const payloadStr = JSON.stringify(payload);
  const payloadB64 = bytesToBase64Url(encoder.encode(payloadStr));

  const key = await importHmacKey();
  const sigBuf = await crypto.subtle.sign("HMAC", key, encoder.encode(payloadB64));
  const sigB64 = bytesToBase64Url(new Uint8Array(sigBuf));

  return `${payloadB64}.${sigB64}`;
}

export async function verifySessionToken(token: string | undefined | null): Promise<SessionUser | null> {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  try {
    const encoder = new TextEncoder();
    const key = await importHmacKey();
    const sigBytes = base64UrlToBytes(sigB64);
    const sigBuffer = sigBytes.buffer.slice(
      sigBytes.byteOffset,
      sigBytes.byteOffset + sigBytes.byteLength
    ) as ArrayBuffer;

    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      sigBuffer,
      encoder.encode(payloadB64)
    );
    if (!valid) return null;

    const payloadBytes = base64UrlToBytes(payloadB64);
    const decoded = JSON.parse(new TextDecoder().decode(payloadBytes)) as SessionUser;

    if (!decoded || typeof decoded.exp !== "number" || decoded.exp <= Date.now()) {
      return null;
    }
    if (decoded.role !== "admin" && decoded.role !== "staff") {
      return null;
    }
    if (!decoded.id || !decoded.name) {
      return null;
    }

    return {
      ...decoded,
      permissions: decoded.permissions || {},
    };
  } catch {
    return null;
  }
}

export async function hashMpin(normalizedMobile: string, mpin: string): Promise<string> {
  const encoder = new TextEncoder();
  const raw = `${getSessionSecret()}:${normalizedMobile}:${mpin.trim()}`;
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(raw));
  return bytesToBase64Url(new Uint8Array(digest));
}
