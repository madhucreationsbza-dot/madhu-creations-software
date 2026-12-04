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
import {
  ArrowLeft,
  Barcode,
  Boxes,
  Calendar,
  ChevronDown,
  ChevronUp,
  Edit3,
  Hash,
  Info,
  Package,
  Percent,
  QrCode,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  Tag,
} from "lucide-react";

type ProductDetailTab = "info" | "purchases" | "shortcodes";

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
    categoryName: typeof data.categoryName === "string" && data.categoryName ? data.categoryName : "General",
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

interface ShortcodeEntryRecord {
  id: string;
  shortcode: string;
  productId: string;
  productSku: string;
  productName: string;
  brand: string;
  size: string;
  color: string;
  design: string;
  listPrice: number;
  discountRupees: number;
  salePrice: number;
  layoutName: string;
  totalStock: number;
  purchaseCount: number;
  isNew: boolean;
  createdAt: string;
  updatedAt: string;
}

function mapPurchaseSnapshot(id: string, d: Record<string, unknown>): PurchaseEntryRecord {
  return {
    id,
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
    isNewShortcode: Boolean(d.isNewShortcode),
    createdAt: String(d.createdAt || ""),
    updatedAt: String(d.updatedAt || ""),
  };
}

function mapShortcodeSnapshot(id: string, d: Record<string, unknown>): ShortcodeEntryRecord {
  const purchaseCount = Number(d.purchaseCount) || 1;
  return {
    id,
    shortcode: String(d.shortcode || id),
    productId: String(d.productId || ""),
    productSku: String(d.productSku || ""),
    productName: String(d.productName || ""),
    brand: String(d.brand || ""),
    size: String(d.size || ""),
    color: String(d.color || ""),
    design: String(d.design || ""),
    listPrice: Number(d.listPrice) || 0,
    discountRupees: Number(d.discountRupees) || 0,
    salePrice: Number(d.salePrice) || 0,
    layoutName: String(d.layoutName || "Standard"),
    totalStock: Number(d.totalStock) || 0,
    purchaseCount,
    isNew: d.isNew !== undefined ? Boolean(d.isNew) : purchaseCount <= 1,
    createdAt: String(d.createdAt || ""),
    updatedAt: String(d.updatedAt || ""),
  };
}

export default function ProductDetailView({ productDocId }: ProductDetailViewProps) {
  const { canEdit } = useAuth();
  const isEditable = canEdit("/products");

  const [product, setProduct] = useState<ProductItem | null>(null);
  const [purchases, setPurchases] = useState<PurchaseEntryRecord[]>([]);
  const [shortcodes, setShortcodes] = useState<ShortcodeEntryRecord[]>([]);
  const [expandedPurchaseId, setExpandedPurchaseId] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [notFound, setNotFound] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<ProductDetailTab>("info");
  const [editing, setEditing] = useState<boolean>(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const loadProduct = useCallback(async () => {
    setLoading(true);
    setNotFound(false);
    try {
      const [snap, purSnap, scSnap] = await Promise.all([
        getDoc(doc(db, "products", productDocId)),
        getDocs(query(collection(db, "purchases"), where("productId", "==", productDocId))),
        getDocs(query(collection(db, "shortcodes"), where("productId", "==", productDocId))),
      ]);
      if (!snap.exists()) {
        setProduct(null);
        setNotFound(true);
        return;
      }
      setProduct(mapProductSnapshot(snap.id, snap.data()));
      const purList = purSnap.docs
        .map((d) => mapPurchaseSnapshot(d.id, d.data()))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const scList = scSnap.docs
        .map((d) => mapShortcodeSnapshot(d.id, d.data()))
        .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));
      setPurchases(purList);
      setShortcodes(scList);
    } catch (err) {
      console.error("Failed to load product details:", err);
      setToast({
        type: "error",
        message: err instanceof Error ? err.message : "Failed to load product details",
      });
    } finally {
      setLoading(false);
    }
  }, [productDocId]);

  useEffect(() => {
    let cancelled = false;

    async function initProduct() {
      try {
        const [snap, purSnap, scSnap] = await Promise.all([
          getDoc(doc(db, "products", productDocId)),
          getDocs(query(collection(db, "purchases"), where("productId", "==", productDocId))),
          getDocs(query(collection(db, "shortcodes"), where("productId", "==", productDocId))),
        ]);
        if (cancelled) return;
        if (!snap.exists()) {
          setProduct(null);
          setNotFound(true);
          return;
        }
        setNotFound(false);
        setProduct(mapProductSnapshot(snap.id, snap.data()));
        const purList = purSnap.docs
          .map((d) => mapPurchaseSnapshot(d.id, d.data()))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        const scList = scSnap.docs
          .map((d) => mapShortcodeSnapshot(d.id, d.data()))
          .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));
        setPurchases(purList);
        setShortcodes(scList);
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
  }, [productDocId]);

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
  const hasLegacyDetails = Boolean(
    product.description ||
      product.brandName ||
      product.barcode ||
      product.shortcode ||
      product.salePrice !== undefined ||
      product.listPrice !== undefined ||
      product.gstRate !== undefined ||
      product.totalStock !== undefined ||
      product.status
  );

  const tabs: Array<{ id: ProductDetailTab; label: string; count?: number; icon: typeof Info }> = [
    { id: "info", label: "Info", icon: Info },
    { id: "purchases", label: "Purchases", count: purchases.length, icon: ShoppingBag },
    { id: "shortcodes", label: "Short Codes", count: shortcodes.length, icon: QrCode },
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
      <div className="border-b border-zinc-200 bg-white px-6">
        <div className="flex items-center gap-1">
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
      <div className="flex-1 p-6 max-w-5xl w-full mx-auto space-y-5">
        {activeTab === "info" && (
          <div className="space-y-5">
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

            {/* Additional / Legacy Details (shown only if present on older Firestore docs) */}
            {hasLegacyDetails && (
              <div className="rounded-xl border border-zinc-200 bg-white shadow-2xs overflow-hidden">
                <div className="border-b border-zinc-100 bg-zinc-50/70 px-5 py-3">
                  <h3 className="text-xs font-bold text-zinc-800 uppercase tracking-wider">
                    Additional Stored Fields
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
                      <div className="text-[10px] uppercase text-zinc-400 font-semibold">Barcode</div>
                      <div className="mt-1 font-mono font-semibold text-zinc-900">{product.barcode}</div>
                    </div>
                  )}
                  {product.shortcode && (
                    <div className="rounded-lg border border-zinc-200 p-3">
                      <div className="text-[10px] uppercase text-zinc-400 font-semibold">Shortcode</div>
                      <div className="mt-1 font-mono font-semibold text-zinc-900">{product.shortcode}</div>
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
                  {product.totalStock !== undefined && (
                    <div className="rounded-lg border border-zinc-200 p-3">
                      <div className="text-[10px] uppercase text-zinc-400 font-semibold">Total Stock</div>
                      <div className="mt-1 font-mono font-semibold text-zinc-900">
                        {product.totalStock} units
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
                  Total Purchase Entries
                </div>
                <div className="mt-1 text-lg font-bold font-mono text-zinc-900">
                  {purchases.length}
                </div>
              </div>
              <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-2xs">
                <div className="text-[10px] font-semibold uppercase text-zinc-400">
                  Total Purchased Stock
                </div>
                <div className="mt-1 text-lg font-bold font-mono text-emerald-700">
                  {purchases.reduce((sum, p) => sum + (p.stockCount || 0), 0)} units
                </div>
              </div>
              <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-2xs flex items-center justify-between">
                <div>
                  <div className="text-[10px] font-semibold uppercase text-zinc-400">
                    Unique Shortcodes
                  </div>
                  <div className="mt-1 text-lg font-bold font-mono text-zinc-900">
                    {shortcodes.length}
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
                  Purchases added for this product will appear here automatically.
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
                                {pur.shortcode}
                              </span>
                              {pur.isNewShortcode && (
                                <span className="rounded bg-blue-50 border border-blue-200 px-1.5 py-0.5 text-[9px] font-semibold text-blue-700">
                                  NEW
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
                              Unique 8-Digit Barcodes ({pur.barcodes.length})
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {pur.barcodes.map((bc) => (
                                <span
                                  key={bc}
                                  className="rounded border border-emerald-200 bg-white px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-800"
                                >
                                  {bc}
                                </span>
                              ))}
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
                        <th className="px-3.5 py-2.5 border-r border-zinc-200/60">Shortcode</th>
                        <th className="px-3.5 py-2.5 border-r border-zinc-200/60">Brand / Variant</th>
                        <th className="px-3.5 py-2.5 border-r border-zinc-200/60 text-right">List</th>
                        <th className="px-3.5 py-2.5 border-r border-zinc-200/60 text-right">Disc</th>
                        <th className="px-3.5 py-2.5 border-r border-zinc-200/60 text-right">Sale</th>
                        <th className="px-3.5 py-2.5 border-r border-zinc-200/60 text-center">Stock</th>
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
                                <div className="flex items-center gap-1.5">
                                  <span className="font-bold text-emerald-700">{pur.shortcode}</span>
                                  {pur.isNewShortcode && (
                                    <span className="rounded bg-blue-50 border border-blue-200 px-1 py-0.2 text-[9px] font-semibold text-blue-700">
                                      NEW
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="px-3.5 py-2.5 border-r border-zinc-200/60">
                                <div className="font-semibold text-zinc-800">{pur.brand || "—"}</div>
                                {attrs && <div className="text-[10px] text-zinc-500">{attrs}</div>}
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
                                    Generated Unique 8-Digit Barcodes ({pur.barcodes.length})
                                  </div>
                                  <div className="flex flex-wrap gap-1.5">
                                    {pur.barcodes.map((bc) => (
                                      <span
                                        key={bc}
                                        className="rounded border border-emerald-200 bg-white px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-800"
                                      >
                                        {bc}
                                      </span>
                                    ))}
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

        {activeTab === "shortcodes" && (
          <div className="space-y-4">
            {shortcodes.length === 0 ? (
              <div className="rounded-xl border border-zinc-200 bg-white p-12 text-center shadow-2xs">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-zinc-100 text-zinc-400 border border-zinc-200 mb-3">
                  <QrCode className="h-5 w-5" />
                </div>
                <h3 className="text-sm font-semibold text-zinc-800">No Short Codes Yet</h3>
                <p className="text-xs text-zinc-500 mt-1">
                  Short codes created or used during Purchases for this product will appear here.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {shortcodes.map((sc) => (
                  <div
                    key={sc.id}
                    className="rounded-xl border border-zinc-200 bg-white p-5 shadow-2xs space-y-3"
                  >
                    <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
                      <div className="flex items-center gap-2">
                        <span className="rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 font-mono text-sm font-bold text-[#107548]">
                          {sc.shortcode}
                        </span>
                        {sc.isNew ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 border border-blue-200 px-2.5 py-0.5 text-[10px] font-bold text-blue-700">
                            <Sparkles className="h-2.5 w-2.5" />
                            <span>NEW</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-full bg-zinc-100 border border-zinc-200 px-2.5 py-0.5 text-[10px] font-semibold text-zinc-600">
                            EXISTING ({sc.purchaseCount} purchases)
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-xs font-bold text-zinc-800">
                        {sc.totalStock} units
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                      <div className="rounded-lg bg-zinc-50 border border-zinc-200/70 p-2.5">
                        <div className="text-[10px] uppercase text-zinc-400 font-semibold">Brand</div>
                        <div className="mt-0.5 font-semibold text-zinc-900">{sc.brand || "—"}</div>
                      </div>
                      <div className="rounded-lg bg-zinc-50 border border-zinc-200/70 p-2.5">
                        <div className="text-[10px] uppercase text-zinc-400 font-semibold">Size / Color</div>
                        <div className="mt-0.5 font-semibold text-zinc-900">
                          {[sc.size, sc.color].filter(Boolean).join(" / ") || "—"}
                        </div>
                      </div>
                      <div className="rounded-lg bg-zinc-50 border border-zinc-200/70 p-2.5">
                        <div className="text-[10px] uppercase text-zinc-400 font-semibold">Design</div>
                        <div className="mt-0.5 font-semibold text-zinc-900">{sc.design || "—"}</div>
                      </div>
                      <div className="rounded-lg bg-zinc-50 border border-zinc-200/70 p-2.5">
                        <div className="text-[10px] uppercase text-zinc-400 font-semibold">List Price</div>
                        <div className="mt-0.5 font-mono text-zinc-700">₹{sc.listPrice.toFixed(0)}</div>
                      </div>
                      <div className="rounded-lg bg-zinc-50 border border-zinc-200/70 p-2.5">
                        <div className="text-[10px] uppercase text-zinc-400 font-semibold">Discount</div>
                        <div className="mt-0.5 font-mono text-amber-700">
                          ₹{sc.discountRupees.toFixed(0)}
                        </div>
                      </div>
                      <div className="rounded-lg bg-zinc-50 border border-zinc-200/70 p-2.5">
                        <div className="text-[10px] uppercase text-zinc-400 font-semibold">Sale Price</div>
                        <div className="mt-0.5 font-mono font-bold text-emerald-700">
                          ₹{sc.salePrice.toFixed(2)}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-zinc-500">
                      <span>
                        Sticker Layout: <strong className="text-zinc-700">{sc.layoutName}</strong>
                      </span>
                      <span className="font-mono">Updated: {formatDateTime(sc.updatedAt || sc.createdAt)}</span>
                    </div>
                  </div>
                ))}
              </div>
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
