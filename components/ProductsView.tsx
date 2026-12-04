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
    <div className="flex-1 flex flex-col min-h-0 md:h-full md:overflow-hidden bg-white select-none">
      {/* Top Header Bar */}
      <div className="border-b border-zinc-200 bg-white px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs text-zinc-500 mb-1">
            <span>Product Manager</span>
            <span className="text-zinc-300">/</span>
            <span className="font-semibold text-zinc-800">Products</span>
            <span className="rounded border border-emerald-500/30 bg-emerald-50 px-1.5 py-0.2 text-[10px] font-mono font-medium text-emerald-700">
              {totalCount} Total
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-lg font-bold text-zinc-900 tracking-tight">Products Catalog</h1>
            <span className="rounded-full bg-zinc-100 border border-zinc-200 px-2.5 py-0.5 text-[11px] font-mono font-semibold text-zinc-700">
              {totalCount} {totalCount === 1 ? "product" : "products"}
            </span>
          </div>
          <p className="text-xs text-zinc-500 mt-0.5">
            Manage product SKU, Name, Category, HSN Code, and Discount eligibility
          </p>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2">
          <button
            onClick={handleRefresh}
            title="Refresh from Firebase"
            className="flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 shadow-2xs transition-colors cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-zinc-500 ${loading ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>

          {/* Bulk Upload Button */}
          {isEditable && (
            <button
              onClick={() => setIsBulkUploadOpen(true)}
              className="flex items-center gap-1.5 rounded-lg border border-emerald-600/30 bg-emerald-50 hover:bg-emerald-100 text-[#107548] px-3 py-1.5 text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
              title="Import products in bulk from Excel or CSV"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Bulk Upload</span>
            </button>
          )}

          {/* Add Product Button */}
          {isEditable && (
            <Link
              href="/products/add"
              className="flex items-center gap-1.5 rounded-lg bg-[#107548] hover:bg-[#0e633d] px-3.5 py-1.5 text-xs font-medium text-white shadow-xs transition-colors cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Product</span>
            </Link>
          )}
        </div>
      </div>

      {/* Table Toolbar */}
      <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-2 bg-white text-xs gap-3">
        <div className="flex items-center gap-2 flex-1 max-w-sm">
          <div className="relative w-full">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-400" />
            <input
              type="text"
              placeholder="Search by SKU, Name, Category, or HSN Code..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-md border border-zinc-200 bg-zinc-50/70 pl-8 pr-3 py-1.5 text-xs text-zinc-800 focus:border-emerald-500 focus:bg-white focus:outline-hidden"
            />
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs text-zinc-500 font-mono">
          <span>
            Limit: <strong className="text-zinc-800 font-semibold">{PAGE_SIZE} / page</strong>
          </span>
          <span className="text-zinc-300">|</span>
          <span>
            Total Count: <strong className="text-emerald-700 font-semibold">{totalCount}</strong>
          </span>
        </div>
      </div>

      {/* Products Data Table */}
      <div className="flex-1 overflow-auto bg-white">
        {loading ? (
          <div className="flex flex-col items-center justify-center h-64 gap-3 text-zinc-400">
            <RefreshCw className="h-6 w-6 animate-spin text-emerald-600" />
            <span className="text-xs">Loading latest products from Firestore (Limit {PAGE_SIZE})...</span>
          </div>
        ) : displayedProducts.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-72 text-center p-6">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-100 text-zinc-400 mb-3 border border-zinc-200">
              <Boxes className="h-6 w-6" />
            </div>
            <h3 className="text-sm font-semibold text-zinc-800">No products found</h3>
            <p className="text-xs text-zinc-500 max-w-xs mt-1">
              {searchQuery
                ? "No products on this page match your search filter."
                : "Click 'Add Product' above to create your first product."}
            </p>
            {!searchQuery && isEditable && (
              <Link
                href="/products/add"
                className="mt-4 flex items-center gap-1.5 rounded-lg bg-[#107548] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#0e633d] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add First Product</span>
              </Link>
            )}
          </div>
        ) : (
          <>
            {/* Mobile Card-Based Product List */}
            <div className="md:hidden p-3 space-y-3 bg-zinc-50/50">
              {displayedProducts.map((p, idx) => {
                const displayName = p.name || p.title;
                const rowNumber = (currentPage - 1) * PAGE_SIZE + idx + 1;
                return (
                  <div
                    key={p.id}
                    onClick={() => router.push(`/products/${p.id}`)}
                    className="rounded-2xl border border-zinc-200 bg-white p-3.5 shadow-2xs space-y-2.5 active:scale-[0.99] transition-transform cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[10px] font-mono text-zinc-400">#{rowNumber}</span>
                          <span className="font-mono text-xs font-bold text-emerald-700">
                            {p.sku || "No SKU"}
                          </span>
                        </div>
                        <div className="text-sm font-bold text-zinc-900 mt-0.5 truncate">
                          {displayName}
                        </div>
                      </div>
                      {p.discountable ? (
                        <span className="inline-flex items-center rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/70 px-2 py-0.5 text-[10px] font-semibold shrink-0">
                          Discountable
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-full bg-zinc-100 text-zinc-600 border border-zinc-200 px-2 py-0.5 text-[10px] font-semibold shrink-0">
                          Non-Discount
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-600">
                      <span className="inline-flex items-center gap-1 rounded-md bg-zinc-100 px-2 py-0.5 font-medium text-zinc-700">
                        <Tag className="h-3 w-3 text-zinc-400" />
                        <span>{p.categoryName || "General"}</span>
                      </span>
                      {p.hsnCode && (
                        <span className="rounded-md bg-zinc-50 border border-zinc-200 px-2 py-0.5 font-mono text-[10.5px] text-zinc-700">
                          HSN: {p.hsnCode}
                        </span>
                      )}
                    </div>

                    <div
                      className="flex items-center justify-end gap-1.5 pt-1.5 border-t border-zinc-100"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Link
                        href={`/products/${p.id}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-50"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>Details</span>
                      </Link>
                      {isEditable && (
                        <>
                          <button
                            type="button"
                            onClick={() => setEditingProduct(p)}
                            className="rounded-lg border border-zinc-200 bg-white p-1.5 text-zinc-500 hover:text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                            title="Edit product"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteProduct(p.id, displayName)}
                            className="rounded-lg border border-zinc-200 bg-white p-1.5 text-zinc-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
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

            <table className="hidden md:table w-full min-w-[780px] text-left text-xs border-collapse">
            <thead className="sticky top-0 bg-zinc-50 border-b border-zinc-200 text-zinc-500 font-medium whitespace-nowrap z-10">
              <tr>
                <th className="w-10 px-3 py-2 text-center border-r border-zinc-200/60">
                  #
                </th>
                <th className="px-4 py-2 font-mono text-[11px] border-r border-zinc-200/60 uppercase tracking-wider text-zinc-600">
                  sku
                </th>
                <th className="px-4 py-2 font-mono text-[11px] border-r border-zinc-200/60 uppercase tracking-wider text-zinc-600">
                  name
                </th>
                <th className="px-4 py-2 font-mono text-[11px] border-r border-zinc-200/60 uppercase tracking-wider text-zinc-600">
                  category
                </th>
                <th className="px-4 py-2 font-mono text-[11px] border-r border-zinc-200/60 uppercase tracking-wider text-zinc-600">
                  hsn_code
                </th>
                <th className="px-4 py-2 font-mono text-[11px] border-r border-zinc-200/60 uppercase tracking-wider text-zinc-600">
                  discountable
                </th>
                <th className="px-4 py-2 font-mono text-[11px] text-right uppercase tracking-wider text-zinc-600">
                  actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 font-mono text-[11px] text-zinc-700">
              {displayedProducts.map((p, idx) => {
                const displayName = p.name || p.title;
                const rowNumber = (currentPage - 1) * PAGE_SIZE + idx + 1;
                return (
                  <tr
                    key={p.id}
                    onClick={() => router.push(`/products/${p.id}`)}
                    className="hover:bg-zinc-50/80 transition-colors cursor-pointer"
                  >
                    <td className="px-3 py-2.5 text-center border-r border-zinc-200/60 text-zinc-400">
                      {rowNumber}
                    </td>

                    {/* SKU */}
                    <td className="px-4 py-2.5 border-r border-zinc-200/60 font-mono font-semibold text-emerald-700 whitespace-nowrap">
                      {p.sku || "—"}
                    </td>

                    {/* Name */}
                    <td className="px-4 py-2.5 border-r border-zinc-200/60 font-sans font-semibold text-zinc-900">
                      <Link
                        href={`/products/${p.id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="text-left hover:text-emerald-700 transition-colors"
                      >
                        {displayName}
                      </Link>
                    </td>

                    {/* Category */}
                    <td className="px-4 py-2.5 border-r border-zinc-200/60 font-sans text-zinc-700">
                      <span className="inline-flex items-center gap-1 rounded bg-zinc-100 px-2 py-0.5 text-[11px] text-zinc-700">
                        <Tag className="h-3 w-3 text-zinc-400" />
                        <span>{p.categoryName || "General"}</span>
                      </span>
                    </td>

                    {/* HSN Code */}
                    <td className="px-4 py-2.5 border-r border-zinc-200/60 font-mono text-zinc-800 whitespace-nowrap">
                      {p.hsnCode || "—"}
                    </td>

                    {/* Discountable or Not */}
                    <td className="px-4 py-2.5 border-r border-zinc-200/60 font-sans">
                      {p.discountable ? (
                        <span className="inline-flex items-center rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/70 px-2.5 py-0.5 text-[10px] font-semibold">
                          Yes (Discountable)
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-full bg-zinc-100 text-zinc-600 border border-zinc-200 px-2.5 py-0.5 text-[10px] font-semibold">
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
                          className="rounded p-1 text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 transition-colors cursor-pointer"
                          title="View product details"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </Link>
                        {isEditable && (
                          <>
                            <button
                              type="button"
                              onClick={() => setEditingProduct(p)}
                              className="rounded p-1 text-zinc-400 hover:text-emerald-700 hover:bg-emerald-50 transition-colors cursor-pointer"
                              title="Edit product"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteProduct(p.id, displayName)}
                              className="rounded p-1 text-zinc-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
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
          </>
        )}
      </div>

      {/* Pagination Footer */}
      <div className="border-t border-zinc-200 px-4 py-2 bg-zinc-50 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 font-mono">
        <div className="flex flex-wrap items-center gap-3">
          <span>
            Showing <strong className="text-zinc-800">{startItem}–{endItem}</strong> of{" "}
            <strong className="text-emerald-700">{totalCount}</strong> products
          </span>
          <span className="text-zinc-300">|</span>
          <span>
            Page {currentPage} of {totalPages}
          </span>
          <span className="text-zinc-300">|</span>
          <span>{PAGE_SIZE} items / page</span>
        </div>

        {/* Page navigation controls */}
        <div className="flex items-center gap-1 font-sans">
          <button
            onClick={() => handlePageChange(currentPage - 1)}
            disabled={currentPage <= 1 || loading}
            className="flex items-center gap-1 rounded border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            <span>Prev</span>
          </button>

          <span className="px-2.5 py-1 text-xs font-mono font-medium text-zinc-800">
            {currentPage} / {totalPages}
          </span>

          <button
            onClick={() => handlePageChange(currentPage + 1)}
            disabled={currentPage >= totalPages || loading || !hasNextPage}
            className="flex items-center gap-1 rounded border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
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
