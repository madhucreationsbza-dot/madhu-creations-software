import {
  addDoc,
  arrayRemove,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { getStoreSettings } from "@/lib/storeSettings";
import { allocateSingleDailyId } from "@/lib/dailySequence";
import {
  getBarcodeDocId,
  releaseSoldBarcodesToAvailable,
  type BarcodeIndexEntry,
} from "@/lib/barcodeIndex";
import { sanitizeForFirestore } from "@/lib/salesTypes";

export interface ReturnExchangeLineItem {
  lineId: string;
  productId: string;
  variantId?: string;
  title: string;
  barcode: string;
  brand?: string;
  size?: string;
  color?: string;
  design?: string;
  quantity: number;
  purchasedQuantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface ReturnRecord {
  id: string;
  returnNo: string;
  billId: string;
  billNo: string;
  customerId?: string;
  customerCode?: string;
  customerName: string;
  customerMobile: string;
  store: string;
  hasBarcode?: boolean;
  barcode?: string;
  productId?: string;
  productName?: string;
  items: ReturnExchangeLineItem[];
  totalQuantity: number;
  totalAmount: number;
  reason: string;
  notes?: string;
  stockRestored: boolean;
  barcodeRestored?: boolean;
  createdAt: string;
  timestamp: number;
}

export interface ExchangeRecord {
  id: string;
  exchangeNo: string;
  billId: string;
  billNo: string;
  customerId?: string;
  customerCode?: string;
  customerName: string;
  customerMobile: string;
  store: string;
  hasBarcode?: boolean;
  barcode?: string;
  productId?: string;
  productName?: string;
  items: ReturnExchangeLineItem[];
  totalQuantity: number;
  exchangeValue: number;
  reason: string;
  notes?: string;
  stockRestored: boolean;
  barcodeRestored?: boolean;
  status: "available" | "redeemed";
  redeemedBillId?: string;
  redeemedBillNo?: string;
  redeemedAmount?: number;
  cashRefundedToCustomer?: number;
  redeemedAt?: string;
  createdAt: string;
  timestamp: number;
}

export const RETURN_REASONS = [
  "Defective / Damaged Item",
  "Size / Fit Issue",
  "Wrong Item Billed",
  "Quality Not Satisfactory",
  "Customer Changed Mind",
  "Other",
];

export const EXCHANGE_REASONS = [
  "Size / Fit Swap",
  "Color / Design Change",
  "Defective / Damaged Replacement",
  "Product Upgrade",
  "Wrong Item Picked",
  "Other",
];

export function generateReturnNumber(): string {
  const now = new Date();
  const yy = now.getFullYear().toString().slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `RET-${yy}${mm}-${rand}`;
}

export function generateExchangeNumber(): string {
  const now = new Date();
  const yy = now.getFullYear().toString().slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `EXC-${yy}${mm}-${rand}`;
}

export function getActiveStoreLabel(fallback = "Main Branch"): string {
  return getStoreSettings().invoice.defaultStoreLabel?.trim() || fallback;
}

interface StoredAllocation {
  locationId?: string;
  locationName?: string;
  type?: string;
  quantity?: number;
}

interface StoredVariant {
  id: string;
  totalStock?: number;
  inventory?: StoredAllocation[];
  [key: string]: unknown;
}

export interface StockQuantityDelta {
  productId: string;
  variantId?: string;
  quantityDelta: number;
}

export function computeStockDeltas(
  prevItems: ReturnExchangeLineItem[],
  nextItems: ReturnExchangeLineItem[]
): StockQuantityDelta[] {
  const map = new Map<string, StockQuantityDelta>();

  const addDelta = (productId: string, variantId: string | undefined, delta: number) => {
    if (!productId || delta === 0) return;
    const key = `${productId}__${variantId || ""}`;
    const cur = map.get(key);
    if (cur) {
      cur.quantityDelta += delta;
    } else {
      map.set(key, { productId, ...(variantId ? { variantId } : {}), quantityDelta: delta });
    }
  };

  for (const item of nextItems) {
    addDelta(item.productId, item.variantId, Number(item.quantity) || 0);
  }
  for (const item of prevItems) {
    addDelta(item.productId, item.variantId, -(Number(item.quantity) || 0));
  }

  return Array.from(map.values()).filter((d) => d.quantityDelta !== 0);
}

function adjustQtyInInventoryList(
  inventory: StoredAllocation[] | undefined,
  qtyDelta: number,
  preferredStoreName: string
): StoredAllocation[] | undefined {
  if (!Array.isArray(inventory) || inventory.length === 0) return inventory;

  const copy = inventory.map((entry) => ({ ...entry }));
  const targetLower = preferredStoreName.trim().toLowerCase();
  let idx = copy.findIndex(
    (entry) => (entry.locationName || "").trim().toLowerCase() === targetLower
  );
  if (idx === -1) {
    idx = copy.findIndex((entry) => entry.type === "store");
  }
  if (idx === -1) idx = 0;

  copy[idx] = {
    ...copy[idx],
    quantity: Math.max(0, (Number(copy[idx].quantity) || 0) + qtyDelta),
  };
  return copy;
}

/**
 * Adjusts product (and matching variant/store allocation) stock by signed quantity deltas.
 * Positive deltas restore/add units; negative deltas reverse/subtract units (clamped >= 0).
 */
export async function adjustItemsStock(
  deltas: StockQuantityDelta[],
  preferredStoreName: string
): Promise<{ updatedProducts: number; netUnitsDelta: number }> {
  let updatedProducts = 0;
  let netUnitsDelta = 0;

  const byProduct = new Map<string, StockQuantityDelta[]>();
  for (const d of deltas) {
    if (!d.productId || d.quantityDelta === 0) continue;
    const list = byProduct.get(d.productId) || [];
    list.push(d);
    byProduct.set(d.productId, list);
  }

  for (const [productId, prodDeltas] of byProduct.entries()) {
    try {
      const productRef = doc(db, "products", productId);
      const snap = await getDoc(productRef);
      if (!snap.exists()) continue;

      const data = snap.data() as Record<string, unknown>;
      const existingVariants = Array.isArray(data.variants)
        ? (data.variants as StoredVariant[])
        : null;

      let totalDeltaForProduct = 0;

      if (existingVariants && existingVariants.length > 0 && prodDeltas.some((d) => d.variantId)) {
        const updatedVariants = existingVariants.map((variant) => {
          const matchingDelta = prodDeltas
            .filter((d) => d.variantId === variant.id)
            .reduce((sum, d) => sum + d.quantityDelta, 0);
          if (matchingDelta === 0) return variant;

          totalDeltaForProduct += matchingDelta;
          const updatedVarInv = adjustQtyInInventoryList(
            variant.inventory,
            matchingDelta,
            preferredStoreName
          );
          const nextVarTotal =
            updatedVarInv && updatedVarInv.length > 0
              ? updatedVarInv.reduce((s, e) => s + (Number(e.quantity) || 0), 0)
              : Math.max(0, (Number(variant.totalStock) || 0) + matchingDelta);

          return {
            ...variant,
            ...(updatedVarInv ? { inventory: updatedVarInv } : {}),
            totalStock: nextVarTotal,
          };
        });

        const nonVariantDelta = prodDeltas
          .filter((d) => !d.variantId)
          .reduce((sum, d) => sum + d.quantityDelta, 0);
        totalDeltaForProduct += nonVariantDelta;

        const nextOverallStock = Math.max(
          0,
          updatedVariants.reduce((sum, v) => sum + (Number(v.totalStock) || 0), 0) + nonVariantDelta
        );

        await updateDoc(productRef, {
          variants: updatedVariants,
          totalStock: nextOverallStock,
          updatedAt: new Date().toISOString(),
        });
      } else {
        const deltaSum = prodDeltas.reduce((sum, d) => sum + d.quantityDelta, 0);
        totalDeltaForProduct = deltaSum;
        const currentInv = Array.isArray(data.inventory)
          ? (data.inventory as StoredAllocation[])
          : undefined;
        const updatedInv = adjustQtyInInventoryList(currentInv, deltaSum, preferredStoreName);
        const nextTotal =
          updatedInv && updatedInv.length > 0
            ? updatedInv.reduce((s, e) => s + (Number(e.quantity) || 0), 0)
            : Math.max(0, (Number(data.totalStock) || 0) + deltaSum);

        await updateDoc(productRef, {
          ...(updatedInv ? { inventory: updatedInv } : {}),
          totalStock: nextTotal,
          updatedAt: new Date().toISOString(),
        });
      }

      if (totalDeltaForProduct !== 0) {
        updatedProducts += 1;
        netUnitsDelta += totalDeltaForProduct;
      }
    } catch (err) {
      console.warn(`Failed to adjust stock for product ${productId}:`, err);
    }
  }

  return { updatedProducts, netUnitsDelta };
}

/**
 * Adds returned/exchanged quantities back to product (and matching variant/store allocation) stock.
 */
export async function restoreItemsToStock(
  items: ReturnExchangeLineItem[],
  preferredStoreName: string
): Promise<{ updatedProducts: number; restoredUnits: number }> {
  const { updatedProducts, netUnitsDelta } = await adjustItemsStock(
    items.map((item) => ({
      productId: item.productId,
      ...(item.variantId ? { variantId: item.variantId } : {}),
      quantityDelta: Number(item.quantity) || 0,
    })),
    preferredStoreName
  );
  return { updatedProducts, restoredUnits: netUnitsDelta };
}

export interface ScannedBarcodeLookupResult {
  barcode: string;
  source: "purchase" | "product";
  purchaseId?: string;
  purchaseNo?: string;
  shortcode?: string;
  productId: string;
  productSku?: string;
  productName: string;
  hasVariant?: boolean;
  brand: string;
  size: string;
  color: string;
  design: string;
  listPrice: number;
  saleRate?: number;
  additionalDiscountPerUnit?: number;
  salePrice: number;
  discountable?: boolean;
  isUsed: boolean;
  billId?: string;
  billNo?: string;
  usedAt?: string;
  customerId?: string;
  customerCode?: string;
  customerName?: string;
  customerMobile?: string;
}

/**
 * Looks up a scanned barcode across used_barcodes, purchases, sales, and products
 * so the return/exchange flow accurately restores the exact discounted net amount
 * the customer paid on the original sale bill.
 */
export async function lookupBarcodeForReturnExchange(
  rawCode: string
): Promise<ScannedBarcodeLookupResult | null> {
  const code = rawCode.trim();
  if (!code) return null;
  const codeLower = code.toLowerCase();

  const safeDocId = getBarcodeDocId(code);
  const [usedSnap, indexSnap] = await Promise.all([
    getDoc(doc(db, "used_barcodes", safeDocId)),
    getDoc(doc(db, "barcode_index", safeDocId)),
  ]);

  let purDocId = "";
  let purData: Record<string, unknown> | null = null;
  if (indexSnap.exists()) {
    const idx = indexSnap.data() as BarcodeIndexEntry;
    purDocId = idx.purchaseId;
    purData = { ...idx } as unknown as Record<string, unknown>;
  } else {
    const purSnap = await getDocs(
      query(collection(db, "purchases"), where("barcodes", "array-contains", code), limit(1))
    );
    if (!purSnap.empty) {
      purDocId = purSnap.docs[0].id;
      purData = purSnap.docs[0].data() as Record<string, unknown>;
    }
  }

  const usedData = usedSnap.exists() ? (usedSnap.data() as Record<string, unknown>) : null;

  const billId = usedData && typeof usedData.billId === "string" ? usedData.billId : "";
  let billNo = usedData && typeof usedData.billNo === "string" ? usedData.billNo : "";
  const usedAt = usedData && typeof usedData.usedAt === "string" ? usedData.usedAt : "";
  let customerId = "";
  let customerCode = "";
  let customerName = "";
  let customerMobile = "";

  // Sold pricing details extracted from the original settled bill (if available)
  let soldFromBill = false;
  let soldShortcode = "";
  let soldListPrice = 0;
  let soldRate = 0;
  let soldAddDiscPerUnit = 0;
  let soldNetPaidPerUnit = 0;
  let soldDiscountable = false;

  if (billId) {
    try {
      const billSnap = await getDoc(doc(db, "sales", billId));
      if (billSnap.exists()) {
        const b = billSnap.data() as Record<string, unknown>;
        billNo = String(b.billNo || billNo || "");
        const cust = b.customer as Record<string, unknown> | null | undefined;
        if (cust) {
          customerId = String(cust.id || "");
          customerCode = String(cust.customerCode || "");
          customerName = String(cust.customerName || "");
          customerMobile = String(cust.mobile || "");
        }

        const rawItems = Array.isArray(b.items) ? (b.items as Record<string, unknown>[]) : [];
        const saleLines = rawItems.filter(
          (it) => it.lineType !== "return" && it.lineType !== "exchange"
        );

        const targetProdId = String(purData?.productId || usedData?.productId || "");
        const matchedSoldItem =
          saleLines.find((it) => {
            const bcs = Array.isArray(it.scannedBarcodes)
              ? it.scannedBarcodes.map((x) => String(x).trim().toLowerCase())
              : [];
            return bcs.includes(codeLower);
          }) ||
          saleLines.find((it) => String(it.barcode || "").trim().toLowerCase() === codeLower) ||
          (targetProdId
            ? saleLines.find((it) => String(it.productId || "") === targetProdId)
            : undefined);

        if (matchedSoldItem) {
          soldFromBill = true;
          soldShortcode = String(matchedSoldItem.shortcode || "");
          soldDiscountable = Boolean(matchedSoldItem.discountable);
          const lineQty = Math.max(1, Number(matchedSoldItem.quantity) || 1);
          const fallbackRate = Math.abs(
            Number(purData?.salePrice ?? usedData?.ratePrice ?? usedData?.price ?? 0)
          );
          soldRate = Math.abs(Number(matchedSoldItem.price) || fallbackRate);
          soldListPrice = Math.max(
            0,
            Number(matchedSoldItem.listPrice) || Number(purData?.listPrice) || soldRate
          );
          const lineAddDiscPerUnit =
            Math.max(0, Number(matchedSoldItem.additionalDiscount) || 0) / lineQty;
          const lineExtraDiscPerUnit = Math.max(0, Number(matchedSoldItem.discount) || 0) / lineQty;
          const unitNetAfterLineDisc = Math.max(
            0,
            soldRate - lineAddDiscPerUnit - lineExtraDiscPerUnit
          );

          const billSaleSubtotal = saleLines.reduce((sum, it) => {
            const q = Math.max(1, Number(it.quantity) || 1);
            const p = Math.abs(Number(it.price) || 0);
            const addD = Math.max(0, Number(it.additionalDiscount) || 0);
            const extraD = Math.max(0, Number(it.discount) || 0);
            return sum + Math.max(0, p * q - addD - extraD);
          }, 0);

          const billLevelDisc = Math.max(
            0,
            Number(b.discountAmount) ||
              Number(b.customerDiscountAmount || 0) + Number(b.couponDiscountAmount || 0)
          );
          const unitBillDiscShare =
            billSaleSubtotal > 0 && billLevelDisc > 0
              ? unitNetAfterLineDisc * Math.min(1, billLevelDisc / billSaleSubtotal)
              : 0;

          soldAddDiscPerUnit = Number(
            (lineAddDiscPerUnit + lineExtraDiscPerUnit + unitBillDiscShare).toFixed(2)
          );
          soldNetPaidPerUnit = Math.max(0, Number((soldRate - soldAddDiscPerUnit).toFixed(2)));

          const totalSaleUnits = saleLines.reduce(
            (sum, it) => sum + Math.max(1, Number(it.quantity) || 1),
            0
          );
          if (
            totalSaleUnits === 1 &&
            !b.exchangeAmount &&
            !b.returnDeductionAmount &&
            !b.exchangeItemDeductionAmount &&
            typeof b.totalAmount === "number" &&
            b.totalAmount >= 0 &&
            Math.abs(soldNetPaidPerUnit - b.totalAmount) <= 1
          ) {
            soldNetPaidPerUnit = Number(b.totalAmount);
            soldAddDiscPerUnit = Math.max(0, Number((soldRate - soldNetPaidPerUnit).toFixed(2)));
          }
        }
      }
    } catch {
      // Non-blocking
    }
  }

  if (purDocId && purData) {
    const purUsed = Array.isArray(purData.usedBarcodes)
      ? purData.usedBarcodes.map((x) => String(x).trim().toLowerCase())
      : [];
    const isUsed = Boolean(usedData) || purUsed.includes(codeLower);
    const defaultListPrice = Number(purData.listPrice) || 0;
    const defaultRate = Number(
      purData.salePrice ?? usedData?.ratePrice ?? usedData?.price ?? purData.listPrice ?? 0
    );
    const fallbackAddDisc = Math.max(0, Number(usedData?.additionalDiscount) || 0);
    const resolvedListPrice = soldFromBill ? soldListPrice : defaultListPrice;
    const resolvedRate = soldFromBill ? soldRate : defaultRate;
    const resolvedAddDisc = soldFromBill ? soldAddDiscPerUnit : fallbackAddDisc;
    const resolvedNetPaid = soldFromBill
      ? soldNetPaidPerUnit
      : Math.max(0, Number((resolvedRate - resolvedAddDisc).toFixed(2)));

    return {
      barcode: code,
      source: "purchase",
      purchaseId: purDocId,
      purchaseNo: String(purData.purchaseNo || purDocId),
      shortcode: String(purData.shortcode || soldShortcode || ""),
      productId: String(purData.productId || (usedData?.productId as string) || ""),
      productSku: String(purData.productSku || ""),
      productName: String(
        purData.productName || (usedData?.productTitle as string) || "Untitled Product"
      ),
      hasVariant: Boolean(
        purData.hasVariant ?? (purData.brand || purData.size || purData.color || purData.design)
      ),
      brand: String(purData.brand || ""),
      size: String(purData.size || ""),
      color: String(purData.color || ""),
      design: String(purData.design || ""),
      listPrice: resolvedListPrice,
      saleRate: resolvedRate,
      additionalDiscountPerUnit: resolvedAddDisc,
      salePrice: resolvedNetPaid,
      discountable: soldDiscountable,
      isUsed,
      ...(billId ? { billId } : {}),
      ...(billNo ? { billNo } : {}),
      ...(usedAt ? { usedAt } : {}),
      ...(customerId ? { customerId } : {}),
      ...(customerCode ? { customerCode } : {}),
      ...(customerName ? { customerName } : {}),
      ...(customerMobile ? { customerMobile } : {}),
    };
  }

  if (usedData) {
    const fallbackRate = Number(usedData.ratePrice ?? usedData.price ?? 0);
    const fallbackAddDisc = Math.max(0, Number(usedData.additionalDiscount) || 0);
    const resolvedListPrice = soldFromBill ? soldListPrice : Math.max(fallbackRate, Number(usedData.price) || 0);
    const resolvedRate = soldFromBill ? soldRate : fallbackRate;
    const resolvedAddDisc = soldFromBill ? soldAddDiscPerUnit : fallbackAddDisc;
    const resolvedNetPaid = soldFromBill
      ? soldNetPaidPerUnit
      : Math.max(0, Number((resolvedRate - resolvedAddDisc).toFixed(2)));

    return {
      barcode: code,
      source: "purchase",
      shortcode: String(usedData.shortcode || soldShortcode || ""),
      productId: String(usedData.productId || ""),
      productName: String(usedData.productTitle || "Returned Item"),
      brand: "",
      size: "",
      color: "",
      design: "",
      listPrice: resolvedListPrice,
      saleRate: resolvedRate,
      additionalDiscountPerUnit: resolvedAddDisc,
      salePrice: resolvedNetPaid,
      discountable: soldDiscountable,
      isUsed: true,
      ...(billId ? { billId } : {}),
      ...(billNo ? { billNo } : {}),
      ...(usedAt ? { usedAt } : {}),
      ...(customerId ? { customerId } : {}),
      ...(customerCode ? { customerCode } : {}),
      ...(customerName ? { customerName } : {}),
      ...(customerMobile ? { customerMobile } : {}),
    };
  }

  // Fallback: check products collection by barcode or sku
  const [bcProdSnap, skuProdSnap] = await Promise.all([
    getDocs(query(collection(db, "products"), where("barcode", "==", code), limit(1))),
    getDocs(query(collection(db, "products"), where("sku", "==", code), limit(1))),
  ]);
  const prodDoc = !bcProdSnap.empty
    ? bcProdSnap.docs[0]
    : !skuProdSnap.empty
      ? skuProdSnap.docs[0]
      : null;

  if (prodDoc) {
    const p = prodDoc.data() as Record<string, unknown>;
    return {
      barcode: code,
      source: "product",
      productId: prodDoc.id,
      productSku: String(p.sku || ""),
      productName: String(p.name || p.title || "Untitled Product"),
      hasVariant: Boolean(p.hasVariants),
      brand: String(p.brandName || ""),
      size: "",
      color: "",
      design: "",
      listPrice: Number(p.listPrice) || 0,
      salePrice: Number(p.salePrice ?? p.listPrice ?? 0),
      isUsed: false,
    };
  }

  return null;
}

/**
 * Releases a barcode from the used ledger (`used_barcodes` and `purchases.usedBarcodes`)
 * so that it becomes Available again for POS billing and Product Details stock count.
 */
export async function releaseBarcodeFromUsedLedger(
  rawCode: string,
  purchaseId?: string
): Promise<boolean> {
  const code = rawCode.trim();
  if (!code) return false;

  const safeDocId = getBarcodeDocId(code);
  try {
    await releaseSoldBarcodesToAvailable(db, [code]);
  } catch {
    try {
      await deleteDoc(doc(db, "used_barcodes", safeDocId));
    } catch {
      // Doc may not exist
    }
  }

  if (purchaseId) {
    try {
      await updateDoc(doc(db, "purchases", purchaseId), {
        usedBarcodes: arrayRemove(code),
        updatedAt: new Date().toISOString(),
      });
    } catch {
      // Non-blocking
    }
  }

  return true;
}

export interface SimpleReturnExchangeInput {
  mode: "return" | "exchange";
  hasBarcode: boolean;
  barcode?: string;
  purchaseId?: string;
  productId: string;
  productName: string;
  brand?: string;
  size?: string;
  color?: string;
  design?: string;
  quantity: number;
  unitPrice: number;
  reason: string;
  notes?: string;
  billId?: string;
  billNo?: string;
  customerId?: string;
  customerCode?: string;
  customerName?: string;
  customerMobile?: string;
}

export async function processSimpleReturnOrExchange(
  input: SimpleReturnExchangeInput
): Promise<{
  recordId: string;
  refNo: string;
  record: ReturnRecord | ExchangeRecord;
}> {
  const qty = Math.max(1, Math.round(Number(input.quantity) || 1));
  const unitPrice = Math.max(0, Number(input.unitPrice) || 0);
  const lineTotal = Number((qty * unitPrice).toFixed(2));
  const storeLabel = getActiveStoreLabel();
  const nowIso = new Date().toISOString();
  const nowTs = Date.now();
  const cleanBarcode = (input.barcode || "").trim();

  // 1. Add quantity back to product stock
  if (input.productId) {
    try {
      const prodRef = doc(db, "products", input.productId);
      const snap = await getDoc(prodRef);
      if (snap.exists()) {
        const data = snap.data() as Record<string, unknown>;
        const currentInv = Array.isArray(data.inventory)
          ? (data.inventory as StoredAllocation[])
          : undefined;
        const updatedInv = adjustQtyInInventoryList(currentInv, qty, storeLabel);
        await updateDoc(prodRef, {
          ...(updatedInv ? { inventory: updatedInv } : {}),
          totalStock: increment(qty),
          updatedAt: nowIso,
        });
      }
    } catch (err) {
      console.warn("Product stock increment notice:", err);
    }
  }

  // 2. Make scanned barcode available again if present
  let barcodeRestored = false;
  if (input.hasBarcode && cleanBarcode) {
    barcodeRestored = await releaseBarcodeFromUsedLedger(cleanBarcode, input.purchaseId);
  }

  const lineItem: ReturnExchangeLineItem = {
    lineId: `re_${nowTs}_${Math.random().toString(36).slice(2, 6)}`,
    productId: input.productId,
    title: input.productName || "Item",
    barcode: cleanBarcode,
    ...(input.brand ? { brand: input.brand } : {}),
    ...(input.size ? { size: input.size } : {}),
    ...(input.color ? { color: input.color } : {}),
    ...(input.design ? { design: input.design } : {}),
    quantity: qty,
    purchasedQuantity: qty,
    unitPrice,
    lineTotal,
  };

  if (input.mode === "exchange") {
    const seq = await allocateSingleDailyId("exchanges");
    const exchangeNo = `EXC-${seq}`;
    const payload = sanitizeForFirestore({
      exchangeNo,
      billId: input.billId || "",
      billNo: input.billNo || "Direct",
      customerId: input.customerId || "",
      customerCode: input.customerCode || "",
      customerName: input.customerName?.trim() || "Walk-in Retail Buyer",
      customerMobile: input.customerMobile?.trim() || "",
      store: storeLabel,
      hasBarcode: input.hasBarcode,
      barcode: cleanBarcode,
      productId: input.productId,
      productName: input.productName,
      items: [lineItem],
      totalQuantity: qty,
      exchangeValue: lineTotal,
      reason: input.reason.trim(),
      notes: (input.notes || "").trim(),
      stockRestored: true,
      barcodeRestored,
      status: "available" as const,
      createdAt: nowIso,
      timestamp: nowTs,
      serverCreated: serverTimestamp(),
    });
    const docRef = await addDoc(collection(db, "exchanges"), payload);
    const saved: ExchangeRecord = { ...(payload as unknown as ExchangeRecord), id: docRef.id };
    return { recordId: docRef.id, refNo: exchangeNo, record: saved };
  }

  const seq = await allocateSingleDailyId("returns");
  const returnNo = `RET-${seq}`;
  const payload = sanitizeForFirestore({
    returnNo,
    billId: input.billId || "",
    billNo: input.billNo || "Direct",
    customerId: input.customerId || "",
    customerCode: input.customerCode || "",
    customerName: input.customerName?.trim() || "Walk-in Retail Buyer",
    customerMobile: input.customerMobile?.trim() || "",
    store: storeLabel,
    hasBarcode: input.hasBarcode,
    barcode: cleanBarcode,
    productId: input.productId,
    productName: input.productName,
    items: [lineItem],
    totalQuantity: qty,
    totalAmount: lineTotal,
    reason: input.reason.trim(),
    notes: (input.notes || "").trim(),
    stockRestored: true,
    barcodeRestored,
    createdAt: nowIso,
    timestamp: nowTs,
    serverCreated: serverTimestamp(),
  });
  const docRef = await addDoc(collection(db, "returns"), payload);
  const saved: ReturnRecord = { ...(payload as unknown as ReturnRecord), id: docRef.id };
  return { recordId: docRef.id, refNo: returnNo, record: saved };
}

export interface PosReturnExchangeCartLineInput {
  productId: string;
  variantId?: string;
  title: string;
  barcode: string;
  scannedBarcodes?: string[];
  brand?: string;
  size?: string;
  color?: string;
  design?: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface PosReturnOrExchangeBillInput {
  mode: "return" | "exchange";
  items: PosReturnExchangeCartLineInput[];
  totalAmount: number;
  reason: string;
  notes?: string;
  billDate?: Date;
  billId?: string;
  billNo?: string;
  markExchangeRedeemed?: boolean;
  cashRefundedToCustomer?: number;
  customerId?: string;
  customerCode?: string;
  customerName?: string;
  customerMobile?: string;
}

/**
 * Processes a full multi-item POS Return Bill or Exchange Bill:
 * 1) Restores returned quantities into product stock
 * 2) Releases every scanned unique barcode back to Available in barcode_index & purchases
 * 3) Saves the ReturnRecord or ExchangeRecord (status: "available") to Firestore
 */
export async function processPosReturnOrExchangeBill(
  input: PosReturnOrExchangeBillInput
): Promise<{
  recordId: string;
  refNo: string;
  record: ReturnRecord | ExchangeRecord;
  releasedBarcodes: string[];
}> {
  const storeLabel = getActiveStoreLabel();
  const targetDate = input.billDate || new Date();
  const nowIso = targetDate.toISOString();
  const nowTs = targetDate.getTime();

  const normalizedItems: ReturnExchangeLineItem[] = input.items.map((item, idx) => {
    const qty = Math.max(1, Math.round(Number(item.quantity) || 1));
    const unitPrice = Math.max(0, Number(item.unitPrice) || 0);
    const lineTotal = Math.max(0, Number(item.lineTotal) || 0);
    const allCodes =
      Array.isArray(item.scannedBarcodes) && item.scannedBarcodes.length > 0
        ? item.scannedBarcodes.map((c) => c.trim()).filter(Boolean)
        : item.barcode?.trim()
          ? [item.barcode.trim()]
          : [];
    return {
      lineId: `re_${nowTs}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      productId: item.productId || "",
      ...(item.variantId ? { variantId: item.variantId } : {}),
      title: item.title || "Item",
      barcode: allCodes.join(", ") || item.barcode || "",
      ...(item.brand ? { brand: item.brand } : {}),
      ...(item.size ? { size: item.size } : {}),
      ...(item.color ? { color: item.color } : {}),
      ...(item.design ? { design: item.design } : {}),
      quantity: qty,
      purchasedQuantity: qty,
      unitPrice,
      lineTotal,
    };
  });

  // 1. Restore product stock across all returned/exchanged items
  const stockDeltas = computeStockDeltas([], normalizedItems);
  if (stockDeltas.length > 0) {
    await adjustItemsStock(stockDeltas, storeLabel);
  }

  // 2. Release every unique scanned barcode back to Available
  const uniqueCodesToRelease = Array.from(
    new Set(
      input.items.flatMap((it) => {
        const list = Array.isArray(it.scannedBarcodes) ? it.scannedBarcodes : [];
        const single = it.barcode?.trim() ? [it.barcode.trim()] : [];
        return [...list, ...single].map((c) => c.trim()).filter(Boolean);
      })
    )
  );
  const releasedBarcodes: string[] = [];
  for (const code of uniqueCodesToRelease) {
    const released = await releaseBarcodeFromUsedLedger(code);
    if (released) releasedBarcodes.push(code);
  }

  const totalQty = normalizedItems.reduce((acc, it) => acc + it.quantity, 0);
  const finalAmount = Math.max(
    0,
    Math.round(
      (Number(input.totalAmount) ||
        normalizedItems.reduce((acc, it) => acc + it.lineTotal, 0)) * 100
    ) / 100
  );
  const firstProduct = normalizedItems[0];
  const summaryProductName =
    normalizedItems.length > 1
      ? `${firstProduct?.title || "Item"} (+${normalizedItems.length - 1} more)`
      : firstProduct?.title || "Item";

  if (input.mode === "exchange") {
    const seq = await allocateSingleDailyId("exchanges", targetDate);
    const exchangeNo = `EXC-${seq}`;
    const isRedeemedImmediate = Boolean(input.markExchangeRedeemed);
    const payload = sanitizeForFirestore({
      exchangeNo,
      billId: input.billId || "",
      billNo: input.billNo || "POS-EXCHANGE",
      customerId: input.customerId || "",
      customerCode: input.customerCode || "",
      customerName: input.customerName?.trim() || "Walk-in Retail Buyer",
      customerMobile: input.customerMobile?.trim() || "",
      store: storeLabel,
      hasBarcode: uniqueCodesToRelease.length > 0,
      barcode: uniqueCodesToRelease.join(", "),
      productId: firstProduct?.productId || "",
      productName: summaryProductName,
      items: normalizedItems,
      totalQuantity: totalQty,
      exchangeValue: finalAmount,
      reason: input.reason.trim() || "POS Exchange",
      notes: (input.notes || "").trim(),
      stockRestored: true,
      barcodeRestored: releasedBarcodes.length > 0,
      status: isRedeemedImmediate ? ("redeemed" as const) : ("available" as const),
      ...(isRedeemedImmediate
        ? {
            redeemedBillId: input.billId || "",
            redeemedBillNo: input.billNo || "POS-EXCHANGE",
            redeemedAmount: finalAmount,
            cashRefundedToCustomer: Math.max(0, Number(input.cashRefundedToCustomer) || 0),
            redeemedAt: nowIso,
          }
        : {}),
      createdAt: nowIso,
      timestamp: nowTs,
      serverCreated: serverTimestamp(),
    });
    const docRef = await addDoc(collection(db, "exchanges"), payload);
    const saved: ExchangeRecord = { ...(payload as unknown as ExchangeRecord), id: docRef.id };
    return { recordId: docRef.id, refNo: exchangeNo, record: saved, releasedBarcodes };
  }

  const seq = await allocateSingleDailyId("returns", targetDate);
  const returnNo = `RET-${seq}`;
  const payload = sanitizeForFirestore({
    returnNo,
    billId: input.billId || "",
    billNo: input.billNo || "POS-RETURN",
    customerId: input.customerId || "",
    customerCode: input.customerCode || "",
    customerName: input.customerName?.trim() || "Walk-in Retail Buyer",
    customerMobile: input.customerMobile?.trim() || "",
    store: storeLabel,
    hasBarcode: uniqueCodesToRelease.length > 0,
    barcode: uniqueCodesToRelease.join(", "),
    productId: firstProduct?.productId || "",
    productName: summaryProductName,
    items: normalizedItems,
    totalQuantity: totalQty,
    totalAmount: finalAmount,
    reason: input.reason.trim() || "POS Return",
    notes: (input.notes || "").trim(),
    stockRestored: true,
    barcodeRestored: releasedBarcodes.length > 0,
    createdAt: nowIso,
    timestamp: nowTs,
    serverCreated: serverTimestamp(),
  });
  const docRef = await addDoc(collection(db, "returns"), payload);
  const saved: ReturnRecord = { ...(payload as unknown as ReturnRecord), id: docRef.id };
  return { recordId: docRef.id, refNo: returnNo, record: saved, releasedBarcodes };
}
