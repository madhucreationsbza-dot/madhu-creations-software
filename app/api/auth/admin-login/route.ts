import { NextRequest, NextResponse } from "next/server";
import { doc, setDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { SESSION_COOKIE_NAME, SESSION_TTL_SECONDS, signSessionToken } from "@/lib/session";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { idToken?: string };
    const idToken = body?.idToken?.trim();

    if (!idToken) {
      return NextResponse.json({ error: "Missing Firebase ID token." }, { status: 400 });
    }

    const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY?.trim().replace(/^["']|["']$/g, "").trim();
    if (!apiKey) {
      return NextResponse.json({ error: "Firebase API key is not configured." }, { status: 500 });
    }

    const lookupRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
      }
    );

    const lookupData = (await lookupRes.json()) as {
      users?: Array<{
        localId: string;
        email?: string;
        displayName?: string;
        disabled?: boolean;
      }>;
      error?: { message?: string };
    };

    if (!lookupRes.ok || !lookupData.users || lookupData.users.length === 0) {
      return NextResponse.json(
        { error: lookupData.error?.message || "Invalid or expired Firebase credentials." },
        { status: 401 }
      );
    }

    const firebaseUser = lookupData.users[0];
    if (firebaseUser.disabled) {
      return NextResponse.json({ error: "This admin account is disabled." }, { status: 403 });
    }

    const sessionUser = {
      role: "admin" as const,
      id: firebaseUser.localId,
      name: firebaseUser.displayName?.trim() || firebaseUser.email?.split("@")[0] || "Admin",
      email: firebaseUser.email || "",
      permissions: {},
    };

    if (firebaseUser.email) {
      setDoc(
        doc(db, "settings", "businessConfig"),
        { adminLoginEmail: firebaseUser.email },
        { merge: true }
      ).catch(() => {});
    }

    const token = await signSessionToken(sessionUser);
    const res = NextResponse.json({
      ok: true,
      user: sessionUser,
      redirectTo: "/dashboard",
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
    console.error("Admin login error:", err);
    return NextResponse.json({ error: "Authentication failed." }, { status: 500 });
  }
}
