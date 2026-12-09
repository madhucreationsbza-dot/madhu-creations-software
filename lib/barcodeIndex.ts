import {
  arrayRemove,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  where,
  writeBatch,
  type Firestore,
} from "firebase/firestore";

export type BarcodeLifecycleStatus = "available" | "reserved" | "sold";

export interface BarcodeIndexEntry {
  barcode: string;
  status?: BarcodeLifecycleStatus;
  purchaseId: string;
  purchaseNo: string;
  hasVariant: boolean;
  shortcode: string;
  productId: string;
  productSku: string;
  productName: string;
  categoryId: string;
  categoryName: string;
  brand: string;
  size: string;
  color: string;
  design: string;
  listPrice: number;
  discountRupees: number;
  salePrice: number;
  createdAt: string;
}

export function getBarcodeDocId(rawBarcode: string): string {
  return rawBarcode.trim().replace(/\//g, "_");
}

/**
 * Indexes each unique barcode as a lightweight O(1) Firestore document (`barcode_index/{barcode}`)
 * so POS and Return/Exchange scans resolve via a single `getDoc()` without transferring large arrays.
 */
export async function writeBarcodeIndexEntries(
  db: Firestore,
  barcodes: string[],
  meta: Omit<BarcodeIndexEntry, "barcode">
): Promise<void> {
  if (!Array.isArray(barcodes) || barcodes.length === 0) return;

  const CHUNK_SIZE = 450;
  const commits: Array<Promise<void>> = [];

  for (let i = 0; i < barcodes.length; i += CHUNK_SIZE) {
    const slice = barcodes.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const rawBc of slice) {
      const barcode = String(rawBc || "").trim();
      if (!barcode) continue;
      const ref = doc(db, "barcode_index", getBarcodeDocId(barcode));
      const payload: BarcodeIndexEntry = {
        barcode,
        status: "available",
        ...meta,
      };
      batch.set(ref, payload);
    }
    commits.push(batch.commit());
  }

  await Promise.all(commits);
}

/**
 * Removes O(1) barcode index entries when a purchase is deleted.
 */
export async function deleteBarcodeIndexEntries(
  db: Firestore,
  barcodes: string[]
): Promise<void> {
  if (!Array.isArray(barcodes) || barcodes.length === 0) return;

  const CHUNK_SIZE = 450;
  const commits: Array<Promise<void>> = [];

  for (let i = 0; i < barcodes.length; i += CHUNK_SIZE) {
    const slice = barcodes.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const rawBc of slice) {
      const barcode = String(rawBc || "").trim();
      if (!barcode) continue;
      batch.delete(doc(db, "barcode_index", getBarcodeDocId(barcode)));
    }
    commits.push(batch.commit());
  }

  await Promise.all(commits);
}

/**
 * Marks scanned barcodes as Reserved in POS so other sessions cannot scan them while in an active cart.
 */
export async function reserveBarcodesInPos(
  db: Firestore,
  entries: Array<{
    barcode: string;
    productId?: string;
    productTitle?: string;
    shortcode?: string;
  }>
): Promise<void> {
  if (!Array.isArray(entries) || entries.length === 0) return;
  const nowIso = new Date().toISOString();
  const CHUNK_SIZE = 200;

  for (let i = 0; i < entries.length; i += CHUNK_SIZE) {
    const slice = entries.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const entry of slice) {
      const barcode = String(entry.barcode || "").trim();
      if (!barcode) continue;
      const safeId = getBarcodeDocId(barcode);
      batch.set(doc(db, "reserved_barcodes", safeId), {
        barcode,
        productId: entry.productId || "",
        productTitle: entry.productTitle || "",
        shortcode: entry.shortcode || "",
        status: "reserved",
        reservedAt: nowIso,
      });
      batch.set(
        doc(db, "barcode_index", safeId),
        { barcode, status: "reserved", updatedAt: nowIso },
        { merge: true }
      );
    }
    await batch.commit();
  }
}

/**
 * Releases POS barcode reservations back to Available when removed from POS cart or draft discarded.
 */
export async function releaseReservedBarcodes(
  db: Firestore,
  barcodes: string[]
): Promise<void> {
  const cleanList = Array.from(
    new Set((barcodes || []).map((b) => String(b || "").trim()).filter(Boolean))
  );
  if (cleanList.length === 0) return;

  const nowIso = new Date().toISOString();
  const CHUNK_SIZE = 200;

  for (let i = 0; i < cleanList.length; i += CHUNK_SIZE) {
    const slice = cleanList.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const barcode of slice) {
      const safeId = getBarcodeDocId(barcode);
      batch.delete(doc(db, "reserved_barcodes", safeId));
      batch.set(
        doc(db, "barcode_index", safeId),
        { barcode, status: "available", updatedAt: nowIso },
        { merge: true }
      );
    }
    await batch.commit();
  }
}

/**
 * Releases sold/used/reserved barcodes back to Available (used when deleting a settled bill or processing returns).
 */
export async function releaseSoldBarcodesToAvailable(
  db: Firestore,
  barcodes: string[]
): Promise<void> {
  const cleanList = Array.from(
    new Set((barcodes || []).map((b) => String(b || "").trim()).filter(Boolean))
  );
  if (cleanList.length === 0) return;

  const nowIso = new Date().toISOString();
  const CHUNK_SIZE = 150;
  const purchaseBarcodesMap = new Map<string, string[]>();

  // Resolve parent purchase IDs via O(1) barcode_index first, falling back to array-contains
  await Promise.all(
    cleanList.map(async (barcode) => {
      const safeId = getBarcodeDocId(barcode);
      try {
        const idxSnap = await getDoc(doc(db, "barcode_index", safeId));
        if (idxSnap.exists()) {
          const purId = String(idxSnap.data()?.purchaseId || "");
          if (purId) {
            const arr = purchaseBarcodesMap.get(purId) || [];
            arr.push(barcode);
            purchaseBarcodesMap.set(purId, arr);
            return;
          }
        }
        const purSnap = await getDocs(
          query(collection(db, "purchases"), where("barcodes", "array-contains", barcode), limit(5))
        );
        purSnap.docs.forEach((pDoc) => {
          const arr = purchaseBarcodesMap.get(pDoc.id) || [];
          arr.push(barcode);
          purchaseBarcodesMap.set(pDoc.id, arr);
        });
      } catch {
        // Non-blocking per-barcode lookup
      }
    })
  );

  for (let i = 0; i < cleanList.length; i += CHUNK_SIZE) {
    const slice = cleanList.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const barcode of slice) {
      const safeId = getBarcodeDocId(barcode);
      batch.delete(doc(db, "used_barcodes", safeId));
      batch.delete(doc(db, "reserved_barcodes", safeId));
      batch.set(
        doc(db, "barcode_index", safeId),
        { barcode, status: "available", updatedAt: nowIso },
        { merge: true }
      );
    }
    await batch.commit();
  }

  // Pull barcodes out of purchases.usedBarcodes so Purchase & ProductDetail history stay in sync
  for (const [purId, bcList] of purchaseBarcodesMap.entries()) {
    try {
      const purRef = doc(db, "purchases", purId);
      const batch = writeBatch(db);
      batch.update(purRef, {
        usedBarcodes: arrayRemove(...bcList),
        updatedAt: nowIso,
      });
      await batch.commit();
    } catch {
      // Non-blocking
    }
  }
}

