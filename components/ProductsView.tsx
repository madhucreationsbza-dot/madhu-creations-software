"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  collection,
  getDocs,
  deleteDoc,
  doc,
  query,
  orderBy,
  limit,
  startAfter,
  getCountFromServer,
  type DocumentSnapshot,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import Toast, { type ToastMessage } from "@/components/Toast";
import {
  Boxes,
  Plus,
  Search,
  Trash2,
  Edit3,
  Eye,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  Tag,
  FileSpreadsheet,
} from "lucide-react";
import BulkUploadModal from "@/components/BulkUploadModal";
import { EditProductModal } from "@/components/ProductModals";
import { useAuth } from "@/components/AuthContext";

export interface ProductItem {
  id: string;
  sku?: string;
  name?: string;
  title: string;
  categoryId?: string;
  categoryName?: string;
  hsnCode?: string;
  discountable?: boolean;
  createdAt?: string;
  updatedAt?: string;
  // Optional legacy fields retained for compatibility with other modules (POS, Barcode Generator)
  description?: string;
  brandId?: string;
  brandName?: string;
  shortcode?: string;
  barcode?: string;
  media?: Array<{ url: string; sizeKB?: number }>;
  hasVariants?: boolean;
  listPrice?: number;
  salePrice?: number;
  gstRate?: number;
  taxType?: string;
  totalStock?: number;
  inventory?: Array<{
    locationId: string;
    locationName: string;
    type: "store" | "warehouse";
    quantity: number;
  }>;
  variants?: Array<{
    id: string;
    name: string;
    color?: string;
    size?: string;
    barcode?: string;
    shortcode?: string;
    salePrice: number;
    listPrice: number;
    gstRate?: number;
    taxType?: string;
    totalStock: number;
  }>;
  status?: string;
}

const PAGE_SIZE = 24;

function mapProductDoc(docSnap: DocumentSnapshot): ProductItem {
  const data = docSnap.data() || {};
  const productName = data.name || data.title || "Untitled Product";
  return {
    id: docSnap.id,
    sku: data.sku || "",
    name: productName,
    title: productName,
    categoryId: data.categoryId || "",
    categoryName: data.categoryName || "General",
    hsnCode: data.hsnCode || "",
    discountable: Boolean(data.discountable),
    createdAt: data.createdAt || "",
    updatedAt: data.updatedAt || "",
  };
}

async function queryProductCount(): Promise<number> {
  const coll = collection(db, "products");
  try {
    const snapshot = await getCountFromServer(coll);
    return snapshot.data().count;
  } catch (err) {
    console.warn("Server count fallback for products:", err);
    const snap = await getDocs(coll);
    return snap.size;
  }
}

async function queryProductsPage(prevCursor?: DocumentSnapshot) {
  const coll = collection(db, "products");
  const q = prevCursor
    ? query(coll, orderBy("createdAt", "desc"), startAfter(prevCursor), limit(PAGE_SIZE))
    : query(coll, orderBy("createdAt", "desc"), limit(PAGE_SIZE));

  let snap;
  try {
    snap = await getDocs(q);
  } catch (queryErr) {
    console.warn("Ordered query fallback for products:", queryErr);
    const fallbackQ = prevCursor
      ? query(coll, startAfter(prevCursor), limit(PAGE_SIZE))
      : query(coll, limit(PAGE_SIZE));
    snap = await getDocs(fallbackQ);
  }

  return {
    items: snap.docs.map(mapProductDoc),
    lastDoc: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : undefined,
    hasMore: snap.docs.length === PAGE_SIZE,
  };
}

export default function ProductsView() {
  const router = useRouter();
  const { canEdit } = useAuth();
  const isEditable = canEdit("/products");
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [hasNextPage, setHasNextPage] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>("");

  // Bulk Upload & Edit Modal State
  const [isBulkUploadOpen, setIsBulkUploadOpen] = useState<boolean>(false);
  const [editingProduct, setEditingProduct] = useState<ProductItem | null>(null);

  // Toast Notification State
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Pagination Cursors stored in ref to prevent re-render loops
  const pageSnapshotsRef = useRef<{ [page: number]: DocumentSnapshot }>({});

  // Fetch Total Count using getCountFromServer
  const fetchTotalCount = useCallback(async () => {
    try {
      const countVal = await queryProductCount();
      setTotalCount(countVal);
    } catch (err) {
      console.error("Failed to count products:", err);
    }
  }, []);

  // Fetch Page of Latest Products (Limit 24)
  const fetchPage = useCallback(async (pageToFetch: number) => {
    setLoading(true);
    try {
      const prevCursor = pageToFetch > 1 ? pageSnapshotsRef.current[pageToFetch - 1] : undefined;
      const { items, lastDoc, hasMore } = await queryProductsPage(prevCursor);

      setProducts(items);
      setHasNextPage(hasMore);

      if (lastDoc) {
        pageSnapshotsRef.current[pageToFetch] = lastDoc;
      }
    } catch (err: unknown) {
      console.error("Error loading products:", err);
      const msg = err instanceof Error ? err.message : "Failed to load products";
      setToast({ type: "error", message: msg });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function initProducts() {
      try {
        const [countVal, pageRes] = await Promise.all([
          queryProductCount(),
          queryProductsPage(),
        ]);

        if (!cancelled) {
          setTotalCount(countVal);
          setProducts(pageRes.items);
          setHasNextPage(pageRes.hasMore);
          if (pageRes.lastDoc) {
            pageSnapshotsRef.current[1] = pageRes.lastDoc;
          }
        }
      } catch (err: unknown) {
        if (!cancelled) {
          console.error("Error loading products:", err);
          const msg = err instanceof Error ? err.message : "Failed to load products";
          setToast({ type: "error", message: msg });
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    initProducts();
    return () => {
      cancelled = true;
    };
  }, []);

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  const handlePageChange = (newPage: number) => {
    if (newPage < 1 || newPage > totalPages || newPage === currentPage || loading) return;
    if (newPage > 1 && !pageSnapshotsRef.current[newPage - 1]) return;
    setCurrentPage(newPage);
    fetchPage(newPage);
  };

  const handleRefresh = () => {
    pageSnapshotsRef.current = {};
    setCurrentPage(1);
    fetchTotalCount();
    fetchPage(1);
    setToast({ type: "info", message: "Refreshed latest products from server" });
  };

  const handleDeleteProduct = async (id: string, displayName: string) => {
    if (!confirm(`Are you sure you want to delete product "${displayName}"?`)) return;
    try {
      await deleteDoc(doc(db, "products", id));
      const remainingOnPage = products.filter((p) => p.id !== id);
      const nextCount = Math.max(0, totalCount - 1);
      setTotalCount(nextCount);

      if (remainingOnPage.length === 0 && currentPage > 1) {
        const prevPage = currentPage - 1;
        setCurrentPage(prevPage);
        fetchPage(prevPage);
      } else {
        setProducts(remainingOnPage);
      }

      setToast({ type: "success", message: `Product "${displayName}" deleted successfully!` });
    } catch (err: unknown) {
      console.error("Error deleting product:", err);
      const msg = err instanceof Error ? err.message : "Failed to delete product";
      setToast({ type: "error", message: msg });
    }
  };

  const qLower = searchQuery.trim().toLowerCase();
  const displayedProducts = products.filter((p) => {
    if (!qLower) return true;
    const displayName = (p.name || p.title || "").toLowerCase();
    const discountLabel = p.discountable ? "yes discountable" : "no non-discountable";
    return (
      displayName.includes(qLower) ||
      (p.sku || "").toLowerCase().includes(qLower) ||
      (p.categoryName || "").toLowerCase().includes(qLower) ||
      (p.hsnCode || "").toLowerCase().includes(qLower) ||
      discountLabel.includes(qLower)
    );
  });

  const startItem = totalCount === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1;
  const endItem = totalCount === 0 ? 0 : Math.min((currentPage - 1) * PAGE_SIZE + products.length, totalCount);

  return (
    <div className="flex-1 flex flex-col min-h-0 md:h-full md:overflow-hidden bg-[#f3f5f8] text-[#0f172a] select-none">
      {/* Top Header Bar */}
      <div className="border-b border-[#96410f] bg-[#b85418] text-white px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs text-white/80 mb-0.5">
            <span>Product Manager</span>
            <span className="text-white/50">/</span>
            <span className="font-medium text-white">Products</span>
            <span className="rounded-[3px] border border-[#d67a42] bg-[#9e4510] px-1.5 py-0.2 text-[10px] font-mono font-medium text-white">
              {totalCount} Total
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-lg font-medium text-white tracking-tight">Products Catalog</h1>
            <span className="rounded-[3px] border border-[#d67a42] bg-[#9e4510] px-2.5 py-0.5 text-[11px] font-mono font-medium text-white">
              {totalCount} {totalCount === 1 ? "product" : "products"}
            </span>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2">
          <button
            onClick={handleRefresh}
            title="Refresh from Firebase"
            className="flex items-center gap-1.5 rounded-[3px] border border-[#de8a52] bg-[#cb6b2c] hover:bg-[#b85d22] px-3 py-1.5 text-xs font-medium text-white transition-colors cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-white ${loading ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>

          {/* Bulk Upload Button */}
          {isEditable && (
            <button
              onClick={() => setIsBulkUploadOpen(true)}
              className="flex items-center gap-1.5 rounded-[3px] border border-[#cbd5e1] bg-white hover:bg-[#f1f5f9] text-[#1e293b] px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer"
              title="Import products in bulk from Excel or CSV"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-[#157444]" />
              <span>Bulk Upload</span>
            </button>
          )}

          {/* Add Product Button */}
          {isEditable && (
            <Link
              href="/products/add"
              className="flex items-center gap-1.5 rounded-[3px] border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-3.5 py-1.5 text-xs font-medium text-white transition-colors cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Product</span>
            </Link>
          )}
        </div>
      </div>

      {/* Table Toolbar */}
      <div className="flex items-center justify-between border-b border-[#cbd5e1] px-4 py-2 bg-[#f8fafc] text-xs gap-3">
        <div className="flex items-center gap-2 flex-1 max-w-sm">
          <div className="relative w-full">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#64748b]" />
            <input
              type="text"
              placeholder="Search by SKU, Name, Category, or HSN Code..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-[3px] border border-[#cbd5e1] bg-white pl-8 pr-3 py-1.5 text-xs text-[#0f172a] placeholder:text-[#64748b] focus:border-[#0284c7] focus:outline-hidden"
            />
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs text-[#475569] font-mono">
          <span>
            Limit: <strong className="text-[#0f172a] font-medium">{PAGE_SIZE} / page</strong>
          </span>
          <span className="text-[#cbd5e1]">|</span>
          <span>
            Total Count: <strong className="text-[#0e6b4c] font-medium">{totalCount}</strong>
          </span>
        </div>
      </div>

      {/* Products Data Table */}
      <div className="flex-1 md:overflow-auto p-3 sm:p-4 bg-[#949da8]">
        {loading ? (
          <div className="flex flex-col items-center justify-center h-64 gap-3 text-[#475569] rounded-[3px] border border-[#cbd5e1] bg-white">
            <RefreshCw className="h-6 w-6 animate-spin text-[#15803d]" />
            <span className="text-xs">Loading latest products from Firestore (Limit {PAGE_SIZE})...</span>
          </div>
        ) : displayedProducts.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-72 text-center p-6 rounded-[3px] border border-[#cbd5e1] bg-white">
            <div className="flex h-12 w-12 items-center justify-center rounded-[3px] bg-[#e6e8fa] text-[#312e81] mb-3 border border-[#c7cbe8]">
              <Boxes className="h-6 w-6" />
            </div>
            <h3 className="text-sm font-medium text-[#0f172a]">No products found</h3>
            <p className="text-xs text-[#475569] max-w-xs mt-1">
              {searchQuery
                ? "No products on this page match your search filter."
                : "Click 'Add Product' above to create your first product."}
            </p>
            {!searchQuery && isEditable && (
              <Link
                href="/products/add"
                className="mt-4 flex items-center gap-1.5 rounded-[3px] border border-[#14532d] bg-[#15803d] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#166534] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add First Product</span>
              </Link>
            )}
          </div>
        ) : (
          <>
            {/* Mobile Card-Based Product List */}
            <div className="md:hidden space-y-2.5">
              {displayedProducts.map((p, idx) => {
                const displayName = p.name || p.title;
                const rowNumber = (currentPage - 1) * PAGE_SIZE + idx + 1;
                return (
                  <div
                    key={p.id}
                    onClick={() => router.push(`/products/${p.id}`)}
                    className="rounded-[3px] border border-[#cbd5e1] bg-white p-3.5 space-y-2.5 active:scale-[0.99] transition-transform cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[10px] font-mono text-[#64748b]">#{rowNumber}</span>
                          <span className="font-mono text-xs font-medium text-[#0e6b4c]">
                            {p.sku || "No SKU"}
                          </span>
                        </div>
                        <div className="text-sm font-medium text-[#0f172a] mt-0.5 truncate">
                          {displayName}
                        </div>
                      </div>
                      {p.discountable ? (
                        <span className="inline-flex items-center rounded-[3px] bg-[#ddf7ec] text-[#0e6b4c] border border-[#99d8b5] px-2 py-0.5 text-[10px] font-medium shrink-0">
                          Discountable
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-[3px] bg-[#f1f5f9] text-[#475569] border border-[#cbd5e1] px-2 py-0.5 text-[10px] font-medium shrink-0">
                          Non-Discount
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#475569]">
                      <span className="inline-flex items-center gap-1 rounded-[3px] bg-[#e6e8fa] border border-[#c7cbe8] px-2 py-0.5 font-medium text-[#312e81]">
                        <Tag className="h-3 w-3 text-[#312e81]" />
                        <span>{p.categoryName || "General"}</span>
                      </span>
                      {p.hsnCode && (
                        <span className="rounded-[3px] bg-[#fcf3cf] border border-[#e8d58a] px-2 py-0.5 font-mono text-[10.5px] text-[#78350f]">
                          HSN: {p.hsnCode}
                        </span>
                      )}
                    </div>

                    <div
                      className="flex items-center justify-end gap-1.5 pt-1.5 border-t border-[#e2e8f0]"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Link
                        href={`/products/${p.id}`}
                        className="inline-flex items-center gap-1 rounded-[3px] border border-[#cbd5e1] bg-white px-2.5 py-1 text-[11px] font-medium text-[#1e293b] hover:bg-[#f1f5f9]"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>Details</span>
                      </Link>
                      {isEditable && (
                        <>
                          <button
                            type="button"
                            onClick={() => setEditingProduct(p)}
                            className="rounded-[3px] border border-[#99d8b5] bg-[#eefcf3] p-1.5 text-[#157444] hover:bg-[#ddf7ec] cursor-pointer"
                            title="Edit product"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteProduct(p.id, displayName)}
                            className="rounded-[3px] border border-[#e2b4b4] bg-[#f6dfe1] p-1.5 text-[#8b1e2b] hover:bg-[#f0cdd0] cursor-pointer"
                            title="Delete product"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="hidden md:block rounded-[3px] border border-[#cbd5e1] bg-white overflow-hidden">
              <table className="w-full min-w-[780px] text-left text-xs border-collapse">
              <thead className="sticky top-0 bg-[#83c7ed] border-b border-[#60acd6] text-[#0f172a] font-medium whitespace-nowrap z-10">
                <tr>
                  <th className="w-10 px-3 py-2 text-center border-r border-[#6eb8e1] font-medium">
                    #
                  </th>
                  <th className="px-4 py-2 font-mono text-[11px] font-medium border-r border-[#6eb8e1] uppercase tracking-wider text-[#0f172a]">
                    sku
                  </th>
                  <th className="px-4 py-2 font-mono text-[11px] font-medium border-r border-[#6eb8e1] uppercase tracking-wider text-[#0f172a]">
                    name
                  </th>
                  <th className="px-4 py-2 font-mono text-[11px] font-medium border-r border-[#6eb8e1] uppercase tracking-wider text-[#0f172a]">
                    category
                  </th>
                  <th className="px-4 py-2 font-mono text-[11px] font-medium border-r border-[#6eb8e1] uppercase tracking-wider text-[#0f172a]">
                    hsn_code
                  </th>
                  <th className="px-4 py-2 font-mono text-[11px] font-medium border-r border-[#6eb8e1] uppercase tracking-wider text-[#0f172a]">
                    discountable
                  </th>
                  <th className="px-4 py-2 font-mono text-[11px] font-medium text-right uppercase tracking-wider text-[#0f172a]">
                    actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#d8e3ec] font-mono text-[11px] text-[#0f172a]">
                {displayedProducts.map((p, idx) => {
                  const displayName = p.name || p.title;
                  const rowNumber = (currentPage - 1) * PAGE_SIZE + idx + 1;
                  return (
                    <tr
                      key={p.id}
                      onClick={() => router.push(`/products/${p.id}`)}
                      className={`${idx % 2 === 0 ? "bg-white" : "bg-[#eef7fc]"} hover:bg-[#dff1fb] transition-colors cursor-pointer`}
                    >
                      <td className="px-3 py-2.5 text-center border-r border-[#e2e8f0] text-[#64748b]">
                        {rowNumber}
                      </td>

                      {/* SKU */}
                      <td className="px-4 py-2.5 border-r border-[#e2e8f0] font-mono font-medium text-[#0e6b4c] whitespace-nowrap">
                        {p.sku || "—"}
                      </td>

                      {/* Name */}
                      <td className="px-4 py-2.5 border-r border-[#e2e8f0] font-sans font-medium text-[#0f172a]">
                        <Link
                          href={`/products/${p.id}`}
                          onClick={(e) => e.stopPropagation()}
                          className="text-left hover:text-[#0284c7] hover:underline transition-colors"
                        >
                          {displayName}
                        </Link>
                      </td>

                      {/* Category */}
                      <td className="px-4 py-2.5 border-r border-[#e2e8f0] font-sans text-[#0f172a]">
                        <span className="inline-flex items-center gap-1 rounded-[3px] border border-[#c7cbe8] bg-[#e6e8fa] px-2 py-0.5 text-[11px] text-[#312e81]">
                          <Tag className="h-3 w-3 text-[#312e81]" />
                          <span>{p.categoryName || "General"}</span>
                        </span>
                      </td>

                      {/* HSN Code */}
                      <td className="px-4 py-2.5 border-r border-[#e2e8f0] font-mono text-[#0f172a] whitespace-nowrap">
                        {p.hsnCode || "—"}
                      </td>

                      {/* Discountable or Not */}
                      <td className="px-4 py-2.5 border-r border-[#e2e8f0] font-sans">
                        {p.discountable ? (
                          <span className="inline-flex items-center rounded-[3px] bg-[#ddf7ec] text-[#0e6b4c] border border-[#99d8b5] px-2.5 py-0.5 text-[10px] font-medium">
                            Yes (Discountable)
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-[3px] bg-[#f1f5f9] text-[#475569] border border-[#cbd5e1] px-2.5 py-0.5 text-[10px] font-medium">
                            No (Not Discountable)
                          </span>
                        )}
                      </td>

                      {/* Actions */}
                      <td
                        className="px-4 py-2.5 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-end gap-1 font-sans">
                          <Link
                            href={`/products/${p.id}`}
                            className="rounded-[3px] p-1 text-[#475569] hover:text-[#0f172a] hover:bg-[#e6e8fa] transition-colors cursor-pointer"
                            title="View product details"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </Link>
                          {isEditable && (
                            <>
                              <button
                                type="button"
                                onClick={() => setEditingProduct(p)}
                                className="rounded-[3px] p-1 text-[#157444] hover:bg-[#ddf7ec] transition-colors cursor-pointer"
                                title="Edit product"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteProduct(p.id, displayName)}
                                className="rounded-[3px] p-1 text-[#8b1e2b] hover:bg-[#f6dfe1] transition-colors cursor-pointer"
                                title="Delete product"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </>
        )}
      </div>

      {/* Pagination Footer */}
      <div className="border-t border-[#cbd5e1] px-4 py-2 bg-[#f8fafc] flex flex-wrap items-center justify-between gap-2 text-xs text-[#475569] font-mono">
        <div className="flex flex-wrap items-center gap-3">
          <span>
            Showing <strong className="text-[#0f172a] font-medium">{startItem}–{endItem}</strong> of{" "}
            <strong className="text-[#0e6b4c] font-medium">{totalCount}</strong> products
          </span>
          <span className="text-[#cbd5e1]">|</span>
          <span>
            Page {currentPage} of {totalPages}
          </span>
          <span className="text-[#cbd5e1]">|</span>
          <span>{PAGE_SIZE} items / page</span>
        </div>

        {/* Page navigation controls */}
        <div className="flex items-center gap-1 font-sans">
          <button
            onClick={() => handlePageChange(currentPage - 1)}
            disabled={currentPage <= 1 || loading}
            className="flex items-center gap-1 rounded-[3px] border border-[#cbd5e1] bg-white px-2.5 py-1 text-xs font-medium text-[#1e293b] hover:bg-[#f1f5f9] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            <span>Prev</span>
          </button>

          <span className="px-2.5 py-1 text-xs font-mono font-medium text-[#0f172a]">
            {currentPage} / {totalPages}
          </span>

          <button
            onClick={() => handlePageChange(currentPage + 1)}
            disabled={currentPage >= totalPages || loading || !hasNextPage}
            className="flex items-center gap-1 rounded-[3px] border border-[#cbd5e1] bg-white px-2.5 py-1 text-xs font-medium text-[#1e293b] hover:bg-[#f1f5f9] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <span>Next</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Bulk Upload Excel Modal */}
      <BulkUploadModal
        isOpen={isBulkUploadOpen}
        onClose={() => setIsBulkUploadOpen(false)}
        onUploadSuccess={(importedCount) => {
          pageSnapshotsRef.current = {};
          setCurrentPage(1);
          fetchTotalCount();
          fetchPage(1);
          setToast({
            type: "success",
            message: `Successfully imported ${importedCount} products into your catalog!`,
          });
        }}
      />

      {/* Edit Product Modal */}
      <EditProductModal
        product={editingProduct}
        onClose={() => setEditingProduct(null)}
        onUpdated={(updated) => {
          setProducts((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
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
