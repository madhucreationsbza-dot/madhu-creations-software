import { NextRequest, NextResponse } from "next/server";
import { collection, doc, getDoc, getDocs, limit, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import type { SettledBill } from "@/lib/salesTypes";
import { mergeStoreSettings } from "@/lib/storeSettingsTypes";

async function fetchLogoAsDataUrl(logoUrl: string): Promise<string | null> {
  const trimmed = logoUrl.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("data:")) return trimmed;

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    const isAllowed =
      parsed.protocol === "https:" && (host === "ik.imagekit.io" || host.endsWith(".imagekit.io"));
    if (!isAllowed) return null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    try {
      const upstream = await fetch(parsed.toString(), {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!upstream.ok) return null;
      const contentType = upstream.headers.get("content-type") || "image/png";
      const arrayBuf = await upstream.arrayBuffer();
      const base64 = Buffer.from(arrayBuf).toString("base64");
      return `data:${contentType};base64,${base64}`;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ invoiceid: string }> }
) {
  try {
    const { invoiceid } = await context.params;
    const rawId = decodeURIComponent(invoiceid || "").trim();
    if (!rawId) {
      return NextResponse.json({ error: "Invoice ID is required." }, { status: 400 });
    }

    // 1. Lookup settled bill in Firestore by billNo (primary), then doc id fallback
    let matchedBill: SettledBill | null = null;
    const byBillNoSnap = await getDocs(
      query(collection(db, "sales"), where("billNo", "==", rawId), limit(1))
    );

    if (!byBillNoSnap.empty) {
      const docSnap = byBillNoSnap.docs[0];
      matchedBill = { ...(docSnap.data() as Omit<SettledBill, "id">), id: docSnap.id };
    } else {
      const byDocSnap = await getDoc(doc(db, "sales", rawId));
      if (byDocSnap.exists()) {
        matchedBill = { ...(byDocSnap.data() as Omit<SettledBill, "id">), id: byDocSnap.id };
      }
    }

    if (!matchedBill) {
      return NextResponse.json(
        { error: `No invoice found for bill number "${rawId}".` },
        { status: 404 }
      );
    }

    // 2. Load store business settings & logo
    let settings = mergeStoreSettings(null);
    try {
      const settingsSnap = await getDoc(doc(db, "settings", "businessConfig"));
      if (settingsSnap.exists()) {
        settings = mergeStoreSettings(settingsSnap.data());
      }
    } catch {
      // Fall back to default store settings
    }

    const activeLogoUrl = settings.thermal.showLogo !== false ? settings.thermal.logoUrl : "";
    const logoDataUrl = activeLogoUrl ? await fetchLogoAsDataUrl(activeLogoUrl) : null;

    return NextResponse.json({
      bill: matchedBill,
      settings,
      logoDataUrl,
    });
  } catch (err) {
    console.error("Failed to fetch public invoice:", err);
    return NextResponse.json(
      { error: "Unable to load invoice details right now." },
      { status: 500 }
    );
  }
}
