import { doc, getDoc, updateDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { getStoreSettings } from "@/lib/storeSettings";

export interface ReturnExchangeLineItem {
  lineId: string;
  productId: string;
  variantId?: string;
  title: string;
  barcode: string;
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
  items: ReturnExchangeLineItem[];
  totalQuantity: number;
  totalAmount: number;
  reason: string;
  notes?: string;
  stockRestored: boolean;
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
  items: ReturnExchangeLineItem[];
  totalQuantity: number;
  exchangeValue: number;
  reason: string;
  notes?: string;
  stockRestored: boolean;
  status: "available" | "redeemed";
  redeemedBillId?: string;
  redeemedBillNo?: string;
  redeemedAmount?: number;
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
