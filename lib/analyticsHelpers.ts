import { collection, getDocs, orderBy, query } from "firebase/firestore";
import { db } from "@/lib/firebase";
import type { PosCartItem, SettledBill } from "@/lib/salesTypes";
import type { ProductItem } from "@/components/ProductsView";

export interface AnalyticsCategoryItem {
  id: string;
  name: string;
}

export interface AnalyticsDataset {
  bills: SettledBill[];
  products: ProductItem[];
  categories: AnalyticsCategoryItem[];
  productById: Map<string, ProductItem>;
}

/**
 * Fetches settled bills, products, and categories in parallel for analytics views.
 */
export async function fetchAnalyticsDataset(): Promise<AnalyticsDataset> {
  const [salesSnap, productsSnap, categoriesSnap] = await Promise.all([
    getDocs(query(collection(db, "sales"), orderBy("timestamp", "desc"))),
    getDocs(collection(db, "products")),
    getDocs(collection(db, "categories")),
  ]);

  const bills: SettledBill[] = salesSnap.docs.map((d) => ({
    ...(d.data() as Omit<SettledBill, "id">),
    id: d.id,
  }));

  const products: ProductItem[] = productsSnap.docs.map((d) => {
    const data = d.data() || {};
    const productName = String(data.name || data.title || "Untitled Product");
    return {
      id: d.id,
      sku: String(data.sku || ""),
      name: productName,
      title: productName,
      categoryId: String(data.categoryId || ""),
      categoryName: String(data.categoryName || "General"),
      hsnCode: String(data.hsnCode || ""),
      discountable: Boolean(data.discountable),
      shortcode: String(data.shortcode || ""),
      barcode: String(data.barcode || ""),
      createdAt: String(data.createdAt || ""),
    };
  });

  const productById = new Map<string, ProductItem>();
  for (const prod of products) {
    productById.set(prod.id, prod);
  }

  const categoryMap = new Map<string, AnalyticsCategoryItem>();
  for (const d of categoriesSnap.docs) {
    const name = String(d.data()?.name || "").trim();
    if (name) {
      categoryMap.set(name.toLowerCase(), { id: d.id, name });
    }
  }
  for (const prod of products) {
    const cName = String(prod.categoryName || "").trim();
    if (cName && !categoryMap.has(cName.toLowerCase())) {
      categoryMap.set(cName.toLowerCase(), { id: prod.categoryId || cName, name: cName });
    }
  }

  const categories = Array.from(categoryMap.values()).sort((a, b) =>
    a.name.localeCompare(b.name)
  );

  return { bills, products, categories, productById };
}

export function getBillTimestampMs(bill: SettledBill): number {
  const ts = Number(bill.timestamp);
  if (Number.isFinite(ts) && ts > 0) return ts;
  if (bill.date) {
    const parsed = new Date(bill.date).getTime();
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 0;
}

export function isBillInDateRange(
  bill: SettledBill,
  startMs: number,
  endMs: number
): boolean {
  const ts = getBillTimestampMs(bill);
  return ts > 0 && ts >= startMs && ts <= endMs;
}

export interface BillLineAggregation {
  matchingItems: PosCartItem[];
  soldQty: number;
  returnExchangeQty: number;
  netQty: number;
  grossValue: number;
  discountTotal: number;
  netValue: number;
  barcodes: string[];
  shortcodes: string[];
  staffIds: string[];
  matchedTitles: string[];
}

export function aggregateBillItems(items: PosCartItem[]): BillLineAggregation {
  let soldQty = 0;
  let returnExchangeQty = 0;
  let grossValue = 0;
  let discountTotal = 0;
  let netValue = 0;
  const barcodeSet = new Set<string>();
  const shortcodeSet = new Set<string>();
  const staffSet = new Set<string>();
  const titleSet = new Set<string>();

  for (const item of items) {
    const qty = Math.max(1, Number(item.quantity) || 1);
    const isRetOrExch = item.lineType === "return" || item.lineType === "exchange";
    const unitRate = Math.abs(Number(item.price) || 0);
    const listUnit =
      typeof item.listPrice === "number" && item.listPrice > unitRate ? item.listPrice : unitRate;
    const itemNet = Number(item.total) || 0;

    if (isRetOrExch) {
      returnExchangeQty += qty;
      grossValue -= Math.abs(unitRate * qty);
    } else {
      soldQty += qty;
      grossValue += listUnit * qty;
      discountTotal +=
        Math.max(0, listUnit - unitRate) * qty +
        (Number(item.discount) || 0) +
        (Number(item.additionalDiscount) || 0);
    }
    netValue += itemNet;

    if (Array.isArray(item.scannedBarcodes) && item.scannedBarcodes.length > 0) {
      item.scannedBarcodes.forEach((bc) => {
        if (bc?.trim()) barcodeSet.add(bc.trim());
      });
    } else if (item.barcode?.trim()) {
      barcodeSet.add(item.barcode.trim());
    }
    if (item.shortcode?.trim()) shortcodeSet.add(item.shortcode.trim().toUpperCase());
    if (item.employeeId?.trim()) staffSet.add(item.employeeId.trim());
    if (item.title?.trim()) titleSet.add(item.title.trim());
  }

  return {
    matchingItems: items,
    soldQty,
    returnExchangeQty,
    netQty: soldQty - returnExchangeQty,
    grossValue: Math.round(grossValue * 100) / 100,
    discountTotal: Math.round(discountTotal * 100) / 100,
    netValue: Math.round(netValue * 100) / 100,
    barcodes: Array.from(barcodeSet),
    shortcodes: Array.from(shortcodeSet),
    staffIds: Array.from(staffSet),
    matchedTitles: Array.from(titleSet),
  };
}

export function resolveItemCategoryName(
  item: PosCartItem,
  productById: Map<string, ProductItem>
): string {
  const catalogProd = item.productId ? productById.get(item.productId) : undefined;
  const catalogCat = String(catalogProd?.categoryName || "").trim();
  const itemCat = String(item.categoryName || "").trim();
  if (catalogCat && catalogCat.toLowerCase() !== "general") {
    return catalogCat;
  }
  if (itemCat && itemCat.toLowerCase() !== "general") {
    return itemCat;
  }
  return catalogCat || itemCat || "General";
}

export function doesItemMatchProduct(
  item: PosCartItem,
  selectedProductId: string,
  productById: Map<string, ProductItem>
): boolean {
  if (!selectedProductId || selectedProductId === "all") return true;
  if (item.productId && item.productId === selectedProductId) return true;
  const selectedProd = productById.get(selectedProductId);
  if (!selectedProd) return false;
  const targetName = (selectedProd.name || selectedProd.title || "").trim().toLowerCase();
  const itemTitle = (item.title || "").trim().toLowerCase();
  if (targetName && itemTitle === targetName && !item.productId) return true;
  const targetSku = (selectedProd.sku || "").trim().toLowerCase();
  if (targetSku && (item.sku || "").trim().toLowerCase() === targetSku) return true;
  return false;
}

export function doesItemMatchCategory(
  item: PosCartItem,
  selectedCategoryName: string,
  productById: Map<string, ProductItem>
): boolean {
  if (!selectedCategoryName || selectedCategoryName === "all") return true;
  const normTarget = selectedCategoryName.trim().toLowerCase();
  const resolved = resolveItemCategoryName(item, productById).trim().toLowerCase();
  if (resolved === normTarget) return true;
  const itemCat = String(item.categoryName || "").trim().toLowerCase();
  if (itemCat === normTarget) return true;
  const catalogProd = item.productId ? productById.get(item.productId) : undefined;
  if (catalogProd) {
    if (String(catalogProd.categoryName || "").trim().toLowerCase() === normTarget) return true;
    if (String(catalogProd.categoryId || "").trim().toLowerCase() === normTarget) return true;
  }
  return false;
}

export interface BillRefundBreakdown {
  grossSaleAmount: number;
  discountTotal: number;
  exchangeCreditValue: number;
  exchangeRefundPaid: number;
  returnCreditValue: number;
  returnRefundPaid: number;
  totalCashRefundPaid: number;
  netAmount: number;
}

/**
 * Computes itemized discounts, Exchange Refund, and Return Refunded amounts for a settled bill.
 * - `exchangeRefundPaid` / `returnRefundPaid`: actual cash refunded back to customer when bill is net negative
 * - `exchangeCreditValue` / `returnCreditValue`: total deducted exchange or return value on the bill
 */
export function computeBillRefundBreakdown(bill: SettledBill): BillRefundBreakdown {
  const items = Array.isArray(bill.items) ? bill.items : [];
  let saleGross = 0;
  let itemLevelDisc = 0;
  let retLineSum = 0;
  let exchLineSum = 0;

  for (const item of items) {
    const qty = Math.max(1, Number(item.quantity) || 1);
    const unitRate = Math.abs(Number(item.price) || 0);
    if (item.lineType === "return") {
      retLineSum += Math.abs(Number(item.total) || unitRate * qty);
      continue;
    }
    if (item.lineType === "exchange") {
      exchLineSum += Math.abs(Number(item.total) || unitRate * qty);
      continue;
    }
    const listUnit =
      typeof item.listPrice === "number" && item.listPrice > unitRate ? item.listPrice : unitRate;
    saleGross += listUnit * qty;
    itemLevelDisc +=
      Math.max(0, listUnit - unitRate) * qty +
      (Number(item.discount) || 0) +
      (Number(item.additionalDiscount) || 0);
  }

  const returnCreditValue =
    Math.round(
      Math.max(0, Number(bill.returnDeductionAmount) || retLineSum) * 100
    ) / 100;

  const redeemedExchCredit = Math.max(0, Number(bill.exchangeAmount) || 0);
  const inlineExchValue = Math.max(0, Number(bill.exchangeItemDeductionAmount) || exchLineSum);
  const exchangeCreditValue =
    Math.round((redeemedExchCredit + inlineExchValue) * 100) / 100;

  const billLevelDiscount = Math.max(0, Number(bill.discountAmount) || 0);
  const discountTotal = Math.round((itemLevelDisc + billLevelDiscount) * 100) / 100;

  const netAmount = Math.round((Number(bill.totalAmount) || 0) * 100) / 100;
  const recordedExchRefund = Math.max(0, Number(bill.exchangeRefundAmount) || 0);
  const negCashOut = netAmount < 0 ? Math.abs(netAmount) : 0;
  const totalCashRefundPaid = Math.max(recordedExchRefund, negCashOut);

  let exchangeRefundPaid = 0;
  let returnRefundPaid = 0;

  if (totalCashRefundPaid > 0) {
    if (exchangeCreditValue > 0 && returnCreditValue === 0) {
      exchangeRefundPaid = totalCashRefundPaid;
    } else if (returnCreditValue > 0 && exchangeCreditValue === 0) {
      returnRefundPaid = totalCashRefundPaid;
    } else if (exchangeCreditValue > 0 && returnCreditValue > 0) {
      const exchPortion = Math.min(totalCashRefundPaid, exchangeCreditValue);
      exchangeRefundPaid = Math.round(exchPortion * 100) / 100;
      returnRefundPaid = Math.round(Math.max(0, totalCashRefundPaid - exchPortion) * 100) / 100;
    } else if (bill.billType === "exchange" || recordedExchRefund > 0) {
      exchangeRefundPaid = totalCashRefundPaid;
    } else {
      returnRefundPaid = totalCashRefundPaid;
    }
  }

  return {
    grossSaleAmount: Math.round(saleGross * 100) / 100,
    discountTotal,
    exchangeCreditValue,
    exchangeRefundPaid,
    returnCreditValue,
    returnRefundPaid,
    totalCashRefundPaid,
    netAmount,
  };
}

export function exportRowsToCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number>>
): void {
  const escapeCell = (val: string | number) => {
    const s = String(val ?? "");
    return `"${s.replace(/"/g, '""')}"`;
  };
  const csvContent = [
    headers.map(escapeCell).join(","),
    ...rows.map((r) => r.map(escapeCell).join(",")),
  ].join("\r\n");

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
