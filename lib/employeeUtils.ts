import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
} from "firebase/firestore";
import { db } from "@/lib/firebase";

/**
 * Utility functions for Employee Manager module
 */

const EMPLOYEE_COUNTER_DOC = () => doc(db, "daily_counters", "employees_seq");

async function findMaxExistingSmallEmployeeId(): Promise<number> {
  try {
    const snap = await getDocs(query(collection(db, "employees"), limit(500)));
    let maxId = 0;
    snap.docs.forEach((d) => {
      const raw = String(d.data()?.employeeId || "").trim();
      if (/^[0-9]+$/.test(raw)) {
        const parsed = parseInt(raw, 10);
        // Ignore legacy random 8-digit IDs (>= 100000) so sequential IDs cleanly start 1..n
        if (parsed >= 1 && parsed < 100000 && parsed > maxId) {
          maxId = parsed;
        }
      }
    });
    return maxId;
  } catch {
    return 0;
  }
}

/**
 * Peeks the next sequential Employee ID (1, 2, 3...) without incrementing the counter.
 */
export async function peekNextSequentialEmployeeId(): Promise<string> {
  try {
    const [counterSnap, maxExisting] = await Promise.all([
      getDoc(EMPLOYEE_COUNTER_DOC()),
      findMaxExistingSmallEmployeeId(),
    ]);
    const counterSerial = counterSnap.exists()
      ? Number(counterSnap.data()?.lastSerial || 0)
      : 0;
    return String(Math.max(counterSerial, maxExisting) + 1);
  } catch {
    return "1";
  }
}

/**
 * Atomically allocates sequential Employee IDs starting from 1..n.
 */
export async function allocateSequentialEmployeeIds(count = 1): Promise<string[]> {
  const safeCount = Math.max(1, Math.floor(count));
  const maxExisting = await findMaxExistingSmallEmployeeId();
  const ref = EMPLOYEE_COUNTER_DOC();

  const startSerial = await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const prev = snap.exists() ? Number(snap.data()?.lastSerial || 0) : 0;
    const base = Math.max(prev, maxExisting);
    const nextEnd = base + safeCount;
    tx.set(
      ref,
      {
        counterType: "employees_seq",
        lastSerial: nextEnd,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
    return base + 1;
  });

  return Array.from({ length: safeCount }, (_, i) => String(startSerial + i));
}

/**
 * Ensures the sequential employee counter advances past a newly saved numeric ID (< 100000).
 */
export async function bumpSequentialEmployeeCounter(employeeId: string): Promise<void> {
  const clean = employeeId.trim();
  if (!/^[0-9]+$/.test(clean)) return;
  const num = parseInt(clean, 10);
  if (!num || num >= 100000) return;

  const ref = EMPLOYEE_COUNTER_DOC();
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const prev = snap.exists() ? Number(snap.data()?.lastSerial || 0) : 0;
    if (num > prev) {
      tx.set(
        ref,
        {
          counterType: "employees_seq",
          lastSerial: num,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
    }
  });
}

// Upload a single file to ImageKit via our Next.js API route
export async function uploadFileToImageKit(
  file: File, 
  folder: string = "/employees", 
  customFileName?: string
): Promise<{ url: string; fileId?: string; name: string }> {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("folder", folder);
  if (customFileName) {
    formData.append("fileName", customFileName);
  } else {
    const ext = file.name.split(".").pop() || "jpg";
    formData.append("fileName", `emp_${Date.now()}_${Math.random().toString(36).slice(-4)}.${ext}`);
  }

  const res = await fetch("/api/upload", {
    method: "POST",
    body: formData,
  });

  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.error || "Failed to upload file to ImageKit");
  }

  return {
    url: data.url,
    fileId: data.fileId,
    name: data.name,
  };
}

// Format Currency
export function formatINR(val: number | undefined | null): string {
  if (val === undefined || val === null || isNaN(val)) return "₹0";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(val);
}

// Common Indian Retail roles
export const EMPLOYEE_ROLES = [
  "Cashier",
  "Store Manager",
  "Assistant Manager",
  "Sales Executive",
  "Inventory Supervisor",
  "Billing Clerk",
  "Master Tailor",
  "Fashion Consultant",
  "Accountant",
  "Security Officer",
  "Store Helper",
  "Delivery Partner"
];
