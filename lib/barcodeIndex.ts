import {
  doc,
  writeBatch,
  type Firestore,
} from "firebase/firestore";

export interface BarcodeIndexEntry {
  barcode: string;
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
