import { NextRequest, NextResponse } from "next/server";
import { collection, doc, getDocs, query, updateDoc, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import {
  PagePermissionsMap,
  getDefaultLandingRoute,
  normalizeMobileNumber,
} from "@/lib/permissions";
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  hashMpin,
  signSessionToken,
} from "@/lib/session";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { mobile?: string; mpin?: string };
    const rawMobile = body?.mobile?.trim() || "";
    const rawMpin = body?.mpin?.trim() || "";

    const normalizedMobile = normalizeMobileNumber(rawMobile);
    if (!normalizedMobile || normalizedMobile.length < 10) {
      return NextResponse.json({ error: "Please enter a valid 10-digit mobile number." }, { status: 400 });
    }
    if (!/^\d{4,6}$/.test(rawMpin)) {
      return NextResponse.json({ error: "MPIN must be 4 to 6 digits." }, { status: 400 });
    }

    const q = query(
      collection(db, "staff_accounts"),
      where("normalizedMobile", "==", normalizedMobile)
    );
    const snap = await getDocs(q);

    if (snap.empty) {
      return NextResponse.json({ error: "Invalid mobile number or MPIN." }, { status: 401 });
    }

    const expectedHash = await hashMpin(normalizedMobile, rawMpin);
    let matchedDoc: { id: string; data: Record<string, unknown> } | null = null;

    snap.forEach((d) => {
      const data = d.data() as Record<string, unknown>;
      if (data.mpinHash === expectedHash) {
        matchedDoc = { id: d.id, data };
      }
    });

    if (!matchedDoc) {
      return NextResponse.json({ error: "Invalid mobile number or MPIN." }, { status: 401 });
    }

    const staffDoc = matchedDoc as { id: string; data: Record<string, unknown> };
    if (staffDoc.data.status !== "active") {
      return NextResponse.json(
        { error: "Your staff account is inactive. Please contact Admin." },
        { status: 403 }
      );
    }

    const permissions = (staffDoc.data.permissions || {}) as PagePermissionsMap;
    const assignedKeys = Object.keys(permissions);
    if (assignedKeys.length === 0) {
      return NextResponse.json(
        { error: "No pages are assigned to your staff account. Contact Admin." },
        { status: 403 }
      );
    }

    const sessionUser = {
      role: "staff" as const,
      id: staffDoc.id,
      name: String(staffDoc.data.name || "Staff"),
      mobile: String(staffDoc.data.mobile || normalizedMobile),
      permissions,
    };

    // Update lastLoginAt in background without blocking login response
    updateDoc(doc(db, "staff_accounts", staffDoc.id), {
      lastLoginAt: new Date().toISOString(),
    }).catch(() => {});

    const token = await signSessionToken(sessionUser);
    const redirectTo = getDefaultLandingRoute("staff", permissions);

    const res = NextResponse.json({
      ok: true,
      user: sessionUser,
      redirectTo,
    });

    res.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: req.nextUrl.protocol === "https:",
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
    });

    return res;
  } catch (err) {
    console.error("Staff login error:", err);
    return NextResponse.json({ error: "Staff authentication failed." }, { status: 500 });
  }
}
