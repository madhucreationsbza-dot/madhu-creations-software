"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import {
  collection,
  addDoc,
  getDocs,
  deleteDoc,
  doc,
  updateDoc,
  query,
  orderBy,
  limit,
  startAfter,
  getCountFromServer,
  type DocumentSnapshot,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import Toast, { type ToastMessage } from "@/components/Toast";
import { useAuth } from "@/components/AuthContext";
import {
  AlertTriangle,
  Award,
  Check,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";

interface BrandItem {
  id: string;
  name: string;
  status?: string;
  createdAt?: string;
}

const PAGE_SIZE = 24;

export default function BrandsView() {
  const { canEdit } = useAuth();
  const isEditable = canEdit("/brands");

  const [brands, setBrands] = useState<BrandItem[]>([]);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Add Brand Modal
  const [isAddModalOpen, setIsAddModalOpen] = useState<boolean>(false);
  const [brandName, setBrandName] = useState<string>("");
  const [saving, setSaving] = useState<boolean>(false);
  const [modalError, setModalError] = useState<string>("");

  // Edit & Delete State
  const [editingBrand, setEditingBrand] = useState<BrandItem | null>(null);
  const [editName, setEditName] = useState<string>("");
  const [deletingBrand, setDeletingBrand] = useState<BrandItem | null>(null);
  const [deleting, setDeleting] = useState<boolean>(false);

  const pageSnapshotsRef = useRef<{ [page: number]: DocumentSnapshot }>({});

  const fetchTotalCount = useCallback(async () => {
    try {
      const coll = collection(db, "brands");
      const snapshot = await getCountFromServer(coll);
      setTotalCount(snapshot.data().count);
    } catch (err) {
      console.warn("Server count fallback for brands:", err);
      try {
        const snap = await getDocs(collection(db, "brands"));
        setTotalCount(snap.size);
      } catch (fallbackErr) {
        console.error("Fallback count failed:", fallbackErr);
      }
    }
  }, []);

  const fetchPage = useCallback(async (pageToFetch: number) => {
    const coll = collection(db, "brands");
    const prevCursor = pageSnapshotsRef.current[pageToFetch - 1];
    let q;
    if (pageToFetch === 1 || !prevCursor) {
      q = query(coll, orderBy("createdAt", "desc"), limit(PAGE_SIZE));
    } else {
      q = query(coll, orderBy("createdAt", "desc"), startAfter(prevCursor), limit(PAGE_SIZE));
    }

    let snap;
    try {
      snap = await getDocs(q);
    } catch (queryErr) {
      console.warn("Ordered query fallback for brands:", queryErr);
      snap = await getDocs(query(coll, limit(PAGE_SIZE)));
    }

    const items: BrandItem[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: String(data.name || "Untitled Brand"),
        status: String(data.status || "Active"),
        createdAt: String(data.createdAt || new Date().toISOString()),
      };
    });

    setBrands(items);

    if (snap.docs.length > 0) {
      pageSnapshotsRef.current[pageToFetch] = snap.docs[snap.docs.length - 1];
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await Promise.all([fetchTotalCount(), fetchPage(1)]);
      } catch (err: unknown) {
        if (active) {
          const msg = err instanceof Error ? err.message : "Failed to load brands";
          setToast({ type: "error", message: msg });
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [fetchPage, fetchTotalCount]);

  const handleRefresh = async () => {
    setLoading(true);
    try {
      pageSnapshotsRef.current = {};
      await Promise.all([fetchTotalCount(), fetchPage(currentPage)]);
      setToast({ type: "info", message: "Refreshed brands from Firestore" });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to refresh brands";
      setToast({ type: "error", message: msg });
    } finally {
      setLoading(false);
    }
  };

  const handlePageChange = async (newPage: number) => {
    if (newPage < 1 || newPage > Math.max(1, Math.ceil(totalCount / PAGE_SIZE))) return;
    setCurrentPage(newPage);
    setLoading(true);
    try {
      await fetchPage(newPage);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to load brands page";
      setToast({ type: "error", message: msg });
    } finally {
      setLoading(false);
    }
  };

  const handleAddBrand = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isEditable) return;
    const trimmed = brandName.trim();
    if (!trimmed) {
      setModalError("Please enter a brand name");
      return;
    }

    setSaving(true);
    setModalError("");
    try {
      const createdAt = new Date().toISOString();
      const newBrandData = {
        name: trimmed,
        status: "Active",
        createdAt,
      };

      const docRef = await addDoc(collection(db, "brands"), newBrandData);
      const createdItem: BrandItem = {
        id: docRef.id,
        ...newBrandData,
      };

      setBrands((prev) => [createdItem, ...prev].slice(0, PAGE_SIZE));
      await fetchTotalCount();
      setBrandName("");
      setIsAddModalOpen(false);
      setToast({ type: "success", message: `Brand "${trimmed}" added successfully!` });
    } catch (err: unknown) {
      console.error("Error saving brand:", err);
      const msg = err instanceof Error ? err.message : "Failed to save brand";
      setModalError(msg);
      setToast({ type: "error", message: msg });
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateBrand = async (id: string) => {
    if (!isEditable || !editName.trim()) return;
    setSaving(true);
    try {
      await updateDoc(doc(db, "brands", id), {
        name: editName.trim(),
        updatedAt: new Date().toISOString(),
      });
      setBrands((prev) =>
        prev.map((b) => (b.id === id ? { ...b, name: editName.trim() } : b))
      );
      setEditingBrand(null);
      setEditName("");
      setToast({ type: "success", message: "Brand updated successfully!" });
    } catch (err: unknown) {
      console.error("Error updating brand:", err);
      const msg = err instanceof Error ? err.message : "Failed to update brand";
      setToast({ type: "error", message: msg });
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingBrand || !isEditable) return;
    setDeleting(true);
    try {
      await deleteDoc(doc(db, "brands", deletingBrand.id));
      const deletedName = deletingBrand.name;
      setBrands((prev) => prev.filter((b) => b.id !== deletingBrand.id));
      setDeletingBrand(null);
      await fetchTotalCount();
      setToast({ type: "success", message: `Brand "${deletedName}" deleted.` });
    } catch (err: unknown) {
      console.error("Error deleting brand:", err);
      const msg = err instanceof Error ? err.message : "Failed to delete brand";
      setToast({ type: "error", message: msg });
    } finally {
      setDeleting(false);
    }
  };

  const displayedBrands = brands.filter(
    (b) =>
      b.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      b.id.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  return (
    <div className="flex-1 flex flex-col min-h-0 md:h-[calc(100vh-3rem)] md:overflow-hidden bg-[#f3f5f8] text-[#0f172a] select-none font-sans">
      {/* Top Header */}
      <div className="border-b border-[#96410f] bg-[#b85418] text-white px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs text-white/80 mb-0.5">
            <span>Product Manager</span>
            <span className="text-white/50">/</span>
            <span className="font-medium text-white">Brands</span>
            <span className="rounded-[3px] border border-[#d67a42] bg-[#9e4510] px-1.5 py-0.2 text-[10px] font-mono font-medium text-white">
              {totalCount} Total
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-lg font-medium text-white tracking-tight">Brands</h1>
            <span className="rounded-[3px] border border-[#d67a42] bg-[#9e4510] px-2 py-0.5 text-[11px] font-mono font-medium text-white">
              {totalCount} {totalCount === 1 ? "brand" : "brands"}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleRefresh()}
            title="Refresh from Firebase"
            className="flex items-center gap-1.5 rounded-[3px] border border-[#de8a52] bg-[#cb6b2c] hover:bg-[#b85d22] px-3 py-1.5 text-xs font-medium text-white transition-colors cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-white ${loading ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>

          {isEditable && (
            <button
              type="button"
              onClick={() => {
                setBrandName("");
                setModalError("");
                setIsAddModalOpen(true);
              }}
              className="flex items-center gap-1.5 rounded-[3px] border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-3.5 py-1.5 text-xs font-medium text-white transition-colors cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Brand</span>
            </button>
          )}
        </div>
      </div>

      {/* Table Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#cbd5e1] px-4 py-2 bg-[#f8fafc] text-xs">
        <div className="flex items-center gap-2 flex-1 max-w-sm">
          <div className="relative w-full">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#64748b]" />
            <input
              type="text"
              placeholder="Filter brands by name or ID..."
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

      {/* Brands Data Table */}
      <div className="flex-1 md:overflow-auto p-3 sm:p-4 bg-[#949da8]">
        {loading ? (
          <div className="flex flex-col items-center justify-center h-64 gap-3 text-[#475569] rounded-[3px] border border-[#cbd5e1] bg-white">
            <RefreshCw className="h-6 w-6 animate-spin text-[#15803d]" />
            <span className="text-xs">Loading brands from Firestore...</span>
          </div>
        ) : displayedBrands.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-72 text-center p-6 rounded-[3px] border border-[#cbd5e1] bg-white">
            <div className="flex h-12 w-12 items-center justify-center rounded-[3px] bg-[#e6e8fa] text-[#312e81] mb-3 border border-[#c7cbe8]">
              <Award className="h-6 w-6" />
            </div>
            <h3 className="text-sm font-medium text-[#0f172a]">No brands found</h3>
            <p className="text-xs text-[#475569] max-w-xs mt-1">
              {searchQuery
                ? "No brands match your search filter."
                : "Click 'Add Brand' above to create your first brand."}
            </p>
            {!searchQuery && isEditable && (
              <button
                type="button"
                onClick={() => {
                  setBrandName("");
                  setModalError("");
                  setIsAddModalOpen(true);
                }}
                className="mt-4 flex items-center gap-1.5 rounded-[3px] border border-[#14532d] bg-[#15803d] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#166534] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add First Brand</span>
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Mobile Card-Based Brand List */}
            <div className="md:hidden space-y-2.5">
              {displayedBrands.map((brand, idx) => (
                <div
                  key={brand.id}
                  className="rounded-[3px] border border-[#cbd5e1] bg-white p-3.5 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      {editingBrand?.id === brand.id ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                void handleUpdateBrand(brand.id);
                              } else if (e.key === "Escape") {
                                setEditingBrand(null);
                              }
                            }}
                            className="flex-1 rounded-[3px] border border-[#0284c7] bg-[#ecf8f1] px-2.5 py-1 text-xs font-sans text-[#0f172a] focus:outline-hidden"
                            autoFocus
                          />
                          <button
                            type="button"
                            onClick={() => void handleUpdateBrand(brand.id)}
                            className="rounded-[3px] p-1.5 border border-[#14532d] bg-[#15803d] text-white hover:bg-[#166534] cursor-pointer"
                            title="Save"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingBrand(null)}
                            className="rounded-[3px] p-1.5 border border-[#cbd5e1] bg-white text-[#1e293b] hover:bg-[#f1f5f9] cursor-pointer"
                            title="Cancel"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <div className="flex h-8 w-8 items-center justify-center rounded-[3px] bg-[#e6e8fa] text-[#312e81] border border-[#c7cbe8] shrink-0">
                            <Award className="h-4 w-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-[#0f172a] truncate">
                              {brand.name}
                            </div>
                            <div className="text-[10px] font-mono text-[#64748b]">
                              #{(currentPage - 1) * PAGE_SIZE + idx + 1} ·{" "}
                              {brand.createdAt ? new Date(brand.createdAt).toLocaleDateString() : "—"}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-[3px] text-[10px] font-medium bg-[#ddf7ec] text-[#0e6b4c] border border-[#99d8b5] shrink-0">
                      {brand.status || "Active"}
                    </span>
                  </div>

                  {isEditable && editingBrand?.id !== brand.id && (
                    <div className="flex items-center justify-end gap-1.5 pt-1 border-t border-[#e2e8f0]">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingBrand(brand);
                          setEditName(brand.name);
                        }}
                        className="rounded-[3px] border border-[#cbd5e1] bg-white px-2.5 py-1 text-[11px] font-medium text-[#1e293b] hover:bg-[#f1f5f9] cursor-pointer inline-flex items-center gap-1"
                      >
                        <Edit3 className="h-3 w-3" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingBrand(brand)}
                        className="rounded-[3px] border border-[#e2b4b4] bg-[#f6dfe1] p-1.5 text-[#8b1e2b] hover:bg-[#f0cdd0] cursor-pointer"
                        title="Delete brand"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="hidden md:block rounded-[3px] border border-[#cbd5e1] bg-white overflow-hidden">
              <table className="w-full text-left text-xs border-collapse">
              <thead className="sticky top-0 bg-[#83c7ed] border-b border-[#60acd6] text-[#0f172a] font-medium">
                <tr>
                  <th className="w-12 px-3 py-2 text-center border-r border-[#6eb8e1] font-mono text-[10px] font-medium">
                    #
                  </th>
                  <th className="px-3.5 py-2 font-mono text-[11px] font-medium border-r border-[#6eb8e1] uppercase tracking-wider text-[#0f172a]">
                    id <span className="text-[10px] text-[#334155] font-sans lowercase">uuid</span>
                  </th>
                  <th className="px-3.5 py-2 font-mono text-[11px] font-medium border-r border-[#6eb8e1] uppercase tracking-wider text-[#0f172a]">
                    brand_name{" "}
                    <span className="text-[10px] text-[#334155] font-sans lowercase">string</span>
                  </th>
                  <th className="px-3.5 py-2 font-mono text-[11px] font-medium border-r border-[#6eb8e1] uppercase tracking-wider text-[#0f172a]">
                    status <span className="text-[10px] text-[#334155] font-sans lowercase">text</span>
                  </th>
                  <th className="px-3.5 py-2 font-mono text-[11px] font-medium border-r border-[#6eb8e1] uppercase tracking-wider text-[#0f172a]">
                    created_at{" "}
                    <span className="text-[10px] text-[#334155] font-sans lowercase">timestamp</span>
                  </th>
                  <th className="px-3.5 py-2 font-mono text-[11px] font-medium text-right uppercase tracking-wider text-[#0f172a]">
                    actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#d8e3ec] font-mono text-[11px] text-[#0f172a]">
                {displayedBrands.map((brand, idx) => (
                  <tr key={brand.id} className={`${idx % 2 === 0 ? "bg-white" : "bg-[#eef7fc]"} hover:bg-[#dff1fb] transition-colors`}>
                    <td className="px-3 py-2 text-center border-r border-[#e2e8f0] text-[#64748b]">
                      {(currentPage - 1) * PAGE_SIZE + idx + 1}
                    </td>

                    <td className="px-3.5 py-2 border-r border-[#e2e8f0] text-[#64748b] font-mono text-[10px]">
                      {brand.id.length > 14 ? `${brand.id.slice(0, 14)}...` : brand.id}
                    </td>

                    <td className="px-3.5 py-2 border-r border-[#e2e8f0] font-sans font-medium text-[#0f172a]">
                      {editingBrand?.id === brand.id ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                void handleUpdateBrand(brand.id);
                              } else if (e.key === "Escape") {
                                setEditingBrand(null);
                              }
                            }}
                            className="rounded-[3px] border border-[#0284c7] bg-[#ecf8f1] px-2 py-0.5 text-xs font-sans text-[#0f172a] focus:outline-hidden"
                            autoFocus
                          />
                          <button
                            type="button"
                            onClick={() => void handleUpdateBrand(brand.id)}
                            className="rounded-[3px] p-1 border border-[#14532d] bg-[#15803d] text-white hover:bg-[#166534] cursor-pointer"
                            title="Save"
                          >
                            <Check className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingBrand(null)}
                            className="rounded-[3px] p-1 border border-[#cbd5e1] bg-white text-[#1e293b] hover:bg-[#f1f5f9] cursor-pointer"
                            title="Cancel"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <Award className="h-3.5 w-3.5 text-[#312e81] shrink-0" />
                          <span>{brand.name}</span>
                        </div>
                      )}
                    </td>

                    <td className="px-3.5 py-2 border-r border-[#e2e8f0]">
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded-[3px] text-[10px] font-sans font-medium bg-[#ddf7ec] text-[#0e6b4c] border border-[#99d8b5]">
                        {brand.status || "Active"}
                      </span>
                    </td>

                    <td className="px-3.5 py-2 border-r border-[#e2e8f0] text-[#475569] text-[10px]">
                      {brand.createdAt ? new Date(brand.createdAt).toLocaleDateString() : "—"}
                    </td>

                    <td className="px-3.5 py-2 text-right">
                      {isEditable && (
                        <div className="inline-flex items-center justify-end gap-1 font-sans">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingBrand(brand);
                              setEditName(brand.name);
                            }}
                            className="h-7 w-7 rounded-[3px] flex items-center justify-center text-[#157444] hover:bg-[#ddf7ec] transition-colors cursor-pointer"
                            title="Edit brand"
                            aria-label="Edit brand"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingBrand(brand)}
                            className="h-7 w-7 rounded-[3px] flex items-center justify-center text-[#8b1e2b] hover:bg-[#f6dfe1] transition-colors cursor-pointer"
                            title="Delete brand"
                            aria-label="Delete brand"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </>
        )}
      </div>

      {/* Pagination Footer (24 items limit) */}
      <div className="border-t border-[#cbd5e1] px-4 py-2 bg-[#f8fafc] flex flex-wrap items-center justify-between gap-2 text-xs text-[#475569] font-mono">
        <div className="flex items-center gap-3">
          <span>
            Page {currentPage} of {totalPages}
          </span>
          <span className="text-[#cbd5e1]">|</span>
          <span>{PAGE_SIZE} rows / page</span>
          <span className="text-[#cbd5e1]">|</span>
          <span className="text-[#0e6b4c] font-medium">{totalCount} total records</span>
        </div>

        <div className="flex items-center gap-1 font-sans">
          <button
            type="button"
            onClick={() => void handlePageChange(currentPage - 1)}
            disabled={currentPage <= 1 || loading}
            className="flex items-center gap-1 rounded-[3px] border border-[#cbd5e1] bg-white px-2.5 py-1 text-xs font-medium text-[#1e293b] hover:bg-[#f1f5f9] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            <span>Prev</span>
          </button>

          <span className="px-2 py-1 text-xs font-mono font-medium text-[#0f172a]">
            {currentPage} / {totalPages}
          </span>

          <button
            type="button"
            onClick={() => void handlePageChange(currentPage + 1)}
            disabled={currentPage >= totalPages || loading}
            className="flex items-center gap-1 rounded-[3px] border border-[#cbd5e1] bg-white px-2.5 py-1 text-xs font-medium text-[#1e293b] hover:bg-[#f1f5f9] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <span>Next</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Add Brand Modal */}
      {isAddModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0f172a]/45 backdrop-blur-xs p-4"
          onClick={() => setIsAddModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-[3px] border border-[#cbd5e1] bg-white shadow-2xl overflow-hidden text-[#0f172a]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#96410f] px-5 py-3 bg-[#b85418] text-white">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-[3px] bg-[#9e4510] text-white border border-[#d67a42]">
                  <Award className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-medium text-white">Add New Brand</h3>
                  <p className="text-xs text-white/85">Save brand name to Firebase</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="rounded-[3px] p-1.5 text-white/85 hover:bg-[#9e4510] hover:text-white transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleAddBrand} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#991b1b] mb-1.5">
                  Brand Name <span className="text-[#8b1e2b]">*</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. Nike, Tata Sampann, Raymond, Madhu Creations"
                  value={brandName}
                  onChange={(e) => setBrandName(e.target.value)}
                  className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-2 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  autoFocus
                  required
                />
              </div>

              {modalError && (
                <div className="rounded-[3px] border border-[#e2b4b4] bg-[#f6dfe1] px-3 py-2 text-xs text-[#8b1e2b]">
                  {modalError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#e2e8f0]">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="rounded-[3px] border border-[#cbd5e1] bg-white px-3.5 py-1.5 text-xs font-medium text-[#1e293b] hover:bg-[#f1f5f9] transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || !brandName.trim()}
                  className="flex items-center gap-1.5 rounded-[3px] border border-[#14532d] bg-[#15803d] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#166534] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {saving ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Check className="h-3.5 w-3.5" />
                  )}
                  <span>{saving ? "Saving..." : "Save Brand"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirm Delete Brand Modal */}
      {deletingBrand && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0f172a]/45 backdrop-blur-xs p-4"
          onClick={() => setDeletingBrand(null)}
        >
          <div
            className="w-full max-w-md rounded-[3px] border border-[#cbd5e1] bg-white shadow-2xl overflow-hidden text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#96410f] bg-[#b85418] text-white px-5 py-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-[3px] bg-[#9e4510] border border-[#d67a42] text-white">
                  <AlertTriangle className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-medium text-white">Delete Brand?</h3>
                  <p className="text-[11px] text-white/85">{deletingBrand.name}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDeletingBrand(null)}
                className="rounded-[3px] p-1 text-white/85 hover:bg-[#9e4510] hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-[#475569] leading-relaxed">
                Are you sure you want to delete brand{" "}
                <strong className="text-[#0f172a] font-medium">{deletingBrand.name}</strong>?
              </p>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#e2e8f0]">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setDeletingBrand(null)}
                  className="rounded-[3px] border border-[#cbd5e1] bg-white px-4 py-1.5 text-xs font-medium text-[#1e293b] hover:bg-[#f1f5f9] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => void handleConfirmDelete()}
                  className="inline-flex items-center gap-1.5 rounded-[3px] border border-[#68131d] bg-[#8b1e2b] hover:bg-[#731823] px-4 py-1.5 text-xs font-medium text-white cursor-pointer disabled:opacity-50"
                >
                  {deleting ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                  <span>{deleting ? "Deleting..." : "Confirm Delete"}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
