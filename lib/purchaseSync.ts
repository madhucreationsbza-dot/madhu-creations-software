import { addDoc, collection, doc, getDoc, updateDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { sanitizeForFirestore } from "@/lib/salesTypes";
import {
  buildVariantShortcode,
  generate8DigitBarcode,
  loadLocalPurchases,
  saveLocalPurchases,
  upsertLocalPurchase,
  type BrandMasterOption,
  type PurchaseLineItem,
  type PurchaseRecord,
} from "@/lib/purchaseTypes";

interface StoredInventoryAlloc {
  locationId: string;
  locationName: string;
  type: "store" | "warehouse";
  quantity: number;
}

interface StoredProductVariant {
  id: string;
  name: string;
  color: string;
  size: string;
  barcode: string;
  shortcode: string;
  orgRate?: number;
  costRate?: number;
  listPrice: number;
  salePrice: number;
  gstRate?: number;
  taxType?: string;
  inventory: StoredInventoryAlloc[];
  totalStock: number;
}

function adjustInventoryAllocation(
  currentList: StoredInventoryAlloc[] | undefined,
  location: { id: string; name: string; type: "store" | "warehouse" },
  deltaQty: number
): StoredInventoryAlloc[] {
  const list: StoredInventoryAlloc[] = Array.isArray(currentList)
    ? currentList.map((entry) => ({
        locationId: String(entry.locationId || ""),
        locationName: String(entry.locationName || ""),
        type: entry.type === "store" ? "store" : "warehouse",
        quantity: Number(entry.quantity) || 0,
      }))
    : [];

  const targetNameLower = location.name.trim().toLowerCase();
  const idx = list.findIndex(
    (entry) =>
      entry.locationId === location.id ||
      entry.locationName.trim().toLowerCase() === targetNameLower
  );

  if (idx >= 0) {
    const nextQty = Math.max(0, (Number(list[idx].quantity) || 0) + deltaQty);
    list[idx] = { ...list[idx], quantity: nextQty };
  } else {
    list.push({
      locationId: location.id,
      locationName: location.name,
      type: location.type,
      quantity: Math.max(0, deltaQty),
    });
  }

  return list;
}

async function resolveBrandIds(
  rows: PurchaseLineItem[],
  knownBrands: BrandMasterOption[]
): Promise<Map<string, BrandMasterOption>> {
  const brandByNameLower = new Map<string, BrandMasterOption>();
  for (const b of knownBrands) {
    if (b.name.trim()) {
      brandByNameLower.set(b.name.trim().toLowerCase(), b);
    }
  }

  for (const row of rows) {
    const cleanName = row.brandName.trim();
    if (!cleanName) continue;
    const key = cleanName.toLowerCase();
    if (brandByNameLower.has(key)) continue;

    if (row.brandId) {
      brandByNameLower.set(key, { id: row.brandId, name: cleanName });
      continue;
    }

    const createdRef = await addDoc(collection(db, "brands"), {
      name: cleanName,
      status: "Active",
      createdAt: new Date().toISOString(),
    });
    brandByNameLower.set(key, { id: createdRef.id, name: cleanName });
  }

  return brandByNameLower;
}

function findMatchingVariantIndex(
  variants: StoredProductVariant[],
  row: PurchaseLineItem
): number {
  if (row.matchedVariantId) {
    const byId = variants.findIndex((v) => v.id === row.matchedVariantId);
    if (byId >= 0) return byId;
  }

  const rowBarcode = row.barcode.trim();
  if (rowBarcode) {
    const byBarcode = variants.findIndex(
      (v) => (v.barcode || "").trim() === rowBarcode
    );
    if (byBarcode >= 0) return byBarcode;
  }

  const targetColor = row.color.trim().toLowerCase();
  const targetSize = row.size.trim().toLowerCase();
  if (targetColor || targetSize) {
    return variants.findIndex(
      (v) =>
        (v.color || "").trim().toLowerCase() === targetColor &&
        (v.size || "").trim().toLowerCase() === targetSize
    );
  }

  return -1;
}

function buildVariantPayload(
  row: PurchaseLineItem,
  location: { id: string; name: string; type: "store" | "warehouse" }
): StoredProductVariant {
  const colorLabel = row.color.trim() || "Standard";
  const sizeLabel = row.size.trim() || "Standard";
  const comboName = [row.color.trim(), row.size.trim()].filter(Boolean).join(" / ") || "Standard";
  const inv = adjustInventoryAllocation([], location, row.netQty);
  const vStock = inv.reduce((sum, entry) => sum + (Number(entry.quantity) || 0), 0);
  const effectiveListPrice = row.orgRate > 0 ? row.orgRate : row.saleRate;

  return {
    id: `var_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: comboName,
    color: colorLabel,
    size: sizeLabel,
    barcode: row.barcode || generate8DigitBarcode(),
    shortcode: row.shortcode || buildVariantShortcode(row.designNo, colorLabel, sizeLabel),
    orgRate: row.orgRate,
    costRate: row.costRate,
    listPrice: effectiveListPrice,
    salePrice: row.saleRate,
    gstRate: 0,
    taxType: "inclusive",
    inventory: inv,
    totalStock: vStock,
  };
}

export async function syncPurchaseRecordToFirestore(
  record: PurchaseRecord,
  knownBrands: BrandMasterOption[] = []
): Promise<PurchaseRecord> {
  const nowIso = new Date().toISOString();
  const location = {
    id: record.locationId || "loc_default",
    name: record.locationName || "Main Warehouse",
    type: record.locationType || "warehouse",
  };

  const brandMap = await resolveBrandIds(record.rows, knownBrands);

  // Clone rows with resolved brandIds
  const resolvedRows: PurchaseLineItem[] = record.rows.map((r) => {
    const cleanBrand = r.brandName.trim();
    const resolvedBrand = cleanBrand ? brandMap.get(cleanBrand.toLowerCase()) : undefined;
    return {
      ...r,
      brandId: resolvedBrand?.id || r.brandId || "",
      brandName: resolvedBrand?.name || cleanBrand,
    };
  });

  // Group rows by existing productId or new product group key (designNo + brandName + company)
  const existingGroups = new Map<string, PurchaseLineItem[]>();
  const newGroups = new Map<string, PurchaseLineItem[]>();

  for (const row of resolvedRows) {
    if (row.matchedProductId) {
      const list = existingGroups.get(row.matchedProductId) || [];
      list.push(row);
      existingGroups.set(row.matchedProductId, list);
    } else {
      const newKey = [
        row.designNo.trim().toLowerCase(),
        row.brandName.trim().toLowerCase(),
        row.company.trim().toLowerCase(),
      ].join("__");
      const list = newGroups.get(newKey) || [];
      list.push(row);
      newGroups.set(newKey, list);
    }
  }

  // Track updated actionType / matchedProductId per rowId
  const rowResolutionMap = new Map<
    string,
    { matchedProductId: string; matchedVariantId?: string; actionType: "created" | "updated" }
  >();

  // 1. Update existing products + variants + stock
  for (const [productId, groupRows] of existingGroups.entries()) {
    const productRef = doc(db, "products", productId);
    const snap = await getDoc(productRef);

    if (!snap.exists()) {
      // Fallback: treat as new product group if product was deleted externally
      newGroups.set(`fallback_${productId}`, groupRows);
      continue;
    }

    const data = snap.data() as Record<string, unknown>;
    const existingHasVariants = Boolean(data.hasVariants);
    const existingVariants: StoredProductVariant[] = Array.isArray(data.variants)
      ? (data.variants as StoredProductVariant[]).map((v) => ({ ...v }))
      : [];
    let existingInventory: StoredInventoryAlloc[] = Array.isArray(data.inventory)
      ? (data.inventory as StoredInventoryAlloc[])
      : [];
    const existingColorSizesMap: Record<string, string[]> =
      data.colorSizesMap && typeof data.colorSizesMap === "object"
        ? { ...(data.colorSizesMap as Record<string, string[]>) }
        : {};

    const needsVariantHandling =
      existingHasVariants ||
      existingVariants.length > 0 ||
      groupRows.some((r) => Boolean(r.size || r.color || r.matchedVariantId));

    const lastRow = groupRows[groupRows.length - 1];
    let nextTotalStock = Number(data.totalStock) || 0;

    if (needsVariantHandling) {
      // Update matching variants or add new size/color variants onto existing product
      for (const row of groupRows) {
        const varIdx = findMatchingVariantIndex(existingVariants, row);
        const effectiveListPrice = row.orgRate > 0 ? row.orgRate : row.saleRate;

        if (varIdx >= 0) {
          const curVar = existingVariants[varIdx];
          const updatedInv = adjustInventoryAllocation(
            curVar.inventory,
            location,
            row.netQty
          );
          const vTotal = updatedInv.reduce(
            (sum, entry) => sum + (Number(entry.quantity) || 0),
            0
          );

          existingVariants[varIdx] = {
            ...curVar,
            barcode: row.barcode || curVar.barcode,
            shortcode: row.shortcode || curVar.shortcode,
            color: row.color || curVar.color || "Standard",
            size: row.size || curVar.size || "Standard",
            orgRate: row.orgRate > 0 ? row.orgRate : curVar.orgRate,
            costRate: row.costRate > 0 ? row.costRate : curVar.costRate,
            listPrice: effectiveListPrice > 0 ? effectiveListPrice : curVar.listPrice,
            salePrice: row.saleRate > 0 ? row.saleRate : curVar.salePrice,
            inventory: updatedInv,
            totalStock: vTotal,
          };

          const cKey = existingVariants[varIdx].color || "Standard";
          const sVal = existingVariants[varIdx].size || "Standard";
          const curSizes = existingColorSizesMap[cKey] || [];
          if (sVal && !curSizes.includes(sVal)) {
            existingColorSizesMap[cKey] = [...curSizes, sVal];
          }

          rowResolutionMap.set(row.rowId, {
            matchedProductId: productId,
            matchedVariantId: existingVariants[varIdx].id,
            actionType: "updated",
          });
        } else {
          const newVar = buildVariantPayload(row, location);
          existingVariants.push(newVar);
          const cKey = newVar.color || "Standard";
          const curSizes = existingColorSizesMap[cKey] || [];
          if (newVar.size && !curSizes.includes(newVar.size)) {
            existingColorSizesMap[cKey] = [...curSizes, newVar.size];
          }

          rowResolutionMap.set(row.rowId, {
            matchedProductId: productId,
            matchedVariantId: newVar.id,
            actionType: "updated",
          });
        }
      }

      nextTotalStock = existingVariants.reduce(
        (sum, v) => sum + (Number(v.totalStock) || 0),
        0
      );

      const updates: Record<string, unknown> = {
        company: lastRow.company || data.company || "General",
        categoryName: lastRow.company || data.categoryName || "General",
        brandId: lastRow.brandId || data.brandId || "",
        brandName: lastRow.brandName || data.brandName || "",
        designNo: lastRow.designNo || data.designNo || "",
        shortcode: lastRow.designNo || data.shortcode || "",
        orgRate: lastRow.orgRate > 0 ? lastRow.orgRate : Number(data.orgRate ?? 0),
        costRate: lastRow.costRate > 0 ? lastRow.costRate : Number(data.costRate ?? 0),
        listPrice:
          lastRow.orgRate > 0
            ? lastRow.orgRate
            : Number(data.listPrice ?? lastRow.saleRate ?? 0),
        salePrice:
          lastRow.saleRate > 0 ? lastRow.saleRate : Number(data.salePrice ?? 0),
        hasVariants: true,
        colorSizesMap: existingColorSizesMap,
        variants: existingVariants,
        totalStock: nextTotalStock,
        updatedAt: nowIso,
      };

      await updateDoc(productRef, sanitizeForFirestore(updates));
    } else {
      // Simple product update
      for (const row of groupRows) {
        existingInventory = adjustInventoryAllocation(
          existingInventory,
          location,
          row.netQty
        );
        rowResolutionMap.set(row.rowId, {
          matchedProductId: productId,
          actionType: "updated",
        });
      }

      nextTotalStock = existingInventory.reduce(
        (sum, entry) => sum + (Number(entry.quantity) || 0),
        0
      );

      const updates: Record<string, unknown> = {
        company: lastRow.company || data.company || "General",
        categoryName: lastRow.company || data.categoryName || "General",
        brandId: lastRow.brandId || data.brandId || "",
        brandName: lastRow.brandName || data.brandName || "",
        designNo: lastRow.designNo || data.designNo || "",
        shortcode: lastRow.designNo || data.shortcode || "",
        barcode: lastRow.barcode || data.barcode || "",
        orgRate: lastRow.orgRate > 0 ? lastRow.orgRate : Number(data.orgRate ?? 0),
        costRate: lastRow.costRate > 0 ? lastRow.costRate : Number(data.costRate ?? 0),
        listPrice:
          lastRow.orgRate > 0
            ? lastRow.orgRate
            : Number(data.listPrice ?? lastRow.saleRate ?? 0),
        salePrice:
          lastRow.saleRate > 0 ? lastRow.saleRate : Number(data.salePrice ?? 0),
        inventory: existingInventory,
        totalStock: nextTotalStock,
        updatedAt: nowIso,
      };

      await updateDoc(productRef, sanitizeForFirestore(updates));
    }
  }

  // 2. Create brand-new products (single or multi-variant grouped by Design No + Brand + Company)
  for (const [, groupRows] of newGroups.entries()) {
    const primary = groupRows[0];
    const hasVariantsGroup =
      groupRows.length > 1 || groupRows.some((r) => Boolean(r.size || r.color));

    const productTitle = primary.brandName
      ? `${primary.brandName} ${primary.designNo}`.trim()
      : primary.designNo;

    if (hasVariantsGroup) {
      const variants: StoredProductVariant[] = [];
      const colorSizesMap: Record<string, string[]> = {};

      for (const row of groupRows) {
        const vPayload = buildVariantPayload(row, location);
        variants.push(vPayload);
        const cKey = vPayload.color || "Standard";
        const curSizes = colorSizesMap[cKey] || [];
        if (vPayload.size && !curSizes.includes(vPayload.size)) {
          colorSizesMap[cKey] = [...curSizes, vPayload.size];
        }
      }

      const totalStock = variants.reduce(
        (sum, v) => sum + (Number(v.totalStock) || 0),
        0
      );

      const productPayload = {
        title: productTitle,
        description: `Purchased from ${primary.supplierName || "Supplier"} (${primary.invDate})`,
        company: primary.company || "General",
        categoryId: "",
        categoryName: primary.company || "General",
        brandId: primary.brandId || "",
        brandName: primary.brandName || "",
        designNo: primary.designNo,
        shortcode: primary.designNo,
        barcode: primary.barcode,
        sku: primary.designNo,
        media: [],
        hasVariants: true,
        colorSizesMap,
        variants,
        orgRate: primary.orgRate,
        costRate: primary.costRate,
        listPrice: primary.orgRate > 0 ? primary.orgRate : primary.saleRate,
        salePrice: primary.saleRate,
        gstRate: 0,
        taxType: "inclusive",
        totalStock,
        status: "Active",
        isActive: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const createdRef = await addDoc(
        collection(db, "products"),
        sanitizeForFirestore(productPayload)
      );

      groupRows.forEach((row, idx) => {
        rowResolutionMap.set(row.rowId, {
          matchedProductId: createdRef.id,
          matchedVariantId: variants[idx]?.id,
          actionType: "created",
        });
      });
    } else {
      const inv = adjustInventoryAllocation([], location, primary.netQty);
      const totalStock = inv.reduce((sum, entry) => sum + (Number(entry.quantity) || 0), 0);

      const productPayload = {
        title: productTitle,
        description: `Purchased from ${primary.supplierName || "Supplier"} (${primary.invDate})`,
        company: primary.company || "General",
        categoryId: "",
        categoryName: primary.company || "General",
        brandId: primary.brandId || "",
        brandName: primary.brandName || "",
        designNo: primary.designNo,
        shortcode: primary.shortcode || primary.designNo,
        barcode: primary.barcode,
        sku: primary.designNo,
        media: [],
        hasVariants: false,
        orgRate: primary.orgRate,
        costRate: primary.costRate,
        listPrice: primary.orgRate > 0 ? primary.orgRate : primary.saleRate,
        salePrice: primary.saleRate,
        gstRate: 0,
        taxType: "inclusive",
        inventory: inv,
        totalStock,
        status: "Active",
        isActive: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const createdRef = await addDoc(
        collection(db, "products"),
        sanitizeForFirestore(productPayload)
      );

      rowResolutionMap.set(primary.rowId, {
        matchedProductId: createdRef.id,
        actionType: "created",
      });
    }
  }

  // 3. Attach resolved product IDs back onto purchase rows & save PurchaseRecord to Firestore
  const finalSyncedRows: PurchaseLineItem[] = resolvedRows.map((row) => {
    const res = rowResolutionMap.get(row.rowId);
    if (!res) return row;
    return {
      ...row,
      matchedProductId: res.matchedProductId,
      ...(res.matchedVariantId ? { matchedVariantId: res.matchedVariantId } : {}),
      actionType: res.actionType,
    };
  });

  const syncedRecord: PurchaseRecord = {
    ...record,
    rows: finalSyncedRows,
    syncStatus: "synced",
    syncError: undefined,
    syncedAt: nowIso,
    updatedAt: nowIso,
  };

  if (record.firestoreId) {
    await updateDoc(
      doc(db, "purchases", record.firestoreId),
      sanitizeForFirestore(syncedRecord)
    );
  } else {
    const docRef = await addDoc(
      collection(db, "purchases"),
      sanitizeForFirestore(syncedRecord)
    );
    syncedRecord.firestoreId = docRef.id;
  }

  upsertLocalPurchase(syncedRecord);
  return syncedRecord;
}

export async function syncPendingLocalPurchases(
  knownBrands: BrandMasterOption[] = []
): Promise<{ syncedCount: number; failedCount: number; syncedRecords: PurchaseRecord[] }> {
  const localRecords = loadLocalPurchases();
  const pending = localRecords.filter(
    (r) => r.syncStatus === "pending" || r.syncStatus === "error"
  );

  if (pending.length === 0) {
    return { syncedCount: 0, failedCount: 0, syncedRecords: [] };
  }

  // Sync oldest pending purchases first to keep stock sequence ordered
  const orderedPending = [...pending].sort((a, b) => a.timestamp - b.timestamp);
  let syncedCount = 0;
  let failedCount = 0;
  const syncedRecords: PurchaseRecord[] = [];
  const nextLocal = [...localRecords];

  for (const item of orderedPending) {
    try {
      const synced = await syncPurchaseRecordToFirestore(item, knownBrands);
      const idx = nextLocal.findIndex((r) => r.localId === item.localId);
      if (idx >= 0) nextLocal[idx] = synced;
      syncedRecords.push(synced);
      syncedCount++;
    } catch (err) {
      failedCount++;
      const msg = err instanceof Error ? err.message : "Sync failed";
      const idx = nextLocal.findIndex((r) => r.localId === item.localId);
      if (idx >= 0) {
        nextLocal[idx] = {
          ...item,
          syncStatus: "error",
          syncError: msg,
          updatedAt: new Date().toISOString(),
        };
      }
    }
  }

  saveLocalPurchases(nextLocal);
  return { syncedCount, failedCount, syncedRecords };
}
