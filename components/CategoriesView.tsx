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
  type DocumentSnapshot
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import Toast, { type ToastMessage } from "@/components/Toast";
import { 
  FolderTree, 
  Plus, 
  Search, 
  Trash2, 
  Edit3, 
  RefreshCw, 
  X, 
  Check, 
  ChevronLeft, 
  ChevronRight, 
  Layers, 
  FileSpreadsheet
} from "lucide-react";

interface Category {
  id: string;
  name: string;
  description?: string;
  status?: string;
  createdAt?: string;
}

const PAGE_SIZE = 24;

export default function CategoriesView() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>("");

  // Toast Notification State
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Add Category Modal State
  const [isAddModalOpen, setIsAddModalOpen] = useState<boolean>(false);
  const [categoryName, setCategoryName] = useState<string>("");
  const [saving, setSaving] = useState<boolean>(false);
  const [modalError, setModalError] = useState<string>("");

  // Edit State
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [editName, setEditName] = useState<string>("");

  // Pagination Cursors stored in ref
  const pageSnapshotsRef = useRef<{ [page: number]: DocumentSnapshot }>({});

  // Fetch Total Count from Firestore
  const fetchTotalCount = useCallback(async () => {
    try {
      const coll = collection(db, "categories");
      const snapshot = await getCountFromServer(coll);
      setTotalCount(snapshot.data().count);
    } catch (err) {
      console.warn("Server count fallback:", err);
      try {
        const snap = await getDocs(collection(db, "categories"));
        setTotalCount(snap.size);
      } catch (fallbackErr) {
        console.error("Fallback count failed:", fallbackErr);
      }
    }
  }, []);

  // Fetch Categories for current page (Limit 24)
  const fetchPage = useCallback(async (pageToFetch: number) => {
    setLoading(true);
    try {
      const coll = collection(db, "categories");
      let q;

      const prevCursor = pageSnapshotsRef.current[pageToFetch - 1];
      if (pageToFetch === 1 || !prevCursor) {
        try {
          q = query(coll, orderBy("createdAt", "desc"), limit(PAGE_SIZE));
        } catch {
          q = query(coll, limit(PAGE_SIZE));
        }
      } else {
        try {
          q = query(coll, orderBy("createdAt", "desc"), startAfter(prevCursor), limit(PAGE_SIZE));
        } catch {
          q = query(coll, startAfter(prevCursor), limit(PAGE_SIZE));
        }
      }

      let snap;
      try {
        snap = await getDocs(q);
      } catch (queryErr) {
        console.warn("Ordered query fallback:", queryErr);
        snap = await getDocs(query(coll, limit(PAGE_SIZE)));
      }

      const items: Category[] = [];
      snap.forEach((d) => {
        const data = d.data();
        items.push({
          id: d.id,
          name: data.name || "Untitled Category",
          description: data.description || "—",
          status: data.status || "Active",
          createdAt: data.createdAt || new Date().toISOString(),
        });
      });

      setCategories(items);

      if (snap.docs.length > 0) {
        const lastVisible = snap.docs[snap.docs.length - 1];
        pageSnapshotsRef.current[pageToFetch] = lastVisible;
      }
    } catch (err: unknown) {
      console.error("Error loading categories:", err);
      const msg = err instanceof Error ? err.message : "Failed to load categories";
      setToast({ type: "error", message: msg });
    } finally {
      setLoading(false);
    }
  }, []);

  // Initial load once on mount
  useEffect(() => {
    fetchTotalCount();
    fetchPage(1);
  }, [fetchTotalCount, fetchPage]);

  const handlePageChange = (newPage: number) => {
    if (newPage < 1 || newPage > Math.max(1, Math.ceil(totalCount / PAGE_SIZE))) return;
    setCurrentPage(newPage);
    fetchPage(newPage);
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!categoryName.trim()) {
      setModalError("Please enter a category name");
      return;
    }

    setSaving(true);
    setModalError("");
    try {
      const createdAt = new Date().toISOString();
      const newCategoryData = {
        name: categoryName.trim(),
        status: "Active",
        createdAt,
      };

      const docRef = await addDoc(collection(db, "categories"), newCategoryData);

      // Instantly add new item to local list without full refetch
      const newCategoryItem: Category = {
        id: docRef.id,
        ...newCategoryData,
      };
      setCategories((prev) => [newCategoryItem, ...prev]);
      setTotalCount((prev) => prev + 1);

      setCategoryName("");
      setIsAddModalOpen(false);
      setToast({ type: "success", message: `Category "${newCategoryData.name}" added successfully!` });
    } catch (err: unknown) {
      console.error("Error saving category:", err);
      const msg = err instanceof Error ? err.message : "Failed to save category";
      setModalError(msg);
      setToast({ type: "error", message: msg });
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateCategory = async (id: string) => {
    if (!editName.trim()) return;
    setSaving(true);
    try {
      await updateDoc(doc(db, "categories", id), {
        name: editName.trim(),
        updatedAt: new Date().toISOString(),
      });
      // Instantly update in local state without full refetch
      setCategories((prev) =>
        prev.map((cat) => (cat.id === id ? { ...cat, name: editName.trim() } : cat))
      );
      setEditingCategory(null);
      setEditName("");
      setToast({ type: "success", message: "Category updated successfully!" });
    } catch (err: unknown) {
      console.error("Error updating category:", err);
      const msg = err instanceof Error ? err.message : "Failed to update category";
      setToast({ type: "error", message: msg });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCategory = async (id: string, name: string) => {
    if (!confirm(`Are you sure you want to delete "${name}"?`)) return;
    try {
      await deleteDoc(doc(db, "categories", id));
      // Instantly remove from local state without full refetch
      setCategories((prev) => prev.filter((cat) => cat.id !== id));
      setTotalCount((prev) => Math.max(0, prev - 1));
      setToast({ type: "success", message: `Category "${name}" deleted.` });
    } catch (err: unknown) {
      console.error("Error deleting category:", err);
      const msg = err instanceof Error ? err.message : "Failed to delete category";
      setToast({ type: "error", message: msg });
    }
  };

  const displayedCategories = categories.filter((cat) =>
    cat.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    cat.id.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  return (
    <div className="flex-1 flex flex-col min-h-0 md:h-[calc(100vh-3rem)] md:overflow-hidden bg-[#f3f5f8] text-[#0f172a] select-none">
      {/* Top Header Bar matching Supabase Studio */}
      <div className="border-b border-[#96410f] bg-[#b85418] text-white px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs text-white/80 mb-0.5">
            <span>Product Manager</span>
            <span className="text-white/50">/</span>
            <span className="font-medium text-white">Categories</span>
            <span className="rounded-[3px] border border-[#d67a42] bg-[#9e4510] px-1.5 py-0.2 text-[10px] font-mono font-medium text-white">
              {totalCount} Total
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-lg font-medium text-white tracking-tight">Categories</h1>
            <span className="rounded-[3px] border border-[#d67a42] bg-[#9e4510] px-2 py-0.5 text-[11px] font-mono font-medium text-white">
              {totalCount} {totalCount === 1 ? "category" : "categories"}
            </span>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              pageSnapshotsRef.current = {};
              fetchTotalCount();
              fetchPage(currentPage);
              setToast({ type: "info", message: "Refreshed categories from server" });
            }}
            title="Refresh from Firebase"
            className="flex items-center gap-1.5 rounded-[3px] border border-[#de8a52] bg-[#cb6b2c] hover:bg-[#b85d22] px-3 py-1.5 text-xs font-medium text-white transition-colors cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-white ${loading ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>

          <button
            onClick={() => {
              setCategoryName("");
              setModalError("");
              setIsAddModalOpen(true);
            }}
            className="flex items-center gap-1.5 rounded-[3px] border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-3.5 py-1.5 text-xs font-medium text-white transition-colors cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Category</span>
          </button>
        </div>
      </div>

      {/* Table Toolbar matching Image 2 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#cbd5e1] px-4 py-2 bg-[#f8fafc] text-xs">
        <div className="flex items-center gap-2 flex-1 max-w-sm">
          <div className="relative w-full">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#64748b]" />
            <input
              type="text"
              placeholder="Filter categories by name or ID..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-[3px] border border-[#cbd5e1] bg-white pl-8 pr-3 py-1.5 text-xs text-[#0f172a] placeholder:text-[#64748b] focus:border-[#0284c7] focus:outline-hidden"
            />
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs text-[#475569] font-mono">
          <span>Limit: <strong className="text-[#0f172a] font-medium">{PAGE_SIZE} / page</strong></span>
          <span className="text-[#cbd5e1]">|</span>
          <span>Total Count: <strong className="text-[#0e6b4c] font-medium">{totalCount}</strong></span>
        </div>
      </div>

      {/* Categories Data Table */}
      <div className="flex-1 md:overflow-auto p-3 sm:p-4 bg-[#949da8]">
        {loading ? (
          <div className="flex flex-col items-center justify-center h-64 gap-3 text-[#475569] rounded-[3px] border border-[#cbd5e1] bg-white">
            <RefreshCw className="h-6 w-6 animate-spin text-[#15803d]" />
            <span className="text-xs">Loading categories from Firestore...</span>
          </div>
        ) : displayedCategories.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-72 text-center p-6 rounded-[3px] border border-[#cbd5e1] bg-white">
            <div className="flex h-12 w-12 items-center justify-center rounded-[3px] bg-[#ddf7ec] text-[#0e6b4c] mb-3 border border-[#99d8b5]">
              <FolderTree className="h-6 w-6" />
            </div>
            <h3 className="text-sm font-medium text-[#0f172a]">No categories found</h3>
            <p className="text-xs text-[#475569] max-w-xs mt-1">
              {searchQuery ? "No categories match your search filter." : "Click 'Add Category' above to create your first category."}
            </p>
            {!searchQuery && (
              <button
                onClick={() => setIsAddModalOpen(true)}
                className="mt-4 flex items-center gap-1.5 rounded-[3px] border border-[#14532d] bg-[#15803d] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#166534] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add First Category</span>
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Mobile Card-Based Category List */}
            <div className="md:hidden space-y-2.5">
              {displayedCategories.map((cat) => (
                <div
                  key={cat.id}
                  className="rounded-[3px] border border-[#cbd5e1] bg-white p-3.5 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      {editingCategory?.id === cat.id ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            className="flex-1 rounded-[3px] border border-[#0284c7] bg-[#ecf8f1] px-2.5 py-1 text-xs font-sans text-[#0f172a] focus:outline-hidden"
                            autoFocus
                          />
                          <button
                            onClick={() => handleUpdateCategory(cat.id)}
                            className="rounded-[3px] p-1.5 border border-[#14532d] bg-[#15803d] text-white hover:bg-[#166534] cursor-pointer"
                            title="Save"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => setEditingCategory(null)}
                            className="rounded-[3px] p-1.5 border border-[#cbd5e1] bg-white text-[#1e293b] hover:bg-[#f1f5f9] cursor-pointer"
                            title="Cancel"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <div className="flex h-8 w-8 items-center justify-center rounded-[3px] bg-[#ddf7ec] text-[#0e6b4c] border border-[#99d8b5] shrink-0">
                            <FolderTree className="h-4 w-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-[#0f172a] truncate">{cat.name}</div>
                            <div className="text-[10px] font-mono text-[#64748b]">
                              {cat.createdAt ? new Date(cat.createdAt).toLocaleDateString() : "—"}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-[3px] text-[10px] font-medium bg-[#ddf7ec] text-[#0e6b4c] border border-[#99d8b5] shrink-0">
                      {cat.status || "Active"}
                    </span>
                  </div>

                  {editingCategory?.id !== cat.id && (
                    <div className="flex items-center justify-end gap-1.5 pt-1 border-t border-[#e2e8f0]">
                      <button
                        onClick={() => {
                          setEditingCategory(cat);
                          setEditName(cat.name);
                        }}
                        className="rounded-[3px] border border-[#cbd5e1] bg-white px-2.5 py-1 text-[11px] font-medium text-[#1e293b] hover:bg-[#f1f5f9] cursor-pointer inline-flex items-center gap-1"
                      >
                        <Edit3 className="h-3 w-3" />
                        <span>Edit</span>
                      </button>
                      <button
                        onClick={() => handleDeleteCategory(cat.id, cat.name)}
                        className="rounded-[3px] border border-[#e2b4b4] bg-[#f6dfe1] p-1.5 text-[#8b1e2b] hover:bg-[#f0cdd0] cursor-pointer"
                        title="Delete category"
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
                  <th className="w-10 px-3 py-2 text-center border-r border-[#6eb8e1] font-medium">
                    <input type="checkbox" className="rounded-[3px] border-[#60acd6] accent-[#15803d] cursor-pointer" />
                  </th>
                  <th className="px-3.5 py-2 font-mono text-[11px] font-medium border-r border-[#6eb8e1] uppercase tracking-wider text-[#0f172a]">
                    id <span className="text-[10px] text-[#334155] font-sans lowercase">uuid</span>
                  </th>
                  <th className="px-3.5 py-2 font-mono text-[11px] font-medium border-r border-[#6eb8e1] uppercase tracking-wider text-[#0f172a]">
                    category_name <span className="text-[10px] text-[#334155] font-sans lowercase">string</span>
                  </th>
                  <th className="px-3.5 py-2 font-mono text-[11px] font-medium border-r border-[#6eb8e1] uppercase tracking-wider text-[#0f172a]">
                    status <span className="text-[10px] text-[#334155] font-sans lowercase">text</span>
                  </th>
                  <th className="px-3.5 py-2 font-mono text-[11px] font-medium border-r border-[#6eb8e1] uppercase tracking-wider text-[#0f172a]">
                    created_at <span className="text-[10px] text-[#334155] font-sans lowercase">timestamp</span>
                  </th>
                  <th className="px-3.5 py-2 font-mono text-[11px] font-medium text-right uppercase tracking-wider text-[#0f172a]">
                    actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#d8e3ec] font-mono text-[11px] text-[#0f172a]">
                {displayedCategories.map((cat, idx) => (
                  <tr key={cat.id} className={`${idx % 2 === 0 ? "bg-white" : "bg-[#eef7fc]"} hover:bg-[#dff1fb] transition-colors`}>
                    <td className="px-3 py-2 text-center border-r border-[#e2e8f0]">
                      <input type="checkbox" className="rounded-[3px] border-[#cbd5e1] accent-[#15803d] cursor-pointer" />
                    </td>

                    {/* ID */}
                    <td className="px-3.5 py-2 border-r border-[#e2e8f0] text-[#64748b] font-mono text-[10px]">
                      {cat.id.length > 14 ? `${cat.id.slice(0, 14)}...` : cat.id}
                    </td>

                    {/* Name (Inline editable) */}
                    <td className="px-3.5 py-2 border-r border-[#e2e8f0] font-sans font-medium text-[#0f172a]">
                      {editingCategory?.id === cat.id ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            className="rounded-[3px] border border-[#0284c7] bg-[#ecf8f1] px-2 py-0.5 text-xs font-sans text-[#0f172a] focus:outline-hidden"
                            autoFocus
                          />
                          <button
                            onClick={() => handleUpdateCategory(cat.id)}
                            className="rounded-[3px] p-1 border border-[#14532d] bg-[#15803d] text-white hover:bg-[#166534] cursor-pointer"
                            title="Save"
                          >
                            <Check className="h-3 w-3" />
                          </button>
                          <button
                            onClick={() => setEditingCategory(null)}
                            className="rounded-[3px] p-1 border border-[#cbd5e1] bg-white text-[#1e293b] hover:bg-[#f1f5f9] cursor-pointer"
                            title="Cancel"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <FolderTree className="h-3.5 w-3.5 text-[#0e6b4c] shrink-0" />
                          <span>{cat.name}</span>
                        </div>
                      )}
                    </td>

                    {/* Status */}
                    <td className="px-3.5 py-2 border-r border-[#e2e8f0]">
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded-[3px] text-[10px] font-sans font-medium bg-[#ddf7ec] text-[#0e6b4c] border border-[#99d8b5]">
                        {cat.status || "Active"}
                      </span>
                    </td>

                    {/* Created At */}
                    <td className="px-3.5 py-2 border-r border-[#e2e8f0] text-[#475569] text-[10px]">
                      {cat.createdAt ? new Date(cat.createdAt).toLocaleDateString() : "—"}
                    </td>

                    {/* Actions */}
                    <td className="px-3.5 py-2 text-right">
                      <div className="flex items-center justify-end gap-1 font-sans">
                        <button
                          onClick={() => {
                            setEditingCategory(cat);
                            setEditName(cat.name);
                          }}
                          className="rounded-[3px] p-1 text-[#157444] hover:bg-[#ddf7ec] transition-colors cursor-pointer"
                          title="Edit name"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => handleDeleteCategory(cat.id, cat.name)}
                          className="rounded-[3px] p-1 text-[#8b1e2b] hover:bg-[#f6dfe1] transition-colors cursor-pointer"
                          title="Delete category"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </>
        )}
      </div>

      {/* Pagination Footer matching Image 2 */}
      <div className="border-t border-[#cbd5e1] px-4 py-2 bg-[#f8fafc] flex flex-wrap items-center justify-between gap-2 text-xs text-[#475569] font-mono">
        <div className="flex items-center gap-3">
          <span>Page {currentPage} of {totalPages}</span>
          <span className="text-[#cbd5e1]">|</span>
          <span>{PAGE_SIZE} rows / page</span>
          <span className="text-[#cbd5e1]">|</span>
          <span className="text-[#0e6b4c] font-medium">{totalCount} total records</span>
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
          
          <span className="px-2 py-1 text-xs font-mono font-medium text-[#0f172a]">
            {currentPage} / {totalPages}
          </span>

          <button
            onClick={() => handlePageChange(currentPage + 1)}
            disabled={currentPage >= totalPages || loading}
            className="flex items-center gap-1 rounded-[3px] border border-[#cbd5e1] bg-white px-2.5 py-1 text-xs font-medium text-[#1e293b] hover:bg-[#f1f5f9] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <span>Next</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Add Category Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0f172a]/45 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div 
            className="w-full max-w-md rounded-[3px] border border-[#cbd5e1] bg-white shadow-2xl overflow-hidden text-[#0f172a]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#96410f] px-5 py-3 bg-[#b85418] text-white">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-[3px] bg-[#9e4510] text-white border border-[#d67a42]">
                  <FolderTree className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-medium text-white">Add New Category</h3>
                  <p className="text-xs text-white/85">Save merchandise taxonomy to Firebase</p>
                </div>
              </div>
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="rounded-[3px] p-1.5 text-white/85 hover:bg-[#9e4510] hover:text-white transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleAddCategory} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#991b1b] mb-1.5">
                  Category Name <span className="text-[#8b1e2b]">*</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. Edible Oils, Dairy Products, Beverages"
                  value={categoryName}
                  onChange={(e) => setCategoryName(e.target.value)}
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
                  disabled={saving || !categoryName.trim()}
                  className="flex items-center gap-1.5 rounded-[3px] border border-[#14532d] bg-[#15803d] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#166534] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {saving ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Check className="h-3.5 w-3.5" />
                  )}
                  <span>{saving ? "Saving..." : "Save Category"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Floating Supabase Toast Notification */}
      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
