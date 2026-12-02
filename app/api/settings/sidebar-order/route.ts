import { NextRequest, NextResponse } from "next/server";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/session";
import { SidebarOrderConfig, normalizeSidebarOrder } from "@/lib/sidebarOrder";

const SETTINGS_COLLECTION = "settings";
const SIDEBAR_ORDER_DOC_ID = "sidebarOrder";

export async function GET(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = await verifySessionToken(token);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const snap = await getDoc(doc(db, SETTINGS_COLLECTION, SIDEBAR_ORDER_DOC_ID));
    const order = snap.exists()
      ? normalizeSidebarOrder(snap.data() as Partial<SidebarOrderConfig>)
      : normalizeSidebarOrder();
    return NextResponse.json({ order });
  } catch (err) {
    console.warn("Error fetching sidebar order:", err);
    return NextResponse.json({ order: normalizeSidebarOrder() });
  }
}

export async function POST(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = await verifySessionToken(token);

  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (session.role !== "admin") {
    return NextResponse.json(
      { error: "Forbidden: Only Admin can modify sidebar menu order." },
      { status: 403 }
    );
  }

  try {
    const body = (await req.json()) as Partial<SidebarOrderConfig>;
    const normalized: SidebarOrderConfig = {
      ...normalizeSidebarOrder(body),
      updatedAt: new Date().toISOString(),
    };

    await setDoc(doc(db, SETTINGS_COLLECTION, SIDEBAR_ORDER_DOC_ID), normalized, { merge: true });
    return NextResponse.json({ ok: true, order: normalized });
  } catch (err) {
    console.error("Failed to save sidebar order:", err);
    return NextResponse.json({ error: "Failed to save sidebar order." }, { status: 500 });
  }
}
