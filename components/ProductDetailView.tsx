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
      <div className="flex-1 flex flex-col items-center justify-center h-[calc(100vh-3rem)] bg-[#f3f5f8] gap-3 text-[#475569]">
        <RefreshCw className="h-6 w-6 animate-spin text-[#2e6f52]" />
        <span className="text-xs font-mono">Loading product details...</span>
      </div>
    );
  }

  if (notFound || !product) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center h-[calc(100vh-3rem)] bg-[#f3f5f8] p-6 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-[3px] bg-[#eef7fc] text-[#b85418] border border-[#cbd5e1] mb-3">
          <Package className="h-6 w-6" />
        </div>
        <h2 className="text-sm font-medium text-[#0f172a]">Product Not Found</h2>
        <p className="text-xs text-[#4c6988] mt-1 max-w-xs">
          This product may have been deleted or the link is invalid.
        </p>
        <Link
          href="/products"
          className="mt-4 inline-flex items-center gap-1.5 rounded-[3px] border border-[#14532d] bg-[#15803d] px-4 py-2 text-xs font-medium text-white hover:bg-[#166534]"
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
    <div className="flex-1 flex flex-col min-h-0 md:h-[calc(100vh-3rem)] md:overflow-y-auto bg-[#f3f5f8] text-[#0f172a] font-sans select-none">
      {/* Top Header */}
      <div className="sticky top-0 z-20 border-b border-[#96410f] bg-[#b85418] text-white px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/products"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[3px] border border-[#cbd5e1] bg-white text-[#b85418] hover:bg-white hover:text-[#b85418] transition-colors cursor-pointer"
            title="Back to Products"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-white/85">
              <Link href="/products" className="hover:underline">
                Product Manager
              </Link>
              <span className="text-[#88a7cb]">/</span>
              <Link href="/products" className="hover:underline">
                Products
              </Link>
              <span className="text-[#88a7cb]">/</span>
              <span className="font-medium text-white truncate">{displayName}</span>
            </div>
            <div className="flex items-center gap-2.5 mt-0.5 flex-wrap">
              <h1 className="text-base font-medium text-white tracking-tight truncate">
                {displayName}
              </h1>
              {product.sku && (
                <span className="rounded border border-[#cbd5e1] bg-white/85 px-2 py-0.5 text-[11px] font-mono font-medium text-[#b85418]">
                  {product.sku}
                </span>
              )}
              <span className="rounded bg-[#ddf7ec] border border-[#99d8b5] px-2.5 py-0.5 text-[11px] font-mono font-medium text-[#0e6b4c]">
                Stock: {stockCountFromBarcodes}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadProduct()}
            className="flex items-center gap-1.5 rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs font-medium text-[#0f172a] hover:bg-[#f1f5f9] transition-colors cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5 text-[#456891]" />
            <span>Refresh</span>
          </button>
          {isEditable && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="flex items-center gap-1.5 rounded-[3px] border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-3.5 py-1.5 text-xs font-medium text-white shadow-xs transition-colors cursor-pointer"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>Edit Product</span>
            </button>
          )}
        </div>
      </div>

      {/* Tab Bar */}
      <div className="border-b border-[#cbd5e1] bg-[#f4f5f7] px-4 sm:px-6">
        <div className="flex items-center gap-1 overflow-x-auto whitespace-nowrap no-scrollbar">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative flex items-center gap-2 px-4 py-2.5 text-xs font-medium transition-colors cursor-pointer ${
                  isActive
                    ? "text-[#0f172a] bg-white border-x border-t border-[#cbd5e1] rounded-t-md -mb-px"
                    : "text-[#475569] hover:text-[#0f172a]"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span
                    className={`rounded px-1.5 py-0.2 text-[10px] font-mono ${
                      isActive
                        ? "bg-[#eef7fc] text-[#b85418] border border-[#cbd5e1]"
                        : "bg-[#eef7fc] text-[#355170]"
                    }`}
                  >
                    {tab.count}
                  </span>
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
              <div className="rounded-[3px] border border-[#99d8b5] bg-[#ddf7ec] p-4 shadow-2xs">
                <div className="text-[10px] font-medium uppercase text-[#0e6b4c]">
                  Stock Count (Available Barcodes)
                </div>
                <div className="mt-1 text-2xl font-medium font-mono text-[#0e6b4c]">
                  {stockCountFromBarcodes}
                </div>
              </div>
              <div className="rounded-[3px] border border-[#cbd5e1] bg-[#eef7fc] p-4 shadow-2xs">
                <div className="text-[10px] font-medium uppercase text-[#b85418]">
                  Total Barcodes Generated
                </div>
                <div className="mt-1 text-2xl font-medium font-mono text-[#0f172a]">
                  {sortedBarcodes.length}
                </div>
              </div>
              <div className="rounded-[3px] border border-[#e7ce7e] bg-[#fcf3cf] p-4 shadow-2xs">
                <div className="text-[10px] font-medium uppercase text-[#78350f]">
                  Sold / Reserved in POS
                </div>
                <div className="mt-1 text-2xl font-medium font-mono text-[#78350f]">
                  {usedBarcodesCount} <span className="text-xs font-medium text-[#78350f]">({reservedBarcodesCount} POS)</span>
                </div>
              </div>
              <div className="rounded-[3px] border border-[#c7cbe8] bg-[#e6e8fa] p-4 shadow-2xs">
                <div className="text-[10px] font-medium uppercase text-[#312e81]">
                  Linked Purchases
                </div>
                <div className="mt-1 text-2xl font-medium font-mono text-[#312e81]">
                  {purchases.length}
                </div>
              </div>
            </div>

            {/* Primary Product Info Card */}
            <div className="rounded-[3px] border border-[#cbd5e1] bg-white shadow-xs overflow-hidden">
              <div className="border-b border-[#cbd5e1] bg-[#83c7ed] text-[#0f172a] px-5 py-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Package className="h-4 w-4 text-[#0f172a]" />
                  <h2 className="text-xs font-medium text-[#0f172a] uppercase tracking-wider">
                    Product Information
                  </h2>
                </div>
                <span className="text-[11px] font-mono text-[#475569]">
                  ID: {product.id}
                </span>
              </div>

              <div className="p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                <div className="rounded-[3px] border border-[#99d8b5] bg-[#ddf7ec] p-4">
                  <div className="text-[10px] font-medium uppercase text-[#0e6b4c] flex items-center gap-1">
                    <Hash className="h-3 w-3" />
                    <span>SKU</span>
                  </div>
                  <div className="mt-1.5 font-mono text-sm font-medium text-[#0e6b4c]">
                    {product.sku || "—"}
                  </div>
                </div>

                <div className="rounded-[3px] border border-[#cbd5e1] bg-[#eef7fc] p-4 sm:col-span-2 lg:col-span-2">
                  <div className="text-[10px] font-medium uppercase text-[#b85418] flex items-center gap-1">
                    <Boxes className="h-3 w-3" />
                    <span>Name</span>
                  </div>
                  <div className="mt-1.5 text-sm font-medium text-[#0f172a]">
                    {displayName}
                  </div>
                </div>

                <div className="rounded-[3px] border border-[#c7cbe8] bg-[#e6e8fa] p-4">
                  <div className="text-[10px] font-medium uppercase text-[#312e81] flex items-center gap-1">
                    <Tag className="h-3 w-3" />
                    <span>Category</span>
                  </div>
                  <div className="mt-1.5 font-medium text-[#0f172a]">
                    {product.categoryName || "General"}
                  </div>
                  {product.categoryId && (
                    <div className="mt-0.5 text-[10px] font-mono text-[#5d7999] truncate">
                      Category ID: {product.categoryId}
                    </div>
                  )}
                </div>

                <div className="rounded-[3px] border border-[#e7ce7e] bg-[#fcf3cf] p-4">
                  <div className="text-[10px] font-medium uppercase text-[#78350f] flex items-center gap-1">
                    <Barcode className="h-3 w-3" />
                    <span>HSN Code</span>
                  </div>
                  <div className="mt-1.5 font-mono text-sm font-medium text-[#0f172a]">
                    {product.hsnCode || "—"}
                  </div>
                </div>

                <div className="rounded-[3px] border border-[#cbd5e1] bg-[#f4f5f7] p-4">
                  <div className="text-[10px] font-medium uppercase text-[#475569] flex items-center gap-1">
                    <Percent className="h-3 w-3" />
                    <span>Discountable or Not</span>
                  </div>
                  <div className="mt-1.5">
                    {product.discountable ? (
                      <span className="inline-flex items-center rounded bg-[#ddf7ec] text-[#0e6b4c] border border-[#99d8b5] px-2.5 py-0.5 text-[11px] font-medium">
                        Yes (Discountable)
                      </span>
                    ) : (
                      <span className="inline-flex items-center rounded bg-[#eef3f8] text-[#355170] border border-[#c4d4e4] px-2.5 py-0.5 text-[11px] font-medium">
                        No (Not Discountable)
                      </span>
                    )}
                  </div>
                </div>

                <div className="rounded-[3px] border border-[#cbd5e1] bg-[#f4f5f7] p-4">
                  <div className="text-[10px] font-medium uppercase text-[#475569] flex items-center gap-1">
                    <Calendar className="h-3 w-3" />
                    <span>Created At</span>
                  </div>
                  <div className="mt-1.5 font-mono text-[#334155]">
                    {formatDateTime(product.createdAt)}
                  </div>
                </div>

                <div className="rounded-[3px] border border-[#cbd5e1] bg-[#f4f5f7] p-4">
                  <div className="text-[10px] font-medium uppercase text-[#475569] flex items-center gap-1">
                    <Calendar className="h-3 w-3" />
                    <span>Last Updated</span>
                  </div>
                  <div className="mt-1.5 font-mono text-[#334155]">
                    {formatDateTime(product.updatedAt)}
                  </div>
                </div>
              </div>
            </div>

            {hasAdditionalFields && (
              <div className="rounded-[3px] border border-[#cbd5e1] bg-white shadow-xs overflow-hidden">
                <div className="border-b border-[#cbd5e1] bg-[#83c7ed] text-[#0f172a] px-5 py-3">
                  <h3 className="text-xs font-medium text-[#0f172a] uppercase tracking-wider">
                    Additional Product Data
                  </h3>
                </div>
                <div className="p-5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  {product.brandName && (
                    <div className="rounded border border-[#cbd5e1] bg-[#f4f5f7] p-3">
                      <div className="text-[10px] uppercase text-[#475569] font-medium">Brand</div>
                      <div className="mt-1 font-medium text-[#0f172a]">{product.brandName}</div>
                    </div>
                  )}
                  {product.barcode && (
                    <div className="rounded border border-[#cbd5e1] bg-[#f4f5f7] p-3">
                      <div className="text-[10px] uppercase text-[#475569] font-medium">Catalog Barcode</div>
                      <div className="mt-1 font-mono font-medium text-[#0f172a]">{product.barcode}</div>
                    </div>
                  )}
                  {product.status && (
                    <div className="rounded border border-[#cbd5e1] bg-[#f4f5f7] p-3">
                      <div className="text-[10px] uppercase text-[#475569] font-medium">Status</div>
                      <div className="mt-1 font-medium text-[#0f172a]">{product.status}</div>
                    </div>
                  )}
                  {product.salePrice !== undefined && (
                    <div className="rounded border border-[#99d8b5] bg-[#ddf7ec] p-3">
                      <div className="text-[10px] uppercase text-[#0e6b4c] font-medium">Sale Price</div>
                      <div className="mt-1 font-mono font-medium text-[#0e6b4c]">
                        ₹{Number(product.salePrice).toFixed(2)}
                      </div>
                    </div>
                  )}
                  {product.listPrice !== undefined && (
                    <div className="rounded border border-[#cbd5e1] bg-[#f4f5f7] p-3">
                      <div className="text-[10px] uppercase text-[#475569] font-medium">MRP / List Price</div>
                      <div className="mt-1 font-mono font-medium text-[#334155]">
                        ₹{Number(product.listPrice).toFixed(2)}
                      </div>
                    </div>
                  )}
                  {product.gstRate !== undefined && (
                    <div className="rounded border border-[#cbd5e1] bg-[#f4f5f7] p-3">
                      <div className="text-[10px] uppercase text-[#475569] font-medium">GST</div>
                      <div className="mt-1 font-mono text-[#334155]">
                        {product.gstRate}% {product.taxType || ""}
                      </div>
                    </div>
                  )}
                  {product.description && (
                    <div className="col-span-2 sm:col-span-4 rounded border border-[#cbd5e1] bg-[#f4f5f7] p-3">
                      <div className="text-[10px] uppercase text-[#475569] font-medium">Description</div>
                      <p className="mt-1 text-[#334155] leading-relaxed">{product.description}</p>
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
              <div className="rounded-[3px] border border-[#cbd5e1] bg-[#eef7fc] p-4 shadow-2xs">
                <div className="text-[10px] font-medium uppercase text-[#b85418]">
                  Linked Purchases
                </div>
                <div className="mt-1 text-lg font-medium font-mono text-[#0f172a]">
                  {purchases.length}
                </div>
              </div>
              <div className="rounded-[3px] border border-[#c7cbe8] bg-[#e6e8fa] p-4 shadow-2xs">
                <div className="text-[10px] font-medium uppercase text-[#312e81]">
                  Total Purchased Qty
                </div>
                <div className="mt-1 text-lg font-medium font-mono text-[#312e81]">
                  {purchases.reduce((sum, p) => sum + (p.stockCount || p.barcodes.length || 0), 0)} units
                </div>
              </div>
              <div className="rounded-[3px] border border-[#99d8b5] bg-[#ddf7ec] p-4 shadow-2xs flex items-center justify-between">
                <div>
                  <div className="text-[10px] font-medium uppercase text-[#0e6b4c]">
                    Available Stock (Barcodes)
                  </div>
                  <div className="mt-1 text-lg font-medium font-mono text-[#0e6b4c]">
                    {stockCountFromBarcodes} units
                  </div>
                </div>
                <Link
                  href="/purchases"
                  className="rounded-[3px] border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-3 py-1.5 text-xs font-medium text-white"
                >
                  + Add Purchase
                </Link>
              </div>
            </div>

            {purchases.length === 0 ? (
              <div className="rounded-[3px] border border-[#cbd5e1] bg-white p-12 text-center shadow-xs">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-[3px] bg-[#eef7fc] text-[#b85418] border border-[#cbd5e1] mb-3">
                  <ShoppingBag className="h-5 w-5" />
                </div>
                <h3 className="text-sm font-medium text-[#0f172a]">No Purchases Yet</h3>
                <p className="text-xs text-[#4c6988] mt-1">
                  Purchases linked to this product will appear here automatically.
                </p>
              </div>
            ) : (
              <div className="rounded-[3px] border border-[#cbd5e1] bg-white shadow-xs overflow-hidden">
                {/* Mobile Card-Based Purchase History */}
                <div className="md:hidden p-3 space-y-3 bg-[#f3f5f8]">
                  {purchases.map((pur) => {
                    const isExpanded = expandedPurchaseId === pur.id;
                    const attrs = [pur.size, pur.color, pur.design].filter(Boolean).join(" · ");
                    return (
                      <div
                        key={pur.id}
                        className="rounded-[3px] border border-[#cbd5e1] bg-white p-3.5 shadow-2xs space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-mono font-medium text-xs text-[#0e6b4c]">
                                #{pur.purchaseNo}
                              </span>
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[9px] font-medium ${
                                  pur.hasVariant
                                    ? "bg-[#eef7fc] border-[#cbd5e1] text-[#b85418]"
                                    : "bg-[#eef3f8] border-[#c4d4e4] text-[#355170]"
                                }`}
                              >
                                {pur.hasVariant ? "VARIANT" : "NOT VARIANT"}
                              </span>
                              {pur.hasVariant && pur.shortcode && (
                                <span className="rounded border border-[#99d8b5] bg-[#ddf7ec] px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-[#0e6b4c]">
                                  {pur.shortcode}
                                </span>
                              )}
                            </div>
                            <div className="text-[10.5px] font-mono text-[#5d7999] mt-0.5">
                              {formatDateTime(pur.createdAt)}
                            </div>
                          </div>
                          <span className="rounded bg-[#ddf7ec] border border-[#99d8b5] px-2 py-0.5 font-mono text-xs font-medium text-[#0e6b4c]">
                            {pur.stockCount} pcs
                          </span>
                        </div>

                        {(pur.brand || attrs) && (
                          <div className="text-xs text-[#334155]">
                            <span className="font-medium">{pur.brand || "—"}</span>
                            {attrs && <span className="text-[#5d7999]"> · {attrs}</span>}
                          </div>
                        )}

                        <div className="grid grid-cols-3 gap-2 rounded bg-[#f4f5f7] border border-[#cbd5e1] p-2 text-center font-mono text-xs">
                          <div>
                            <div className="text-[9px] text-[#5d7999] uppercase">List</div>
                            <div className="text-[#355170]">₹{pur.listPrice.toFixed(0)}</div>
                          </div>
                          <div>
                            <div className="text-[9px] text-[#5d7999] uppercase">Disc</div>
                            <div className="text-[#78350f]">-₹{pur.discountRupees.toFixed(0)}</div>
                          </div>
                          <div>
                            <div className="text-[9px] text-[#5d7999] uppercase">Sale</div>
                            <div className="font-medium text-[#0e6b4c]">
                              ₹{pur.salePrice.toFixed(2)}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#dbe6f0]">
                          <span className="text-[11px] text-[#5d7999] truncate">
                            {pur.layoutName}
                          </span>
                          <button
                            type="button"
                            onClick={() => setExpandedPurchaseId(isExpanded ? null : pur.id)}
                            className="inline-flex items-center gap-1 rounded border border-[#cbd5e1] bg-[#f4f5f7] px-2.5 py-1 text-[10.5px] font-medium text-[#334155] hover:bg-[#eef7fc] cursor-pointer shrink-0"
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
                          <div className="rounded bg-[#f4f5f7] border border-[#cbd5e1] p-2.5">
                            <div className="text-[10px] font-medium uppercase text-[#475569] mb-1.5">
                              Barcodes ({pur.barcodes.length})
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {pur.barcodes.map((bc) => {
                                const isUsedBc = Boolean(usedBarcodesMap[bc]);
                                return (
                                  <span
                                    key={bc}
                                    className={`rounded border px-2 py-0.5 font-mono text-[10px] font-medium ${
                                      isUsedBc
                                        ? "border-[#e7ce7e] bg-[#fcf3cf] text-[#78350f]"
                                        : "border-[#99d8b5] bg-[#ddf7ec] text-[#0e6b4c]"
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
                    <thead className="bg-[#83c7ed] text-[#0f172a] border-b border-[#60acd6] text-[#113147] font-mono text-[11px] uppercase">
                      <tr>
                        <th className="px-3.5 py-2.5 border-r border-[#6eb8e1]">Date</th>
                        <th className="px-3.5 py-2.5 border-r border-[#6eb8e1]">Purchase ID</th>
                        <th className="px-3.5 py-2.5 border-r border-[#6eb8e1]">Type / Variant</th>
                        <th className="px-3.5 py-2.5 border-r border-[#6eb8e1] text-right">List</th>
                        <th className="px-3.5 py-2.5 border-r border-[#6eb8e1] text-right">Disc</th>
                        <th className="px-3.5 py-2.5 border-r border-[#6eb8e1] text-right">Sale</th>
                        <th className="px-3.5 py-2.5 border-r border-[#6eb8e1] text-center">Qty</th>
                        <th className="px-3.5 py-2.5 border-r border-[#6eb8e1]">Sticker Layout</th>
                        <th className="px-3.5 py-2.5 text-right">Barcodes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#dbe6f0] text-[11px]">
                      {purchases.map((pur, idx) => {
                        const isExpanded = expandedPurchaseId === pur.id;
                        const attrs = [pur.size, pur.color, pur.design].filter(Boolean).join(" · ");
                        return (
                          <Fragment key={pur.id}>
                            <tr className={`${idx % 2 === 0 ? "bg-white" : "bg-[#f7fbfe]"} hover:bg-[#eef7fc]`}>
                              <td className="px-3.5 py-2.5 border-r border-[#dbe6f0] font-mono text-[#475569] whitespace-nowrap">
                                {formatDateTime(pur.createdAt)}
                              </td>
                              <td className="px-3.5 py-2.5 border-r border-[#dbe6f0] font-mono">
                                <span className="font-medium text-[#0e6b4c]">#{pur.purchaseNo}</span>
                              </td>
                              <td className="px-3.5 py-2.5 border-r border-[#dbe6f0]">
                                {pur.hasVariant ? (
                                  <>
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="rounded bg-[#eef7fc] border border-[#cbd5e1] px-1 py-0.2 text-[9px] font-medium text-[#b85418]">
                                        VARIANT
                                      </span>
                                      {pur.shortcode && (
                                        <span className="rounded bg-[#ddf7ec] border border-[#99d8b5] px-1.5 py-0.2 font-mono text-[9.5px] font-medium text-[#0e6b4c]">
                                          {pur.shortcode}
                                        </span>
                                      )}
                                      <span className="font-medium text-[#0f172a]">{pur.brand || "—"}</span>
                                    </div>
                                    {attrs && <div className="text-[10px] text-[#5d7999] mt-0.5">{attrs}</div>}
                                  </>
                                ) : (
                                  <span className="rounded bg-[#eef3f8] border border-[#c4d4e4] px-1.5 py-0.5 text-[9.5px] font-medium text-[#355170]">
                                    Not Variant
                                  </span>
                                )}
                              </td>
                              <td className="px-3.5 py-2.5 border-r border-[#dbe6f0] text-right font-mono text-[#475569]">
                                ₹{pur.listPrice.toFixed(0)}
                              </td>
                              <td className="px-3.5 py-2.5 border-r border-[#dbe6f0] text-right font-mono text-[#78350f]">
                                -₹{pur.discountRupees.toFixed(0)}
                              </td>
                              <td className="px-3.5 py-2.5 border-r border-[#dbe6f0] text-right font-mono font-medium text-[#0e6b4c]">
                                ₹{pur.salePrice.toFixed(2)}
                              </td>
                              <td className="px-3.5 py-2.5 border-r border-[#dbe6f0] text-center font-mono font-medium text-[#0f172a]">
                                {pur.stockCount}
                              </td>
                              <td className="px-3.5 py-2.5 border-r border-[#dbe6f0] text-[#355170]">
                                {pur.layoutName}
                              </td>
                              <td className="px-3.5 py-2.5 text-right">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedPurchaseId(isExpanded ? null : pur.id)
                                  }
                                  className="inline-flex items-center gap-1 rounded border border-[#cbd5e1] bg-[#f4f5f7] px-2 py-1 text-[10px] font-medium text-[#334155] hover:bg-[#eef7fc] cursor-pointer"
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
                              <tr key={`${pur.id}_barcodes`} className="bg-[#f4f5f7]">
                                <td colSpan={9} className="px-4 py-3">
                                  <div className="text-[10px] font-medium uppercase text-[#475569] mb-1.5">
                                    Generated Unique Barcodes ({pur.barcodes.length})
                                  </div>
                                  <div className="flex flex-wrap gap-1.5">
                                    {pur.barcodes.map((bc) => {
                                      const isUsedBc = Boolean(usedBarcodesMap[bc]);
                                      return (
                                        <span
                                          key={bc}
                                          className={`rounded border px-2 py-0.5 font-mono text-[10px] font-medium ${
                                            isUsedBc
                                              ? "border-[#e7ce7e] bg-[#fcf3cf] text-[#78350f]"
                                              : "border-[#99d8b5] bg-[#ddf7ec] text-[#0e6b4c]"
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
            <div className="rounded-[3px] border border-[#cbd5e1] bg-white p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-medium text-[#0f172a]">
                  Variant Short Codes ({shortCodeSummaries.length})
                </h2>
                <p className="text-xs text-[#4c6988]">
                  Short codes created on Variant purchases for this product, with live barcode stock.
                </p>
              </div>
              <Link
                href="/purchases"
                className="rounded-[3px] border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-3 py-1.5 text-xs font-medium text-white"
              >
                + Add Variant Purchase
              </Link>
            </div>

            {shortCodeSummaries.length === 0 ? (
              <div className="rounded-[3px] border border-[#cbd5e1] bg-white p-12 text-center shadow-xs">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-[3px] bg-[#e6e8fa] text-[#312e81] border border-[#c7cbe8] mb-3">
                  <Hash className="h-5 w-5" />
                </div>
                <h3 className="text-sm font-medium text-[#0f172a]">No Short Codes Yet</h3>
                <p className="text-xs text-[#4c6988] mt-1">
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
                      className="rounded-[3px] border border-[#cbd5e1] bg-white p-4 shadow-xs space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="rounded border border-[#99d8b5] bg-[#ddf7ec] px-2.5 py-0.5 font-mono text-sm font-medium text-[#0e6b4c]">
                              {sc.shortcode}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleCopyBarcode(sc.shortcode)}
                              className="rounded p-1 text-[#456891] hover:text-[#0e6b4c] hover:bg-[#ddf7ec] cursor-pointer"
                              title="Copy short code"
                            >
                              {copiedBarcode === sc.shortcode ? (
                                <Check className="h-3.5 w-3.5 text-[#0e6b4c]" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                          <div className="mt-1.5 text-xs font-medium text-[#334155]">
                            {spec || "Variant item"}
                          </div>
                        </div>
                        <span className="rounded border border-[#99d8b5] bg-[#ddf7ec] px-2.5 py-0.5 font-mono text-[11px] font-medium text-[#0e6b4c]">
                          Stock: {sc.availableBarcodes}
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-2 rounded bg-[#f4f5f7] border border-[#cbd5e1] p-2 text-center font-mono text-xs">
                        <div>
                          <div className="text-[9px] text-[#5d7999] uppercase">List</div>
                          <div className="text-[#355170]">₹{sc.listPrice.toFixed(0)}</div>
                        </div>
                        <div>
                          <div className="text-[9px] text-[#5d7999] uppercase">Disc</div>
                          <div className="text-[#78350f]">-₹{sc.discountRupees.toFixed(0)}</div>
                        </div>
                        <div>
                          <div className="text-[9px] text-[#5d7999] uppercase">Sale</div>
                          <div className="font-medium text-[#0e6b4c]">
                            ₹{sc.salePrice.toFixed(2)}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-[#475569] pt-1 border-t border-[#dbe6f0]">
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
            <div className="rounded-[3px] border border-[#cbd5e1] bg-white p-4 shadow-xs">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded border border-[#cbd5e1] bg-[#eef7fc] px-2.5 py-1 text-xs font-medium text-[#b85418]">
                    <Barcode className="h-3.5 w-3.5 text-[#b85418]" />
                    Showing {displayedBarcodes.length} of {filteredBarcodes.length}
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded border border-[#99d8b5] bg-[#ddf7ec] px-2.5 py-1 text-xs font-medium text-[#0e6b4c]">
                    <span className="h-2 w-2 rounded-full bg-[#15803d]" />
                    Available (Stock): {availableBarcodesCount}
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded border border-[#e7ce7e] bg-[#fcf3cf] px-2.5 py-1 text-xs font-medium text-[#78350f]">
                    <span className="h-2 w-2 rounded-full bg-[#b4832c]" />
                    Reserved in POS: {reservedBarcodesCount}
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded border border-[#e2b4b4] bg-[#f6dfe1] px-2.5 py-1 text-xs font-medium text-[#8b1e2b]">
                    <span className="h-2 w-2 rounded-full bg-[#a64449]" />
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
                        className={`rounded-[3px] px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? f.id === "available"
                              ? "border border-[#14532d] bg-[#15803d] text-white"
                              : f.id === "reserved"
                              ? "border border-[#a87e28] bg-[#b4832c] text-white"
                              : f.id === "used"
                              ? "border border-[#8c3439] bg-[#a64449] text-white"
                              : "border border-[#14532d] bg-[#15803d] text-white"
                            : "border border-[#cbd5e1] bg-[#f4f5f7] text-[#334155] hover:bg-[#eef7fc]"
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
              <div className="rounded-[3px] border border-[#cbd5e1] bg-white px-5 py-12 text-center shadow-xs">
                <Barcode className="mx-auto h-10 w-10 text-[#9cb4d0]" />
                <p className="mt-3 text-sm font-medium text-[#0f172a]">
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
                        className={`rounded-[3px] border p-4 shadow-2xs transition-all ${
                          isSold
                            ? "border-[#e2b4b4] bg-[#f6dfe1] hover:border-[#d39c9c]"
                            : isReserved
                            ? "border-[#e7ce7e] bg-[#fcf3cf] hover:border-[#d6ba78]"
                            : "border-[#99d8b5] bg-[#ddf7ec] hover:border-[#8fc7a2]"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`font-mono text-sm font-medium tracking-tight ${
                                  isSold
                                    ? "text-[#8b1e2b]"
                                    : isReserved
                                    ? "text-[#78350f]"
                                    : "text-[#0e6b4c]"
                                }`}
                              >
                                {item.barcode}
                              </span>
                              <button
                                type="button"
                                onClick={() => void handleCopyBarcode(item.barcode)}
                                className={`rounded p-1 transition-colors cursor-pointer ${
                                  isSold
                                    ? "text-[#8b1e2b] hover:bg-white/15"
                                    : isReserved
                                    ? "text-[#78350f] hover:bg-white/15"
                                    : "text-[#0e6b4c] hover:bg-white/15"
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
                            <div className="mt-1 flex items-center gap-1.5 flex-wrap text-[11px] font-medium text-[#355170]">
                              <ShoppingBag className="h-3 w-3 shrink-0 text-[#5d7999]" />
                              <span className="font-mono font-medium text-[#0f172a]">
                                Purchase #{item.purchaseNo}
                              </span>
                              {item.shortcode && (
                                <span className="rounded border border-[#99d8b5] bg-white/85 px-1.5 py-0.2 font-mono text-[10px] font-medium text-[#0e6b4c]">
                                  {item.shortcode}
                                </span>
                              )}
                            </div>
                          </div>

                          <span
                            className={`inline-flex shrink-0 items-center gap-1.5 rounded border px-2.5 py-0.5 text-[11px] font-medium ${
                              isSold
                                ? "border-[#e2b4b4] bg-white/85 text-[#8b1e2b]"
                                : isReserved
                                ? "border-[#e7ce7e] bg-white/85 text-[#78350f]"
                                : "border-[#99d8b5] bg-white/85 text-[#0e6b4c]"
                            }`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                isSold
                                  ? "bg-[#a64449]"
                                  : isReserved
                                  ? "bg-[#b4832c]"
                                  : "bg-[#15803d]"
                              }`}
                            />
                            {isSold ? "Sold" : isReserved ? "Reserved in POS" : "Available"}
                          </span>
                        </div>

                        <p className="mt-2.5 truncate text-xs font-medium text-[#334155]">
                          {spec || (item.hasVariant ? "Variant" : "Not Variant")}
                        </p>

                        <div
                          className={`mt-3 flex items-center justify-between border-t pt-2.5 text-[11px] ${
                            isSold
                              ? "border-[#e2b4b4]"
                              : isReserved
                              ? "border-[#e7ce7e]"
                              : "border-[#99d8b5]"
                          }`}
                        >
                          <div>
                            <span className="text-[#475569]">Sale: </span>
                            <span className="font-medium text-[#0f172a]">
                              ₹{item.salePrice.toLocaleString("en-IN")}
                            </span>
                          </div>
                          {isSold ? (
                            <div className="text-right text-[#8b1e2b] font-medium">
                              {item.usedMeta?.billNo ? `Bill ${item.usedMeta.billNo}` : "Sold in POS"}
                              {item.usedMeta?.usedAt ? ` • ${formatDateTime(item.usedMeta.usedAt)}` : ""}
                            </div>
                          ) : isReserved ? (
                            <div className="flex items-center gap-2 text-right text-[#78350f] font-medium">
                              <span>In active POS bill</span>
                              {isEditable && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    void releaseReservedBarcodes(db, [item.barcode]).then(() =>
                                      void loadProduct()
                                    );
                                  }}
                                  className="rounded border border-[#e7ce7e] bg-white px-1.5 py-0.5 text-[10px] font-medium text-[#78350f] hover:bg-[#fcf3cf] cursor-pointer"
                                  title="Release POS reservation"
                                >
                                  Release
                                </button>
                              )}
                            </div>
                          ) : (
                            <div className="text-right text-[#0e6b4c] font-medium">
                              {formatDateTime(item.createdAt)}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {totalBarcodePages > 1 && (
                  <div className="flex items-center justify-between rounded-[3px] border border-[#cbd5e1] bg-[#f4f5f7] px-4 py-2.5 text-xs shadow-2xs">
                    <span className="font-medium text-[#475569]">
                      Page {safeBarcodePage} of {totalBarcodePages} ({BARCODES_PER_PAGE} per page)
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={safeBarcodePage <= 1}
                        onClick={() => setBarcodePage((p) => Math.max(1, p - 1))}
                        className="rounded border border-[#cbd5e1] bg-white px-3 py-1 font-medium text-[#334155] hover:bg-[#eef7fc] disabled:opacity-40 cursor-pointer"
                      >
                        Prev {BARCODES_PER_PAGE}
                      </button>
                      <button
                        type="button"
                        disabled={safeBarcodePage >= totalBarcodePages}
                        onClick={() => setBarcodePage((p) => Math.min(totalBarcodePages, p + 1))}
                        className="rounded border border-[#cbd5e1] bg-white px-3 py-1 font-medium text-[#334155] hover:bg-[#eef7fc] disabled:opacity-40 cursor-pointer"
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
