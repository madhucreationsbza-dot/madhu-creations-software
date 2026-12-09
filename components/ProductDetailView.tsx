"use client";

import { Fragment, useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { collection, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/components/AuthContext";
import Toast, { type ToastMessage } from "@/components/Toast";
import type { ProductItem } from "@/components/ProductsView";
import type { PurchaseEntryRecord } from "@/components/PurchasesView";
import { EditProductModal } from "@/components/ProductModals";
import { releaseReservedBarcodes } from "@/lib/barcodeIndex";
import {
  ArrowLeft,
  Barcode,
  Boxes,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Edit3,
  Hash,
  Info,
  Package,
  Percent,
  RefreshCw,
  ShoppingBag,
  Tag,
} from "lucide-react";

type ProductDetailTab = "info" | "purchases" | "shortcodes" | "barcodes";

interface ProductShortCodeSummary {
  shortcode: string;
  brand: string;
  size: string;
  color: string;
  design: string;
  listPrice: number;
  discountRupees: number;
  salePrice: number;
  layoutName: string;
  purchaseCount: number;
  totalBarcodes: number;
  availableBarcodes: number;
  usedBarcodes: number;
  updatedAt: string;
}

interface UsedBarcodeMeta {
  billNo?: string;
  usedAt?: string;
  price?: number;
}

interface ReservedBarcodeMeta {
  reservedAt?: string;
}

interface AttachedBarcodeCardItem {
  barcode: string;
  purchaseNo: string;
  purchaseId: string;
  hasVariant: boolean;
  shortcode: string;
  brand: string;
  size: string;
  color: string;
  design: string;
  salePrice: number;
  listPrice: number;
  createdAt: string;
  status: "available" | "reserved" | "sold";
  isUsed: boolean;
  usedMeta?: UsedBarcodeMeta;
  reservedMeta?: ReservedBarcodeMeta;
}

const BARCODES_PER_PAGE = 24;

interface ProductDetailViewProps {
  productDocId: string;
}

function formatDateTime(iso?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function mapProductSnapshot(id: string, data: Record<string, unknown>): ProductItem {
  const productName = String(data.name || data.title || "Untitled Product");
  return {
    id,
    sku: typeof data.sku === "string" ? data.sku : "",
    name: productName,
    title: productName,
    categoryId: typeof data.categoryId === "string" ? data.categoryId : "",
    categoryName:
      typeof data.categoryName === "string" && data.categoryName
        ? data.categoryName
        : "General",
    hsnCode: typeof data.hsnCode === "string" ? data.hsnCode : "",
    discountable: Boolean(data.discountable),
    createdAt: typeof data.createdAt === "string" ? data.createdAt : "",
    updatedAt: typeof data.updatedAt === "string" ? data.updatedAt : "",
    description: typeof data.description === "string" ? data.description : "",
    brandId: typeof data.brandId === "string" ? data.brandId : "",
    brandName: typeof data.brandName === "string" ? data.brandName : "",
    shortcode: typeof data.shortcode === "string" ? data.shortcode : "",
    barcode: typeof data.barcode === "string" ? data.barcode : "",
    hasVariants: Boolean(data.hasVariants),
    listPrice: typeof data.listPrice === "number" ? data.listPrice : undefined,
    salePrice: typeof data.salePrice === "number" ? data.salePrice : undefined,
    gstRate: typeof data.gstRate === "number" ? data.gstRate : undefined,
    taxType: typeof data.taxType === "string" ? data.taxType : undefined,
    totalStock: typeof data.totalStock === "number" ? data.totalStock : undefined,
    variants: Array.isArray(data.variants) ? (data.variants as ProductItem["variants"]) : undefined,
    status: typeof data.status === "string" ? data.status : undefined,
  };
}

function mapPurchaseSnapshot(id: string, d: Record<string, unknown>): PurchaseEntryRecord {
  const hasVarAttr = Boolean(d.brand || d.size || d.color || d.design);
  return {
    id,
    purchaseNo: String(d.purchaseNo || d.shortcode || id.slice(0, 8)),
    hasVariant: d.hasVariant !== undefined ? Boolean(d.hasVariant) : hasVarAttr,
    shortcode: String(d.shortcode || ""),
    productId: String(d.productId || ""),
    productSku: String(d.productSku || ""),
    productName: String(d.productName || d.title || ""),
    categoryId: String(d.categoryId || ""),
    categoryName: String(d.categoryName || ""),
    brand: String(d.brand || ""),
    size: String(d.size || ""),
    color: String(d.color || ""),
    design: String(d.design || ""),
    listPrice: Number(d.listPrice) || 0,
    discountRupees: Number(d.discountRupees) || 0,
    salePrice: Number(d.salePrice) || 0,
    layoutId: String(d.layoutId || ""),
    layoutName: String(d.layoutName || "Standard"),
    stockCount: Number(d.stockCount) || 0,
    barcodes: Array.isArray(d.barcodes) ? d.barcodes.map(String) : [],
    usedBarcodes: Array.isArray(d.usedBarcodes) ? d.usedBarcodes.map(String) : [],
    createdAt: String(d.createdAt || ""),
    updatedAt: String(d.updatedAt || ""),
  };
}

export default function ProductDetailView({ productDocId }: ProductDetailViewProps) {
  const { canEdit } = useAuth();
  const isEditable = canEdit("/products");

  const [product, setProduct] = useState<ProductItem | null>(null);
  const [purchases, setPurchases] = useState<PurchaseEntryRecord[]>([]);
  const [shortCodeDocs, setShortCodeDocs] = useState<
    Array<{
      shortcode: string;
      brand: string;
      size: string;
      color: string;
      design: string;
      listPrice: number;
      discountRupees: number;
      salePrice: number;
      layoutName: string;
      updatedAt: string;
    }>
  >([]);
  const [usedBarcodesMap, setUsedBarcodesMap] = useState<Record<string, UsedBarcodeMeta>>({});
  const [reservedBarcodesMap, setReservedBarcodesMap] = useState<Record<string, ReservedBarcodeMeta>>({});
  const [barcodeFilter, setBarcodeFilter] = useState<"all" | "available" | "reserved" | "used">("all");
  const [barcodePage, setBarcodePage] = useState<number>(1);
  const [copiedBarcode, setCopiedBarcode] = useState<string | null>(null);
  const [expandedPurchaseId, setExpandedPurchaseId] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [notFound, setNotFound] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<ProductDetailTab>("info");
  const [editing, setEditing] = useState<boolean>(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const loadProductData = useCallback(async () => {
    const [snap, purSnap, usedSnap, reservedSnap, scSnap] = await Promise.all([
      getDoc(doc(db, "products", productDocId)),
      getDocs(query(collection(db, "purchases"), where("productId", "==", productDocId))),
      getDocs(query(collection(db, "used_barcodes"), where("productId", "==", productDocId))),
      getDocs(query(collection(db, "reserved_barcodes"), where("productId", "==", productDocId))),
      getDocs(query(collection(db, "shortcodes"), where("productId", "==", productDocId))),
    ]);

    if (!snap.exists()) {
      return null;
    }

    const nextUsedMap: Record<string, UsedBarcodeMeta> = {};
    purSnap.docs.forEach((d) => {
      const data = d.data();
      if (Array.isArray(data.usedBarcodes)) {
        for (const rawBc of data.usedBarcodes) {
          const bc = String(rawBc || "").trim();
          if (bc && !nextUsedMap[bc]) {
            nextUsedMap[bc] = {};
          }
        }
      }
    });
    usedSnap.docs.forEach((d) => {
      const data = d.data();
      const bc = String(data.barcode || d.id || "").trim();
      if (bc) {
        nextUsedMap[bc] = {
          billNo: typeof data.billNo === "string" ? data.billNo : undefined,
          usedAt: typeof data.usedAt === "string" ? data.usedAt : undefined,
          price: typeof data.price === "number" ? data.price : undefined,
        };
      }
    });

    const nextReservedMap: Record<string, ReservedBarcodeMeta> = {};
    reservedSnap.docs.forEach((d) => {
      const data = d.data();
      const bc = String(data.barcode || d.id || "").trim();
      if (bc && !nextUsedMap[bc]) {
        nextReservedMap[bc] = {
          reservedAt: typeof data.reservedAt === "string" ? data.reservedAt : undefined,
        };
      }
    });

    const purList = purSnap.docs
      .map((d) => mapPurchaseSnapshot(d.id, d.data()))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const scDocs = scSnap.docs.map((d) => {
      const data = d.data();
      return {
        shortcode: String(data.shortcode || d.id || "").trim().toUpperCase(),
        brand: String(data.brand || ""),
        size: String(data.size || ""),
        color: String(data.color || ""),
        design: String(data.design || ""),
        listPrice: Number(data.listPrice) || 0,
        discountRupees: Number(data.discountRupees) || 0,
        salePrice: Number(data.salePrice) || 0,
        layoutName: String(data.layoutName || "Standard"),
        updatedAt: String(data.updatedAt || ""),
      };
    });

    return {
      product: mapProductSnapshot(snap.id, snap.data()),
      purchases: purList,
      shortCodeDocs: scDocs,
      usedMap: nextUsedMap,
      reservedMap: nextReservedMap,
    };
  }, [productDocId]);

  const loadProduct = useCallback(async () => {
    setLoading(true);
    setNotFound(false);
    try {
      const res = await loadProductData();
      if (!res) {
        setProduct(null);
        setNotFound(true);
        return;
      }
      setProduct(res.product);
      setPurchases(res.purchases);
      setShortCodeDocs(res.shortCodeDocs);
      setUsedBarcodesMap(res.usedMap);
      setReservedBarcodesMap(res.reservedMap);
    } catch (err) {
      console.error("Failed to load product details:", err);
      setToast({
        type: "error",
        message: err instanceof Error ? err.message : "Failed to load product details",
      });
    } finally {
      setLoading(false);
    }
  }, [loadProductData]);

  useEffect(() => {
    let cancelled = false;

    async function initProduct() {
      try {
        const res = await loadProductData();
        if (cancelled) return;
        if (!res) {
          setProduct(null);
          setNotFound(true);
          return;
        }
        setNotFound(false);
        setProduct(res.product);
        setPurchases(res.purchases);
        setShortCodeDocs(res.shortCodeDocs);
        setUsedBarcodesMap(res.usedMap);
        setReservedBarcodesMap(res.reservedMap);
      } catch (err) {
        if (!cancelled) {
          console.error("Failed to load product details:", err);
          setToast({
            type: "error",
            message: err instanceof Error ? err.message : "Failed to load product details",
          });
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void initProduct();
    return () => {
      cancelled = true;
    };
  }, [loadProductData]);

  if (loading) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center h-[calc(100vh-3rem)] bg-white gap-3 text-zinc-500">
        <RefreshCw className="h-6 w-6 animate-spin text-[#107548]" />
        <span className="text-xs font-mono">Loading product details...</span>
      </div>
    );
  }

  if (notFound || !product) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center h-[calc(100vh-3rem)] bg-white p-6 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-100 text-zinc-400 border border-zinc-200 mb-3">
          <Package className="h-6 w-6" />
        </div>
        <h2 className="text-sm font-bold text-zinc-900">Product Not Found</h2>
        <p className="text-xs text-zinc-500 mt-1 max-w-xs">
          This product may have been deleted or the link is invalid.
        </p>
        <Link
          href="/products"
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#107548] px-4 py-2 text-xs font-medium text-white hover:bg-[#0d603a]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Products</span>
        </Link>
      </div>
    );
  }

  const displayName = product.name || product.title;

  // Build full list of barcodes from all linked purchases (no shortcode filtering)
  const seenBarcodes = new Set<string>();
  const allAttachedBarcodes: AttachedBarcodeCardItem[] = [];

  for (const pur of purchases) {
    for (const rawBc of pur.barcodes) {
      const bc = String(rawBc || "").trim();
      if (!bc || seenBarcodes.has(bc)) continue;
      seenBarcodes.add(bc);
      const usedMeta = usedBarcodesMap[bc];
      const reservedMeta = !usedMeta ? reservedBarcodesMap[bc] : undefined;
      const status: "available" | "reserved" | "sold" = usedMeta
        ? "sold"
        : reservedMeta
          ? "reserved"
          : "available";
      allAttachedBarcodes.push({
        barcode: bc,
        purchaseNo: pur.purchaseNo,
        purchaseId: pur.id,
        hasVariant: pur.hasVariant,
        shortcode: String(pur.shortcode || "").trim().toUpperCase(),
        brand: pur.brand,
        size: pur.size,
        color: pur.color,
        design: pur.design,
        salePrice: pur.salePrice,
        listPrice: pur.listPrice,
        createdAt: pur.createdAt,
        status,
        isUsed: Boolean(usedMeta),
        usedMeta,
        reservedMeta,
      });
    }
  }

  // Sort Available first, then Reserved in POS, then Sold
  const statusRank = { available: 0, reserved: 1, sold: 2 };
  const sortedBarcodes = [...allAttachedBarcodes].sort((a, b) => {
    if (statusRank[a.status] !== statusRank[b.status]) {
      return statusRank[a.status] - statusRank[b.status];
    }
    return b.createdAt.localeCompare(a.createdAt);
  });
  const availableBarcodesCount = sortedBarcodes.filter((item) => item.status === "available").length;
  const reservedBarcodesCount = sortedBarcodes.filter((item) => item.status === "reserved").length;
  const usedBarcodesCount = sortedBarcodes.filter((item) => item.status === "sold").length;
  // Stock count is strictly the count of available barcodes
  const stockCountFromBarcodes = availableBarcodesCount;

  const filteredBarcodes = sortedBarcodes.filter((item) => {
    if (barcodeFilter === "available") return item.status === "available";
    if (barcodeFilter === "reserved") return item.status === "reserved";
    if (barcodeFilter === "used") return item.status === "sold";
    return true;
  });

  // Aggregate Variant Short Codes for the Short Codes tab
  const shortCodeMap = new Map<string, ProductShortCodeSummary>();
  for (const sc of shortCodeDocs) {
    if (!sc.shortcode) continue;
    shortCodeMap.set(sc.shortcode, {
      ...sc,
      purchaseCount: 0,
      totalBarcodes: 0,
      availableBarcodes: 0,
      usedBarcodes: 0,
    });
  }
  for (const pur of purchases) {
    const code = String(pur.shortcode || "").trim().toUpperCase();
    if (!code) continue;
    const usedInPur = pur.barcodes.filter((bc) => Boolean(usedBarcodesMap[String(bc || "").trim()])).length;
    const totalInPur = pur.barcodes.length;
    const availInPur = Math.max(0, totalInPur - usedInPur);
    const existing = shortCodeMap.get(code);
    if (existing) {
      existing.purchaseCount += 1;
      existing.totalBarcodes += totalInPur;
      existing.availableBarcodes += availInPur;
      existing.usedBarcodes += usedInPur;
      if (!existing.brand && pur.brand) existing.brand = pur.brand;
      if (!existing.size && pur.size) existing.size = pur.size;
      if (!existing.color && pur.color) existing.color = pur.color;
      if (!existing.design && pur.design) existing.design = pur.design;
      if (pur.salePrice > 0) existing.salePrice = pur.salePrice;
      if (pur.listPrice > 0) existing.listPrice = pur.listPrice;
      if (pur.createdAt > existing.updatedAt) existing.updatedAt = pur.createdAt;
    } else {
      shortCodeMap.set(code, {
        shortcode: code,
        brand: pur.brand,
        size: pur.size,
        color: pur.color,
        design: pur.design,
        listPrice: pur.listPrice,
        discountRupees: pur.discountRupees,
        salePrice: pur.salePrice,
        layoutName: pur.layoutName,
        purchaseCount: 1,
        totalBarcodes: totalInPur,
        availableBarcodes: availInPur,
        usedBarcodes: usedInPur,
        updatedAt: pur.createdAt,
      });
    }
  }
  const shortCodeSummaries = Array.from(shortCodeMap.values()).sort((a, b) =>
    a.shortcode.localeCompare(b.shortcode)
  );
  const totalBarcodePages = Math.max(1, Math.ceil(filteredBarcodes.length / BARCODES_PER_PAGE));
  const safeBarcodePage = Math.min(barcodePage, totalBarcodePages);
  const displayedBarcodes = filteredBarcodes.slice(
    (safeBarcodePage - 1) * BARCODES_PER_PAGE,
    safeBarcodePage * BARCODES_PER_PAGE
  );

  const handleCopyBarcode = async (bc: string) => {
    try {
      await navigator.clipboard.writeText(bc);
      setCopiedBarcode(bc);
      setTimeout(() => setCopiedBarcode((curr) => (curr === bc ? null : curr)), 1500);
    } catch {
      // Clipboard unsupported
    }
  };

  const hasAdditionalFields = Boolean(
    product.description ||
      product.brandName ||
      product.barcode ||
      product.salePrice !== undefined ||
      product.listPrice !== undefined ||
      product.gstRate !== undefined ||
      product.status
  );

  const tabs: Array<{ id: ProductDetailTab; label: string; count?: number; icon: typeof Info }> = [
    { id: "info", label: "Info", icon: Info },
    { id: "purchases", label: "Purchases", count: purchases.length, icon: ShoppingBag },
    { id: "shortcodes", label: "Short Codes", count: shortCodeSummaries.length, icon: Hash },
    { id: "barcodes", label: "Barcodes", count: sortedBarcodes.length, icon: Barcode },
  ];

  return (
    <div className="flex-1 flex flex-col min-h-0 md:h-[calc(100vh-3rem)] md:overflow-y-auto bg-zinc-50/40 font-sans select-none">
      {/* Top Header */}
      <div className="sticky top-0 z-20 border-b border-zinc-200 bg-white px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/products"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-zinc-200 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 transition-colors cursor-pointer"
            title="Back to Products"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-zinc-500">
              <Link href="/products" className="hover:underline">
                Product Manager
              </Link>
              <span className="text-zinc-300">/</span>
              <Link href="/products" className="hover:underline">
                Products
              </Link>
              <span className="text-zinc-300">/</span>
              <span className="font-semibold text-zinc-800 truncate">{displayName}</span>
            </div>
            <div className="flex items-center gap-2.5 mt-0.5 flex-wrap">
              <h1 className="text-base font-bold text-zinc-900 tracking-tight truncate">
                {displayName}
              </h1>
              {product.sku && (
                <span className="rounded border border-emerald-500/30 bg-emerald-50 px-2 py-0.5 text-[11px] font-mono font-semibold text-emerald-700">
                  {product.sku}
                </span>
              )}
              <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-mono font-bold text-[#107548]">
                Stock: {stockCountFromBarcodes}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadProduct()}
            className="flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 transition-colors cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5 text-zinc-500" />
            <span>Refresh</span>
          </button>
          {isEditable && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="flex items-center gap-1.5 rounded-lg bg-[#107548] hover:bg-[#0d603a] px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>Edit Product</span>
            </button>
          )}
        </div>
      </div>

      {/* Tab Bar */}
      <div className="border-b border-zinc-200 bg-white px-4 sm:px-6">
        <div className="flex items-center gap-1 overflow-x-auto whitespace-nowrap no-scrollbar">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative flex items-center gap-2 px-4 py-3 text-xs font-semibold transition-colors cursor-pointer ${
                  isActive
                    ? "text-[#107548]"
                    : "text-zinc-500 hover:text-zinc-800"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span
                    className={`rounded-full px-1.5 py-0.2 text-[10px] font-mono ${
                      isActive
                        ? "bg-emerald-50 text-[#107548] border border-emerald-200"
                        : "bg-zinc-100 text-zinc-600"
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
                {isActive && (
                  <span className="absolute inset-x-0 bottom-0 h-0.5 bg-[#107548] rounded-full" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Content */}
      <div className="flex-1 p-4 sm:p-6 w-full space-y-5">
        {activeTab === "info" && (
          <div className="space-y-5">
            {/* Stock Count Summary Strip (Count of Barcodes) */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 shadow-2xs">
                <div className="text-[10px] font-semibold uppercase text-emerald-700">
                  Stock Count (Available Barcodes)
                </div>
                <div className="mt-1 text-2xl font-extrabold font-mono text-[#107548]">
                  {stockCountFromBarcodes}
                </div>
              </div>
              <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-2xs">
                <div className="text-[10px] font-semibold uppercase text-zinc-400">
                  Total Barcodes Generated
                </div>
                <div className="mt-1 text-2xl font-bold font-mono text-zinc-900">
                  {sortedBarcodes.length}
                </div>
              </div>
              <div className="rounded-xl border border-orange-200 bg-orange-50/60 p-4 shadow-2xs">
                <div className="text-[10px] font-semibold uppercase text-orange-700">
                  Sold / Reserved in POS
                </div>
                <div className="mt-1 text-2xl font-bold font-mono text-orange-800">
                  {usedBarcodesCount} <span className="text-xs font-semibold text-amber-700">({reservedBarcodesCount} POS)</span>
                </div>
              </div>
              <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-2xs">
                <div className="text-[10px] font-semibold uppercase text-zinc-400">
                  Linked Purchases
                </div>
                <div className="mt-1 text-2xl font-bold font-mono text-zinc-900">
                  {purchases.length}
                </div>
              </div>
            </div>

            {/* Primary Product Info Card */}
            <div className="rounded-xl border border-zinc-200 bg-white shadow-2xs overflow-hidden">
              <div className="border-b border-zinc-100 bg-zinc-50/70 px-5 py-3.5 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Package className="h-4 w-4 text-[#107548]" />
                  <h2 className="text-xs font-bold text-zinc-900 uppercase tracking-wider">
                    Product Information
                  </h2>
                </div>
                <span className="text-[11px] font-mono text-zinc-400">
                  ID: {product.id}
                </span>
              </div>

              <div className="p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                <div className="rounded-xl border border-zinc-200 bg-zinc-50/60 p-4">
                  <div className="text-[10px] font-semibold uppercase text-zinc-400 flex items-center gap-1">
                    <Hash className="h-3 w-3" />
                    <span>SKU</span>
                  </div>
                  <div className="mt-1.5 font-mono text-sm font-bold text-emerald-700">
                    {product.sku || "—"}
                  </div>
                </div>

                <div className="rounded-xl border border-zinc-200 bg-zinc-50/60 p-4 sm:col-span-2 lg:col-span-2">
                  <div className="text-[10px] font-semibold uppercase text-zinc-400 flex items-center gap-1">
                    <Boxes className="h-3 w-3" />
                    <span>Name</span>
                  </div>
                  <div className="mt-1.5 text-sm font-bold text-zinc-900">
                    {displayName}
                  </div>
                </div>

                <div className="rounded-xl border border-zinc-200 bg-zinc-50/60 p-4">
                  <div className="text-[10px] font-semibold uppercase text-zinc-400 flex items-center gap-1">
                    <Tag className="h-3 w-3" />
                    <span>Category</span>
                  </div>
                  <div className="mt-1.5 font-semibold text-zinc-900">
                    {product.categoryName || "General"}
                  </div>
                  {product.categoryId && (
                    <div className="mt-0.5 text-[10px] font-mono text-zinc-400 truncate">
                      Category ID: {product.categoryId}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-zinc-200 bg-zinc-50/60 p-4">
                  <div className="text-[10px] font-semibold uppercase text-zinc-400 flex items-center gap-1">
                    <Barcode className="h-3 w-3" />
                    <span>HSN Code</span>
                  </div>
                  <div className="mt-1.5 font-mono text-sm font-semibold text-zinc-900">
                    {product.hsnCode || "—"}
                  </div>
                </div>

                <div className="rounded-xl border border-zinc-200 bg-zinc-50/60 p-4">
                  <div className="text-[10px] font-semibold uppercase text-zinc-400 flex items-center gap-1">
                    <Percent className="h-3 w-3" />
                    <span>Discountable or Not</span>
                  </div>
                  <div className="mt-1.5">
                    {product.discountable ? (
                      <span className="inline-flex items-center rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-semibold">
                        Yes (Discountable)
                      </span>
                    ) : (
                      <span className="inline-flex items-center rounded-full bg-zinc-100 text-zinc-600 border border-zinc-200 px-2.5 py-0.5 text-[11px] font-semibold">
                        No (Not Discountable)
                      </span>
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-zinc-200 bg-zinc-50/60 p-4">
                  <div className="text-[10px] font-semibold uppercase text-zinc-400 flex items-center gap-1">
                    <Calendar className="h-3 w-3" />
                    <span>Created At</span>
                  </div>
                  <div className="mt-1.5 font-mono text-zinc-800">
                    {formatDateTime(product.createdAt)}
                  </div>
                </div>

                <div className="rounded-xl border border-zinc-200 bg-zinc-50/60 p-4">
                  <div className="text-[10px] font-semibold uppercase text-zinc-400 flex items-center gap-1">
                    <Calendar className="h-3 w-3" />
                    <span>Last Updated</span>
                  </div>
                  <div className="mt-1.5 font-mono text-zinc-800">
                    {formatDateTime(product.updatedAt)}
                  </div>
                </div>
              </div>
            </div>

            {hasAdditionalFields && (
              <div className="rounded-xl border border-zinc-200 bg-white shadow-2xs overflow-hidden">
                <div className="border-b border-zinc-100 bg-zinc-50/70 px-5 py-3">
                  <h3 className="text-xs font-bold text-zinc-800 uppercase tracking-wider">
                    Additional Product Data
                  </h3>
                </div>
                <div className="p-5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  {product.brandName && (
                    <div className="rounded-lg border border-zinc-200 p-3">
                      <div className="text-[10px] uppercase text-zinc-400 font-semibold">Brand</div>
                      <div className="mt-1 font-semibold text-zinc-900">{product.brandName}</div>
                    </div>
                  )}
                  {product.barcode && (
                    <div className="rounded-lg border border-zinc-200 p-3">
                      <div className="text-[10px] uppercase text-zinc-400 font-semibold">Catalog Barcode</div>
                      <div className="mt-1 font-mono font-semibold text-zinc-900">{product.barcode}</div>
                    </div>
                  )}
                  {product.status && (
                    <div className="rounded-lg border border-zinc-200 p-3">
                      <div className="text-[10px] uppercase text-zinc-400 font-semibold">Status</div>
                      <div className="mt-1 font-semibold text-zinc-900">{product.status}</div>
                    </div>
                  )}
                  {product.salePrice !== undefined && (
                    <div className="rounded-lg border border-zinc-200 p-3">
                      <div className="text-[10px] uppercase text-zinc-400 font-semibold">Sale Price</div>
                      <div className="mt-1 font-mono font-semibold text-emerald-700">
                        ₹{Number(product.salePrice).toFixed(2)}
                      </div>
                    </div>
                  )}
                  {product.listPrice !== undefined && (
                    <div className="rounded-lg border border-zinc-200 p-3">
                      <div className="text-[10px] uppercase text-zinc-400 font-semibold">MRP / List Price</div>
                      <div className="mt-1 font-mono font-semibold text-zinc-700">
                        ₹{Number(product.listPrice).toFixed(2)}
                      </div>
                    </div>
                  )}
                  {product.gstRate !== undefined && (
                    <div className="rounded-lg border border-zinc-200 p-3">
                      <div className="text-[10px] uppercase text-zinc-400 font-semibold">GST</div>
                      <div className="mt-1 font-mono text-zinc-800">
                        {product.gstRate}% {product.taxType || ""}
                      </div>
                    </div>
                  )}
                  {product.description && (
                    <div className="col-span-2 sm:col-span-4 rounded-lg border border-zinc-200 p-3">
                      <div className="text-[10px] uppercase text-zinc-400 font-semibold">Description</div>
                      <p className="mt-1 text-zinc-700 leading-relaxed">{product.description}</p>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === "purchases" && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-2xs">
                <div className="text-[10px] font-semibold uppercase text-zinc-400">
                  Linked Purchases
                </div>
                <div className="mt-1 text-lg font-bold font-mono text-zinc-900">
                  {purchases.length}
                </div>
              </div>
              <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-2xs">
                <div className="text-[10px] font-semibold uppercase text-zinc-400">
                  Total Purchased Qty
                </div>
                <div className="mt-1 text-lg font-bold font-mono text-zinc-900">
                  {purchases.reduce((sum, p) => sum + (p.stockCount || p.barcodes.length || 0), 0)} units
                </div>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 shadow-2xs flex items-center justify-between">
                <div>
                  <div className="text-[10px] font-semibold uppercase text-emerald-700">
                    Available Stock (Barcodes)
                  </div>
                  <div className="mt-1 text-lg font-bold font-mono text-[#107548]">
                    {stockCountFromBarcodes} units
                  </div>
                </div>
                <Link
                  href="/purchases"
                  className="rounded-lg bg-[#107548] hover:bg-[#0d603a] px-3 py-1.5 text-xs font-semibold text-white"
                >
                  + Add Purchase
                </Link>
              </div>
            </div>

            {purchases.length === 0 ? (
              <div className="rounded-xl border border-zinc-200 bg-white p-12 text-center shadow-2xs">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-zinc-100 text-zinc-400 border border-zinc-200 mb-3">
                  <ShoppingBag className="h-5 w-5" />
                </div>
                <h3 className="text-sm font-semibold text-zinc-800">No Purchases Yet</h3>
                <p className="text-xs text-zinc-500 mt-1">
                  Purchases linked to this product will appear here automatically.
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-zinc-200 bg-white shadow-2xs overflow-hidden">
                {/* Mobile Card-Based Purchase History */}
                <div className="md:hidden p-3 space-y-3 bg-zinc-50/50">
                  {purchases.map((pur) => {
                    const isExpanded = expandedPurchaseId === pur.id;
                    const attrs = [pur.size, pur.color, pur.design].filter(Boolean).join(" · ");
                    return (
                      <div
                        key={pur.id}
                        className="rounded-2xl border border-zinc-200 bg-white p-3.5 shadow-2xs space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-mono font-bold text-xs text-emerald-700">
                                #{pur.purchaseNo}
                              </span>
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[9px] font-semibold ${
                                  pur.hasVariant
                                    ? "bg-blue-50 border-blue-200 text-blue-700"
                                    : "bg-zinc-100 border-zinc-200 text-zinc-600"
                                }`}
                              >
                                {pur.hasVariant ? "VARIANT" : "NOT VARIANT"}
                              </span>
                              {pur.hasVariant && pur.shortcode && (
                                <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-emerald-800">
                                  {pur.shortcode}
                                </span>
                              )}
                            </div>
                            <div className="text-[10.5px] font-mono text-zinc-500 mt-0.5">
                              {formatDateTime(pur.createdAt)}
                            </div>
                          </div>
                          <span className="rounded-lg bg-emerald-50 border border-emerald-200 px-2 py-0.5 font-mono text-xs font-bold text-emerald-800">
                            {pur.stockCount} pcs
                          </span>
                        </div>

                        {(pur.brand || attrs) && (
                          <div className="text-xs text-zinc-700">
                            <span className="font-semibold">{pur.brand || "—"}</span>
                            {attrs && <span className="text-zinc-500"> · {attrs}</span>}
                          </div>
                        )}

                        <div className="grid grid-cols-3 gap-2 rounded-xl bg-zinc-50 border border-zinc-100 p-2 text-center font-mono text-xs">
                          <div>
                            <div className="text-[9px] text-zinc-400 uppercase">List</div>
                            <div className="text-zinc-600">₹{pur.listPrice.toFixed(0)}</div>
                          </div>
                          <div>
                            <div className="text-[9px] text-zinc-400 uppercase">Disc</div>
                            <div className="text-amber-700">-₹{pur.discountRupees.toFixed(0)}</div>
                          </div>
                          <div>
                            <div className="text-[9px] text-zinc-400 uppercase">Sale</div>
                            <div className="font-bold text-emerald-700">
                              ₹{pur.salePrice.toFixed(2)}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-zinc-100">
                          <span className="text-[11px] text-zinc-500 truncate">
                            {pur.layoutName}
                          </span>
                          <button
                            type="button"
                            onClick={() => setExpandedPurchaseId(isExpanded ? null : pur.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-[10.5px] font-semibold text-zinc-700 hover:bg-zinc-50 cursor-pointer shrink-0"
                          >
                            <span>{pur.barcodes.length} Codes</span>
                            {isExpanded ? (
                              <ChevronUp className="h-3 w-3" />
                            ) : (
                              <ChevronDown className="h-3 w-3" />
                            )}
                          </button>
                        </div>

                        {isExpanded && (
                          <div className="rounded-xl bg-zinc-50 border border-zinc-200 p-2.5">
                            <div className="text-[10px] font-semibold uppercase text-zinc-500 mb-1.5">
                              Barcodes ({pur.barcodes.length})
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {pur.barcodes.map((bc) => {
                                const isUsedBc = Boolean(usedBarcodesMap[bc]);
                                return (
                                  <span
                                    key={bc}
                                    className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                                      isUsedBc
                                        ? "border-orange-300 bg-orange-50 text-orange-800"
                                        : "border-emerald-200 bg-emerald-50/70 text-emerald-800"
                                    }`}
                                    title={isUsedBc ? "Used in settled POS bill" : "Available"}
                                  >
                                    {bc} {isUsedBc ? "(Used)" : ""}
                                  </span>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full min-w-[880px] text-left text-xs border-collapse">
                    <thead className="bg-zinc-50 border-b border-zinc-200 text-zinc-500 font-mono text-[11px] uppercase">
                      <tr>
                        <th className="px-3.5 py-2.5 border-r border-zinc-200/60">Date</th>
                        <th className="px-3.5 py-2.5 border-r border-zinc-200/60">Purchase ID</th>
                        <th className="px-3.5 py-2.5 border-r border-zinc-200/60">Type / Variant</th>
                        <th className="px-3.5 py-2.5 border-r border-zinc-200/60 text-right">List</th>
                        <th className="px-3.5 py-2.5 border-r border-zinc-200/60 text-right">Disc</th>
                        <th className="px-3.5 py-2.5 border-r border-zinc-200/60 text-right">Sale</th>
                        <th className="px-3.5 py-2.5 border-r border-zinc-200/60 text-center">Qty</th>
                        <th className="px-3.5 py-2.5 border-r border-zinc-200/60">Sticker Layout</th>
                        <th className="px-3.5 py-2.5 text-right">Barcodes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100 text-[11px]">
                      {purchases.map((pur) => {
                        const isExpanded = expandedPurchaseId === pur.id;
                        const attrs = [pur.size, pur.color, pur.design].filter(Boolean).join(" · ");
                        return (
                          <Fragment key={pur.id}>
                            <tr className="hover:bg-zinc-50/70">
                              <td className="px-3.5 py-2.5 border-r border-zinc-200/60 font-mono text-zinc-600 whitespace-nowrap">
                                {formatDateTime(pur.createdAt)}
                              </td>
                              <td className="px-3.5 py-2.5 border-r border-zinc-200/60 font-mono">
                                <span className="font-bold text-emerald-700">#{pur.purchaseNo}</span>
                              </td>
                              <td className="px-3.5 py-2.5 border-r border-zinc-200/60">
                                {pur.hasVariant ? (
                                  <>
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="rounded bg-blue-50 border border-blue-200 px-1 py-0.2 text-[9px] font-semibold text-blue-700">
                                        VARIANT
                                      </span>
                                      {pur.shortcode && (
                                        <span className="rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.2 font-mono text-[9.5px] font-bold text-emerald-800">
                                          {pur.shortcode}
                                        </span>
                                      )}
                                      <span className="font-semibold text-zinc-800">{pur.brand || "—"}</span>
                                    </div>
                                    {attrs && <div className="text-[10px] text-zinc-500 mt-0.5">{attrs}</div>}
                                  </>
                                ) : (
                                  <span className="rounded bg-zinc-100 border border-zinc-200 px-1.5 py-0.5 text-[9.5px] font-semibold text-zinc-600">
                                    Not Variant
                                  </span>
                                )}
                              </td>
                              <td className="px-3.5 py-2.5 border-r border-zinc-200/60 text-right font-mono text-zinc-500">
                                ₹{pur.listPrice.toFixed(0)}
                              </td>
                              <td className="px-3.5 py-2.5 border-r border-zinc-200/60 text-right font-mono text-amber-700">
                                -₹{pur.discountRupees.toFixed(0)}
                              </td>
                              <td className="px-3.5 py-2.5 border-r border-zinc-200/60 text-right font-mono font-bold text-emerald-700">
                                ₹{pur.salePrice.toFixed(2)}
                              </td>
                              <td className="px-3.5 py-2.5 border-r border-zinc-200/60 text-center font-mono font-semibold text-zinc-900">
                                {pur.stockCount}
                              </td>
                              <td className="px-3.5 py-2.5 border-r border-zinc-200/60 text-zinc-600">
                                {pur.layoutName}
                              </td>
                              <td className="px-3.5 py-2.5 text-right">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedPurchaseId(isExpanded ? null : pur.id)
                                  }
                                  className="inline-flex items-center gap-1 rounded border border-zinc-200 bg-white px-2 py-1 text-[10px] font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                                >
                                  <span>{pur.barcodes.length} Codes</span>
                                  {isExpanded ? (
                                    <ChevronUp className="h-3 w-3" />
                                  ) : (
                                    <ChevronDown className="h-3 w-3" />
                                  )}
                                </button>
                              </td>
                            </tr>
                            {isExpanded && (
                              <tr key={`${pur.id}_barcodes`} className="bg-zinc-50/70">
                                <td colSpan={9} className="px-4 py-3">
                                  <div className="text-[10px] font-semibold uppercase text-zinc-500 mb-1.5">
                                    Generated Unique Barcodes ({pur.barcodes.length})
                                  </div>
                                  <div className="flex flex-wrap gap-1.5">
                                    {pur.barcodes.map((bc) => {
                                      const isUsedBc = Boolean(usedBarcodesMap[bc]);
                                      return (
                                        <span
                                          key={bc}
                                          className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                                            isUsedBc
                                              ? "border-orange-300 bg-orange-50 text-orange-800"
                                              : "border-emerald-200 bg-emerald-50/70 text-emerald-800"
                                          }`}
                                          title={isUsedBc ? "Used in settled POS bill" : "Available"}
                                        >
                                          {bc} {isUsedBc ? "(Used)" : ""}
                                        </span>
                                      );
                                    })}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: SHORT CODES */}
        {activeTab === "shortcodes" && (
          <div className="space-y-4">
            <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-2xs flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-zinc-900">
                  Variant Short Codes ({shortCodeSummaries.length})
                </h2>
                <p className="text-xs text-zinc-500">
                  Short codes created on Variant purchases for this product, with live barcode stock.
                </p>
              </div>
              <Link
                href="/purchases"
                className="rounded-lg bg-[#107548] hover:bg-[#0d603a] px-3 py-1.5 text-xs font-semibold text-white"
              >
                + Add Variant Purchase
              </Link>
            </div>

            {shortCodeSummaries.length === 0 ? (
              <div className="rounded-xl border border-zinc-200 bg-white p-12 text-center shadow-2xs">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-zinc-100 text-zinc-400 border border-zinc-200 mb-3">
                  <Hash className="h-5 w-5" />
                </div>
                <h3 className="text-sm font-semibold text-zinc-800">No Short Codes Yet</h3>
                <p className="text-xs text-zinc-500 mt-1">
                  Variant purchases with a Short Code will appear here automatically.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {shortCodeSummaries.map((sc) => {
                  const spec = [sc.brand, sc.size, sc.color, sc.design]
                    .filter(Boolean)
                    .join(" · ");
                  return (
                    <div
                      key={sc.shortcode}
                      className="rounded-xl border border-zinc-200 bg-white p-4 shadow-2xs space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-mono text-sm font-extrabold text-[#107548]">
                              {sc.shortcode}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleCopyBarcode(sc.shortcode)}
                              className="rounded p-1 text-zinc-400 hover:text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                              title="Copy short code"
                            >
                              {copiedBarcode === sc.shortcode ? (
                                <Check className="h-3.5 w-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                          <div className="mt-1.5 text-xs font-medium text-zinc-700">
                            {spec || "Variant item"}
                          </div>
                        </div>
                        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-mono text-[11px] font-bold text-emerald-800">
                          Stock: {sc.availableBarcodes}
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-2 rounded-lg bg-zinc-50 border border-zinc-100 p-2 text-center font-mono text-xs">
                        <div>
                          <div className="text-[9px] text-zinc-400 uppercase">List</div>
                          <div className="text-zinc-600">₹{sc.listPrice.toFixed(0)}</div>
                        </div>
                        <div>
                          <div className="text-[9px] text-zinc-400 uppercase">Disc</div>
                          <div className="text-amber-700">-₹{sc.discountRupees.toFixed(0)}</div>
                        </div>
                        <div>
                          <div className="text-[9px] text-zinc-400 uppercase">Sale</div>
                          <div className="font-bold text-emerald-700">
                            ₹{sc.salePrice.toFixed(2)}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-zinc-500 pt-1 border-t border-zinc-100">
                        <span>
                          {sc.purchaseCount} purchase{sc.purchaseCount === 1 ? "" : "s"}
                        </span>
                        <span className="font-mono">
                          {sc.availableBarcodes} avail / {sc.usedBarcodes} used
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 4: BARCODES */}
        {activeTab === "barcodes" && (
          <div className="space-y-4">
            <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-xs font-semibold text-zinc-700">
                    <Barcode className="h-3.5 w-3.5 text-zinc-500" />
                    Showing {displayedBarcodes.length} of {filteredBarcodes.length}
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                    <span className="h-2 w-2 rounded-full bg-emerald-500" />
                    Available (Stock): {availableBarcodesCount}
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">
                    <span className="h-2 w-2 rounded-full bg-amber-500" />
                    Reserved in POS: {reservedBarcodesCount}
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-orange-200 bg-orange-50 px-2.5 py-1 text-xs font-semibold text-orange-700">
                    <span className="h-2 w-2 rounded-full bg-orange-500" />
                    Sold: {usedBarcodesCount}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: "all", label: `All (${sortedBarcodes.length})` },
                      { id: "available", label: `Available (${availableBarcodesCount})` },
                      { id: "reserved", label: `Reserved in POS (${reservedBarcodesCount})` },
                      { id: "used", label: `Sold (${usedBarcodesCount})` },
                    ] as const
                  ).map((f) => {
                    const active = barcodeFilter === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => {
                          setBarcodeFilter(f.id);
                          setBarcodePage(1);
                        }}
                        className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                          active
                            ? f.id === "available"
                              ? "bg-emerald-600 text-white"
                              : f.id === "reserved"
                              ? "bg-amber-600 text-white"
                              : f.id === "used"
                              ? "bg-orange-600 text-white"
                              : "bg-zinc-900 text-white"
                            : "border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
                        }`}
                      >
                        {f.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {displayedBarcodes.length === 0 ? (
              <div className="rounded-xl border border-zinc-200 bg-white px-5 py-12 text-center shadow-sm">
                <Barcode className="mx-auto h-10 w-10 text-zinc-200" />
                <p className="mt-3 text-sm font-semibold text-zinc-700">
                  {sortedBarcodes.length === 0
                    ? "No barcodes generated from purchases for this product yet"
                    : `No ${barcodeFilter === "available" ? "available" : barcodeFilter === "reserved" ? "reserved" : "sold"} barcodes found`}
                </p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {displayedBarcodes.map((item) => {
                    const spec = [item.brand, item.size, item.color, item.design]
                      .filter(Boolean)
                      .join(" / ");
                    const isSold = item.status === "sold";
                    const isReserved = item.status === "reserved";
                    return (
                      <div
                        key={item.barcode}
                        className={`rounded-xl border p-4 shadow-sm transition-all ${
                          isSold
                            ? "border-orange-300 bg-orange-50/85 hover:border-orange-400"
                            : isReserved
                            ? "border-amber-300 bg-amber-50/80 hover:border-amber-400"
                            : "border-emerald-300 bg-emerald-50/75 hover:border-emerald-400"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`font-mono text-sm font-bold tracking-tight ${
                                  isSold
                                    ? "text-orange-950"
                                    : isReserved
                                    ? "text-amber-950"
                                    : "text-emerald-950"
                                }`}
                              >
                                {item.barcode}
                              </span>
                              <button
                                type="button"
                                onClick={() => void handleCopyBarcode(item.barcode)}
                                className={`rounded p-1 transition-colors cursor-pointer ${
                                  isSold
                                    ? "text-orange-700 hover:bg-orange-100"
                                    : isReserved
                                    ? "text-amber-700 hover:bg-amber-100"
                                    : "text-emerald-700 hover:bg-emerald-100"
                                }`}
                                title="Copy barcode"
                              >
                                {copiedBarcode === item.barcode ? (
                                  <Check className="h-3.5 w-3.5" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                              </button>
                            </div>
                            <div className="mt-1 flex items-center gap-1.5 flex-wrap text-[11px] font-medium text-zinc-600">
                              <ShoppingBag className="h-3 w-3 shrink-0 text-zinc-400" />
                              <span className="font-mono font-semibold text-zinc-800">
                                Purchase #{item.purchaseNo}
                              </span>
                              {item.shortcode && (
                                <span className="rounded border border-emerald-200 bg-white/80 px-1.5 py-0.2 font-mono text-[10px] font-bold text-emerald-800">
                                  {item.shortcode}
                                </span>
                              )}
                            </div>
                          </div>

                          <span
                            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                              isSold
                                ? "border-orange-300 bg-orange-100 text-orange-800"
                                : isReserved
                                ? "border-amber-300 bg-amber-100 text-amber-800"
                                : "border-emerald-300 bg-emerald-100 text-emerald-800"
                            }`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                isSold
                                  ? "bg-orange-600"
                                  : isReserved
                                  ? "bg-amber-600"
                                  : "bg-emerald-600"
                              }`}
                            />
                            {isSold ? "Sold" : isReserved ? "Reserved in POS" : "Available"}
                          </span>
                        </div>

                        <p className="mt-2.5 truncate text-xs font-medium text-zinc-700">
                          {spec || (item.hasVariant ? "Variant" : "Not Variant")}
                        </p>

                        <div
                          className={`mt-3 flex items-center justify-between border-t pt-2.5 text-[11px] ${
                            isSold
                              ? "border-orange-200/80"
                              : isReserved
                              ? "border-amber-200/80"
                              : "border-emerald-200/80"
                          }`}
                        >
                          <div>
                            <span className="text-zinc-500">Sale: </span>
                            <span className="font-bold text-zinc-900">
                              ₹{item.salePrice.toLocaleString("en-IN")}
                            </span>
                          </div>
                          {isSold ? (
                            <div className="text-right text-orange-800 font-medium">
                              {item.usedMeta?.billNo ? `Bill ${item.usedMeta.billNo}` : "Sold in POS"}
                              {item.usedMeta?.usedAt ? ` • ${formatDateTime(item.usedMeta.usedAt)}` : ""}
                            </div>
                          ) : isReserved ? (
                            <div className="flex items-center gap-2 text-right text-amber-800 font-medium">
                              <span>In active POS bill</span>
                              {isEditable && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    void releaseReservedBarcodes(db, [item.barcode]).then(() =>
                                      void loadProduct()
                                    );
                                  }}
                                  className="rounded border border-amber-300 bg-white px-1.5 py-0.5 text-[10px] font-bold text-amber-800 hover:bg-amber-100 cursor-pointer"
                                  title="Release POS reservation"
                                >
                                  Release
                                </button>
                              )}
                            </div>
                          ) : (
                            <div className="text-right text-emerald-800 font-medium">
                              {formatDateTime(item.createdAt)}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {totalBarcodePages > 1 && (
                  <div className="flex items-center justify-between rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-xs shadow-sm">
                    <span className="font-medium text-zinc-600">
                      Page {safeBarcodePage} of {totalBarcodePages} ({BARCODES_PER_PAGE} per page)
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={safeBarcodePage <= 1}
                        onClick={() => setBarcodePage((p) => Math.max(1, p - 1))}
                        className="rounded-lg border border-zinc-200 bg-white px-3 py-1 font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 cursor-pointer"
                      >
                        Prev {BARCODES_PER_PAGE}
                      </button>
                      <button
                        type="button"
                        disabled={safeBarcodePage >= totalBarcodePages}
                        onClick={() => setBarcodePage((p) => Math.min(totalBarcodePages, p + 1))}
                        className="rounded-lg border border-zinc-200 bg-white px-3 py-1 font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 cursor-pointer"
                      >
                        Next {BARCODES_PER_PAGE}
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Edit Modal */}
      <EditProductModal
        product={editing ? product : null}
        onClose={() => setEditing(false)}
        onUpdated={(updated) => {
          setProduct(updated);
          setToast({
            type: "success",
            message: `Product "${updated.name || updated.title}" updated successfully!`,
          });
        }}
        onError={(msg) => setToast({ type: "error", message: msg })}
      />

      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
