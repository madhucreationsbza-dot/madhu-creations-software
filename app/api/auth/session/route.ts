import { NextRequest, NextResponse } from "next/server";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import type { PagePermissionsMap } from "@/lib/permissions";
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  signSessionToken,
  verifySessionToken,
} from "@/lib/session";

export async function GET(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = await verifySessionToken(token);

  if (!session) {
    return NextResponse.json({ authenticated: false, user: null }, { status: 401 });
  }

  // For staff users, re-verify live status & permissions from Firestore
  if (session.role === "staff") {
    try {
      const snap = await getDoc(doc(db, "staff_accounts", session.id));
      if (!snap.exists()) {
        const res = NextResponse.json({ authenticated: false, user: null }, { status: 401 });
        res.cookies.delete(SESSION_COOKIE_NAME);
        return res;
      }

      const data = snap.data() as Record<string, unknown>;
      if (data.status !== "active") {
        const res = NextResponse.json({ authenticated: false, user: null }, { status: 401 });
        res.cookies.delete(SESSION_COOKIE_NAME);
        return res;
      }

      const latestPermissions = (data.permissions || {}) as PagePermissionsMap;
      const latestName = String(data.name || session.name);
      const latestMobile = String(data.mobile || session.mobile || "");

      const permsChanged =
        JSON.stringify(latestPermissions) !== JSON.stringify(session.permissions) ||
        latestName !== session.name;

      const updatedUser = {
        role: "staff" as const,
        id: session.id,
        name: latestName,
        mobile: latestMobile,
        permissions: latestPermissions,
      };

      const res = NextResponse.json({
        authenticated: true,
        user: updatedUser,
      });

      if (permsChanged) {
        const freshToken = await signSessionToken(updatedUser);
        res.cookies.set(SESSION_COOKIE_NAME, freshToken, {
          httpOnly: true,
          sameSite: "lax",
          secure: req.nextUrl.protocol === "https:",
          path: "/",
          maxAge: SESSION_TTL_SECONDS,
        });
      }

      return res;
    } catch (err) {
      console.warn("Session refresh notice:", err);
      // Fallback to signed token claims if transient Firestore error
    }
  }

  return NextResponse.json({
    authenticated: true,
    user: {
      role: session.role,
      id: session.id,
      name: session.name,
      email: session.email,
      mobile: session.mobile,
      permissions: session.permissions,
    },
  });
}
