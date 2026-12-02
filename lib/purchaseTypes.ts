export interface PurchaseGridRow {
  id: string;
  company: string;
  barcode: string;
  brandId: string;
  brandName: string;
  designNo: string;
  size: string;
  color: string;
  invDate: string; // YYYY-MM-DD
  supplierId: string;
  supplierName: string;
  isThirdParty: boolean;
  commissionPercentage: number;
  orgRate: string;
  costRate: string;
  saleRate: string;
  inQty: string;
  outQty: string;
  existingStock: number;
  matchedProductId?: string;
  matchedVariantId?: string;
  matchedProductTitle?: string;
}

export interface PurchaseLineItem {
  sno: number;
  rowId: string;
  company: string;
  barcode: string;
  brandId: string;
  brandName: string;
  designNo: string;
  shortcode: string;
  size: string;
  color: string;
  invDate: string;
  supplierId: string;
  supplierName: string;
  isThirdParty: boolean;
  commissionPercentage: number;
  commissionAmount: number;
  orgRate: number;
  costRate: number;
  saleRate: number;
  inQty: number;
  outQty: number;
  netQty: number;
  existingStock: number;
  currentQty: number;
  purValue: number;
  matchedProductId?: string;
  matchedVariantId?: string;
  actionType: "created" | "updated";
}

export type PurchaseSyncStatus = "pending" | "synced" | "error";

export interface PurchaseRecord {
  localId: string;
  firestoreId?: string;
  purchaseNo: string;
  invDate: string;
  locationId: string;
  locationName: string;
  locationType: "warehouse" | "store";
  rows: PurchaseLineItem[];
  rowCount: number;
  totalInQty: number;
  totalOutQty: number;
  totalNetQty: number;
  totalPurValue: number;
  totalCommission: number;
  syncStatus: PurchaseSyncStatus;
  syncError?: string;
  createdAt: string;
  updatedAt: string;
  syncedAt?: string;
  timestamp: number;
}

export interface SupplierMasterOption {
  id: string;
  name: string;
  mobile?: string;
  email?: string;
  isThirdParty: boolean;
  commissionPercentage: number;
}

export interface BrandMasterOption {
  id: string;
  name: string;
}

export interface LocationMasterOption {
  id: string;
  name: string;
  type: "warehouse" | "store";
}

export interface CatalogProductRawVariant {
  id: string;
  name?: string;
  color?: string;
  size?: string;
  barcode?: string;
  shortcode?: string;
  orgRate?: number;
  costRate?: number;
  listPrice?: number;
  salePrice?: number;
  gstRate?: number;
  taxType?: string;
  inventory?: Array<{
    locationId: string;
    locationName: string;
    type: "store" | "warehouse";
    quantity: number;
  }>;
  totalStock?: number;
}

export interface CatalogProductRaw {
  id: string;
  title?: string;
  company?: string;
  categoryId?: string;
  categoryName?: string;
  brandId?: string;
  brandName?: string;
  designNo?: string;
  shortcode?: string;
  barcode?: string;
  sku?: string;
  hasVariants?: boolean;
  orgRate?: number;
  costRate?: number;
  listPrice?: number;
  salePrice?: number;
  totalStock?: number;
  variants?: CatalogProductRawVariant[];
}

export interface CatalogSearchEntry {
  key: string;
  productId: string;
  variantId?: string;
  title: string;
  company: string;
  brandId: string;
  brandName: string;
  designNo: string;
  shortcode: string;
  barcode: string;
  sku: string;
  size: string;
  color: string;
  orgRate: number;
  costRate: number;
  saleRate: number;
  existingStock: number;
}

export interface PurchaseDraftState {
  locationId: string;
  invDate: string;
  rows: PurchaseGridRow[];
  updatedAt: string;
}

export interface PurchaseMasterCache {
  products: CatalogProductRaw[];
  suppliers: SupplierMasterOption[];
  brands: BrandMasterOption[];
  locations: LocationMasterOption[];
  updatedAt: string;
}

export const PURCHASE_DRAFT_STORAGE_KEY = "srk_purchase_grid_draft_v1";
export const PURCHASES_LOCAL_STORAGE_KEY = "srk_purchases_local_v1";
export const PURCHASE_MASTER_CACHE_KEY = "srk_purchase_master_cache_v1";

export function getTodayYMD(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function generatePurchaseNumber(): string {
  const now = new Date();
  const yy = now.getFullYear().toString().slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `PUR-${yy}${mm}-${rand}`;
}

export function generate8DigitBarcode(): string {
  const min = 10000000;
  const max = 99999999;
  return String(Math.floor(Math.random() * (max - min + 1)) + min);
}

export function createBlankGridRow(overrides?: Partial<PurchaseGridRow>): PurchaseGridRow {
  const rowId =
    overrides?.id !== undefined
      ? overrides.id
      : `prow_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const rowInvDate =
    overrides?.invDate !== undefined ? overrides.invDate : getTodayYMD();

  return {
    id: rowId,
    company: "",
    barcode: "",
    brandId: "",
    brandName: "",
    designNo: "",
    size: "",
    color: "",
    invDate: rowInvDate,
    supplierId: "",
    supplierName: "",
    isThirdParty: false,
    commissionPercentage: 0,
    orgRate: "",
    costRate: "",
    saleRate: "",
    inQty: "",
    outQty: "0",
    existingStock: 0,
    ...overrides,
  };
}

export function parseNumeric(val: string | number | undefined | null): number {
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  const parsed = parseFloat(String(val ?? "").trim());
  return Number.isFinite(parsed) ? parsed : 0;
}

export function computeGridRowMetrics(row: PurchaseGridRow) {
  const orgRate = Math.max(0, parseNumeric(row.orgRate));
  const costRate = Math.max(0, parseNumeric(row.costRate));
  const saleRate = Math.max(0, parseNumeric(row.saleRate));
  const inQty = Math.max(0, Math.round(parseNumeric(row.inQty)));
  const outQty = Math.max(0, Math.round(parseNumeric(row.outQty)));
  const netQty = inQty - outQty;
  const currentQty = Math.max(0, (Number(row.existingStock) || 0) + netQty);
  const purValue = Number((Math.max(0, netQty) * costRate).toFixed(2));
  const commissionPct = row.isThirdParty ? Math.max(0, Number(row.commissionPercentage) || 0) : 0;
  const commissionAmount = row.isThirdParty
    ? Number(((purValue * commissionPct) / 100).toFixed(2))
    : 0;

  return {
    orgRate,
    costRate,
    saleRate,
    inQty,
    outQty,
    netQty,
    currentQty,
    purValue,
    commissionPct,
    commissionAmount,
  };
}

export function flattenCatalogForSearch(products: CatalogProductRaw[]): CatalogSearchEntry[] {
  const out: CatalogSearchEntry[] = [];
  for (const prod of products) {
    const company = String(prod.company || prod.categoryName || "");
    const baseDesign = String(prod.designNo || prod.shortcode || prod.title || "");
    if (prod.hasVariants && Array.isArray(prod.variants) && prod.variants.length > 0) {
      for (const v of prod.variants) {
        out.push({
          key: `${prod.id}__${v.id}`,
          productId: prod.id,
          variantId: v.id,
          title: String(prod.title || baseDesign || "Product"),
          company,
          brandId: String(prod.brandId || ""),
          brandName: String(prod.brandName || ""),
          designNo: baseDesign,
          shortcode: String(v.shortcode || prod.shortcode || baseDesign),
          barcode: String(v.barcode || prod.barcode || ""),
          sku: String(prod.sku || ""),
          size: String(v.size || ""),
          color: String(v.color || ""),
          orgRate: Number(v.orgRate ?? v.listPrice ?? prod.orgRate ?? prod.listPrice ?? 0),
          costRate: Number(v.costRate ?? prod.costRate ?? 0),
          saleRate: Number(v.salePrice ?? prod.salePrice ?? 0),
          existingStock: Number(v.totalStock ?? 0),
        });
      }
    } else {
      out.push({
        key: prod.id,
        productId: prod.id,
        title: String(prod.title || baseDesign || "Product"),
        company,
        brandId: String(prod.brandId || ""),
        brandName: String(prod.brandName || ""),
        designNo: baseDesign,
        shortcode: String(prod.shortcode || baseDesign),
        barcode: String(prod.barcode || ""),
        sku: String(prod.sku || ""),
        size: "",
        color: "",
        orgRate: Number(prod.orgRate ?? prod.listPrice ?? 0),
        costRate: Number(prod.costRate ?? 0),
        saleRate: Number(prod.salePrice ?? 0),
        existingStock: Number(prod.totalStock ?? 0),
      });
    }
  }
  return out;
}

export function buildVariantShortcode(designNo: string, color: string, size: string): string {
  const base = designNo.trim();
  const suffixParts = [
    color.trim() ? color.trim().slice(0, 3).toUpperCase() : "",
    size.trim() ? size.trim().toUpperCase() : "",
  ].filter(Boolean);
  if (suffixParts.length === 0) return base;
  return base ? `${base}-${suffixParts.join("-")}` : suffixParts.join("-");
}

export function isRowNonEmpty(row: PurchaseGridRow): boolean {
  return Boolean(
    row.company.trim() ||
      row.barcode.trim() ||
      row.brandName.trim() ||
      row.designNo.trim() ||
      row.size.trim() ||
      row.color.trim() ||
      row.supplierName.trim() ||
      parseNumeric(row.inQty) > 0 ||
      parseNumeric(row.outQty) > 0 ||
      parseNumeric(row.costRate) > 0 ||
      parseNumeric(row.saleRate) > 0
  );
}

export function buildPurchaseRecordFromGrid(
  rawRows: PurchaseGridRow[],
  meta: {
    location: LocationMasterOption;
    defaultInvDate: string;
    suppliers: SupplierMasterOption[];
  }
): { record?: PurchaseRecord; error?: string } {
  const filledRows = rawRows.filter(isRowNonEmpty);
  if (filledRows.length === 0) {
    return { error: "Please enter at least one purchase item row before saving." };
  }

  const usedBarcodes = new Set<string>();
  const finalizedRows: PurchaseLineItem[] = [];

  for (let i = 0; i < filledRows.length; i++) {
    const r = filledRows[i];
    const rowNo = i + 1;
    const design = r.designNo.trim();
    if (!design && !r.barcode.trim()) {
      return { error: `Row ${rowNo}: Please enter DESIGNNO (or BARCODE / search an existing product).` };
    }

    const metrics = computeGridRowMetrics(r);
    if (metrics.inQty <= 0 && metrics.outQty <= 0) {
      return { error: `Row ${rowNo}: Enter IN QTY (or OUT QTY) greater than 0.` };
    }

    let finalBarcode = r.barcode.trim();
    if (!finalBarcode) {
      finalBarcode = generate8DigitBarcode();
      while (usedBarcodes.has(finalBarcode)) {
        finalBarcode = generate8DigitBarcode();
      }
    }
    usedBarcodes.add(finalBarcode);

    const matchedSupplier = meta.suppliers.find(
      (s) =>
        (r.supplierId && s.id === r.supplierId) ||
        (r.supplierName.trim() && s.name.toLowerCase() === r.supplierName.trim().toLowerCase())
    );
    const isThirdParty = matchedSupplier ? matchedSupplier.isThirdParty : r.isThirdParty;
    const commissionPct = matchedSupplier
      ? matchedSupplier.isThirdParty
        ? matchedSupplier.commissionPercentage
        : 0
      : metrics.commissionPct;
    const commissionAmount = isThirdParty
      ? Number(((metrics.purValue * commissionPct) / 100).toFixed(2))
      : 0;

    const designTitle = design || finalBarcode;
    const shortcode = buildVariantShortcode(designTitle, r.color, r.size);

    finalizedRows.push({
      sno: rowNo,
      rowId: r.id,
      company: r.company.trim() || "General",
      barcode: finalBarcode,
      brandId: r.brandId || "",
      brandName: r.brandName.trim(),
      designNo: designTitle,
      shortcode,
      size: r.size.trim(),
      color: r.color.trim(),
      invDate: r.invDate || meta.defaultInvDate || getTodayYMD(),
      supplierId: matchedSupplier?.id || r.supplierId || "",
      supplierName: matchedSupplier?.name || r.supplierName.trim() || "Direct Purchase",
      isThirdParty,
      commissionPercentage: commissionPct,
      commissionAmount,
      orgRate: metrics.orgRate,
      costRate: metrics.costRate,
      saleRate: metrics.saleRate,
      inQty: metrics.inQty,
      outQty: metrics.outQty,
      netQty: metrics.netQty,
      existingStock: Number(r.existingStock) || 0,
      currentQty: metrics.currentQty,
      purValue: metrics.purValue,
      ...(r.matchedProductId ? { matchedProductId: r.matchedProductId } : {}),
      ...(r.matchedVariantId ? { matchedVariantId: r.matchedVariantId } : {}),
      actionType: r.matchedProductId ? "updated" : "created",
    });
  }

  const nowIso = new Date().toISOString();
  const totalInQty = finalizedRows.reduce((s, r) => s + r.inQty, 0);
  const totalOutQty = finalizedRows.reduce((s, r) => s + r.outQty, 0);
  const totalNetQty = finalizedRows.reduce((s, r) => s + r.netQty, 0);
  const totalPurValue = Number(finalizedRows.reduce((s, r) => s + r.purValue, 0).toFixed(2));
  const totalCommission = Number(
    finalizedRows.reduce((s, r) => s + r.commissionAmount, 0).toFixed(2)
  );

  const primaryInvDate = finalizedRows[0]?.invDate || meta.defaultInvDate || getTodayYMD();

  return {
    record: {
      localId: `pur_loc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      purchaseNo: generatePurchaseNumber(),
      invDate: primaryInvDate,
      locationId: meta.location.id,
      locationName: meta.location.name,
      locationType: meta.location.type,
      rows: finalizedRows,
      rowCount: finalizedRows.length,
      totalInQty,
      totalOutQty,
      totalNetQty,
      totalPurValue,
      totalCommission,
      syncStatus: "pending",
      createdAt: nowIso,
      updatedAt: nowIso,
      timestamp: Date.now(),
    },
  };
}

export function loadGridDraft(): PurchaseDraftState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(PURCHASE_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as PurchaseDraftState;
  } catch {
    return null;
  }
}

export function saveGridDraft(draft: PurchaseDraftState): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(PURCHASE_DRAFT_STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearGridDraft(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(PURCHASE_DRAFT_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function loadLocalPurchases(): PurchaseRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(PURCHASES_LOCAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PurchaseRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalPurchases(records: PurchaseRecord[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(PURCHASES_LOCAL_STORAGE_KEY, JSON.stringify(records));
  } catch {
    // Ignore storage quota errors
  }
}

export function upsertLocalPurchase(record: PurchaseRecord): PurchaseRecord[] {
  const existing = loadLocalPurchases();
  const idx = existing.findIndex((r) => r.localId === record.localId);
  const next =
    idx >= 0
      ? existing.map((r, i) => (i === idx ? record : r))
      : [record, ...existing];
  saveLocalPurchases(next);
  return next;
}

export function removeLocalPurchase(localId: string): PurchaseRecord[] {
  const next = loadLocalPurchases().filter((r) => r.localId !== localId);
  saveLocalPurchases(next);
  return next;
}

export function loadMasterCache(): PurchaseMasterCache | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(PURCHASE_MASTER_CACHE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as PurchaseMasterCache;
  } catch {
    return null;
  }
}

export function saveMasterCache(cache: PurchaseMasterCache): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(PURCHASE_MASTER_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Ignore
  }
}
