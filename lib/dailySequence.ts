import { doc, runTransaction } from "firebase/firestore";
import { db } from "@/lib/firebase";

export type DailyCounterType = "barcodes" | "purchases" | "bills" | "returns" | "exchanges";

/**
 * Returns today's local date formatted as DDMMYYYY (e.g., "07122026").
 */
export function getTodayDDMMYYYY(date: Date = new Date()): string {
  const dd = String(date.getDate()).padStart(2, "0");
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const yyyy = String(date.getFullYear());
  return `${dd}${mm}${yyyy}`;
}

/**
 * Atomically allocates `count` sequential IDs for the given counter type on the current day.
 * Format: `${DDMMYYYY}${serial}` where serial starts at 1 every day and increments 1..n.
 */
export async function allocateDailySerials(
  counterType: DailyCounterType,
  count = 1,
  date: Date = new Date()
): Promise<{
  dateKey: string;
  startSerial: number;
  endSerial: number;
  values: string[];
}> {
  const safeCount = Math.max(1, Math.min(5000, Math.floor(count)));
  const dateKey = getTodayDDMMYYYY(date);
  const counterRef = doc(db, "daily_counters", `${counterType}_${dateKey}`);

  const { startSerial, endSerial } = await runTransaction(db, async (tx) => {
    const snap = await tx.get(counterRef);
    const prevSerial = snap.exists() ? Math.max(0, Number(snap.data()?.lastSerial) || 0) : 0;
    const nextStart = prevSerial + 1;
    const nextEnd = prevSerial + safeCount;

    tx.set(
      counterRef,
      {
        type: counterType,
        dateKey,
        lastSerial: nextEnd,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );

    return { startSerial: nextStart, endSerial: nextEnd };
  });

  const values: string[] = [];
  for (let s = startSerial; s <= endSerial; s++) {
    values.push(`${dateKey}${s}`);
  }

  return { dateKey, startSerial, endSerial, values };
}

/**
 * Allocates a single daily sequential ID in DDMMYYYYserial format (1..n per day).
 */
export async function allocateSingleDailyId(
  counterType: DailyCounterType,
  date: Date = new Date()
): Promise<string> {
  const res = await allocateDailySerials(counterType, 1, date);
  return res.values[0];
}
