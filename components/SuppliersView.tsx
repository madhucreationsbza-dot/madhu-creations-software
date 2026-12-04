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
  Building2,
  Check,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Mail,
  MapPin,
  Percent,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";

interface SupplierItem {
  id: string;
  name: string;
  mobile: string;
  email: string;
  address: string;
  isThirdParty: boolean;
  commissionPercentage: number;
  status?: string;
  createdAt?: string;
}

const PAGE_SIZE = 24;

export default function SuppliersView() {
  const { canEdit } = useAuth();
  const isEditable = canEdit("/suppliers");

  const [suppliers, setSuppliers] = useState<SupplierItem[]>([]);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Add / Edit Supplier Modal State
  const [isFormModalOpen, setIsFormModalOpen] = useState<boolean>(false);
  const [editingSupplier, setEditingSupplier] = useState<SupplierItem | null>(null);
  const [supplierName, setSupplierName] = useState<string>("");
  const [mobile, setMobile] = useState<string>("");
  const [email, setEmail] = useState<string>("");
  const [address, setAddress] = useState<string>("");
  const [isThirdParty, setIsThirdParty] = useState<boolean>(false);
  const [commissionPercentage, setCommissionPercentage] = useState<string>("");
  const [saving, setSaving] = useState<boolean>(false);
  const [modalError, setModalError] = useState<string>("");

  // Delete Confirmation Modal State
  const [deletingSupplier, setDeletingSupplier] = useState<SupplierItem | null>(null);
  const [deleting, setDeleting] = useState<boolean>(false);

  // Cursor map for Firestore limit(24) + startAfter pagination
  const pageSnapshotsRef = useRef<Record<number, DocumentSnapshot>>({});

  const fetchTotalCount = useCallback(async (): Promise<number> => {
    try {
      const coll = collection(db, "suppliers");
      const snapshot = await getCountFromServer(coll);
      const count = snapshot.data().count;
      setTotalCount(count);
      return count;
    } catch (err) {
      console.warn("Server count fallback for suppliers:", err);
      try {
        const snap = await getDocs(collection(db, "suppliers"));
        setTotalCount(snap.size);
        return snap.size;
      } catch (fallbackErr) {
        console.error("Fallback count failed:", fallbackErr);
        return 0;
      }
    }
  }, []);

  const fetchPage = useCallback(async (pageToFetch: number) => {
    const coll = collection(db, "suppliers");

    const buildQuery = (cursor?: DocumentSnapshot, ordered = true) => {
      if (ordered) {
        return cursor
          ? query(coll, orderBy("createdAt", "desc"), startAfter(cursor), limit(PAGE_SIZE))
          : query(coll, orderBy("createdAt", "desc"), limit(PAGE_SIZE));
      }
      return cursor
        ? query(coll, startAfter(cursor), limit(PAGE_SIZE))
        : query(coll, limit(PAGE_SIZE));
    };

    const runQuery = async (cursor?: DocumentSnapshot) => {
      try {
        return await getDocs(buildQuery(cursor, true));
      } catch (queryErr) {
        console.warn("Ordered query fallback for suppliers:", queryErr);
        return await getDocs(buildQuery(cursor, false));
      }
    };

    // Ensure intermediate cursors exist when jumping straight to a later page
    if (pageToFetch > 1 && !pageSnapshotsRef.current[pageToFetch - 1]) {
      let startStep = 1;
      for (let p = pageToFetch - 1; p >= 2; p--) {
        if (pageSnapshotsRef.current[p - 1]) {
          startStep = p;
          break;
        }
      }
      for (let step = startStep; step < pageToFetch; step++) {
        const stepCursor = step === 1 ? undefined : pageSnapshotsRef.current[step - 1];
        const stepSnap = await runQuery(stepCursor);
        if (stepSnap.docs.length > 0) {
          pageSnapshotsRef.current[step] = stepSnap.docs[stepSnap.docs.length - 1];
        } else {
          break;
        }
      }
    }

    const prevCursor = pageToFetch === 1 ? undefined : pageSnapshotsRef.current[pageToFetch - 1];
    const snap = await runQuery(prevCursor);

    const items: SupplierItem[] = snap.docs.map((d) => {
      const data = d.data();
      const thirdPartyFlag = Boolean(data.isThirdParty);
      const rawCommission = Number(data.commissionPercentage ?? 0);
      return {
        id: d.id,
        name: String(data.name || "Unnamed Supplier"),
        mobile: String(data.mobile || ""),
        email: String(data.email || ""),
        address: String(data.address || ""),
        isThirdParty: thirdPartyFlag,
        commissionPercentage:
          thirdPartyFlag && Number.isFinite(rawCommission) ? rawCommission : 0,
        status: String(data.status || "Active"),
        createdAt: String(data.createdAt || ""),
      };
    });

    setSuppliers(items);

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
          const msg = err instanceof Error ? err.message : "Failed to load suppliers";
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
      const nextTotal = await fetchTotalCount();
      const maxPages = Math.max(1, Math.ceil(nextTotal / PAGE_SIZE));
      const targetPage = Math.min(currentPage, maxPages);
      setCurrentPage(targetPage);
      await fetchPage(targetPage);
      setToast({ type: "info", message: "Refreshed suppliers from Firestore" });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to refresh suppliers";
      setToast({ type: "error", message: msg });
    } finally {
      setLoading(false);
    }
  };

  const handlePageChange = async (newPage: number) => {
    const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
    if (newPage < 1 || newPage > totalPages || newPage === currentPage) return;
    setCurrentPage(newPage);
    setLoading(true);
    try {
      await fetchPage(newPage);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to load suppliers page";
      setToast({ type: "error", message: msg });
    } finally {
      setLoading(false);
    }
  };

  const openAddModal = () => {
    setEditingSupplier(null);
    setSupplierName("");
    setMobile("");
    setEmail("");
    setAddress("");
    setIsThirdParty(false);
    setCommissionPercentage("");
    setModalError("");
    setIsFormModalOpen(true);
  };

  const openEditModal = (supplier: SupplierItem) => {
    setEditingSupplier(supplier);
    setSupplierName(supplier.name);
    setMobile(supplier.mobile);
    setEmail(supplier.email);
    setAddress(supplier.address);
    setIsThirdParty(supplier.isThirdParty);
    setCommissionPercentage(
      supplier.isThirdParty ? String(supplier.commissionPercentage) : ""
    );
    setModalError("");
    setIsFormModalOpen(true);
  };

  const closeFormModal = () => {
    if (saving) return;
    setIsFormModalOpen(false);
    setEditingSupplier(null);
    setModalError("");
  };

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isEditable) return;

    const trimmedName = supplierName.trim();
    const trimmedMobile = mobile.trim();
    const trimmedEmail = email.trim();
    const trimmedAddress = address.trim();

    if (!trimmedName) {
      setModalError("Please enter the supplier name.");
      return;
    }
    if (!trimmedMobile) {
      setModalError("Please enter the supplier mobile number.");
      return;
    }

    let parsedCommission = 0;
    if (isThirdParty) {
      if (!commissionPercentage.trim()) {
        setModalError("Please enter the commission percentage for a third-party supplier.");
        return;
      }
      parsedCommission = Number(commissionPercentage);
      if (!Number.isFinite(parsedCommission) || parsedCommission < 0 || parsedCommission > 100) {
        setModalError("Commission percentage must be between 0 and 100.");
        return;
      }
    }

    setSaving(true);
    setModalError("");
    try {
      if (editingSupplier) {
        const updatedAt = new Date().toISOString();
        const updates = {
          name: trimmedName,
          mobile: trimmedMobile,
          email: trimmedEmail,
          address: trimmedAddress,
          isThirdParty,
          commissionPercentage: isThirdParty ? parsedCommission : 0,
          updatedAt,
        };
        await updateDoc(doc(db, "suppliers", editingSupplier.id), updates);
        setSuppliers((prev) =>
          prev.map((s) => (s.id === editingSupplier.id ? { ...s, ...updates } : s))
        );
        setIsFormModalOpen(false);
        setEditingSupplier(null);
        setToast({ type: "success", message: `Supplier "${trimmedName}" updated!` });
      } else {
        const createdAt = new Date().toISOString();
        const payload = {
          name: trimmedName,
          mobile: trimmedMobile,
          email: trimmedEmail,
          address: trimmedAddress,
          isThirdParty,
          commissionPercentage: isThirdParty ? parsedCommission : 0,
          status: "Active",
          createdAt,
        };
        await addDoc(collection(db, "suppliers"), payload);

        pageSnapshotsRef.current = {};
        setCurrentPage(1);
        await Promise.all([fetchTotalCount(), fetchPage(1)]);

        setIsFormModalOpen(false);
        setToast({ type: "success", message: `Supplier "${trimmedName}" added!` });
      }
    } catch (err: unknown) {
      console.error("Error saving supplier:", err);
      const msg = err instanceof Error ? err.message : "Failed to save supplier";
      setModalError(msg);
      setToast({ type: "error", message: msg });
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingSupplier || !isEditable) return;
    setDeleting(true);
    try {
      const deletedName = deletingSupplier.name;
      await deleteDoc(doc(db, "suppliers", deletingSupplier.id));
      setDeletingSupplier(null);

      pageSnapshotsRef.current = {};
      const nextTotal = await fetchTotalCount();
      const maxPages = Math.max(1, Math.ceil(nextTotal / PAGE_SIZE));
      const targetPage = Math.min(currentPage, maxPages);
      setCurrentPage(targetPage);
      await fetchPage(targetPage);

      setToast({ type: "success", message: `Supplier "${deletedName}" deleted.` });
    } catch (err: unknown) {
      console.error("Error deleting supplier:", err);
      const msg = err instanceof Error ? err.message : "Failed to delete supplier";
      setToast({ type: "error", message: msg });
    } finally {
      setDeleting(false);
    }
  };

  const qLower = searchQuery.trim().toLowerCase();
  const displayedSuppliers = !qLower
    ? suppliers
    : suppliers.filter(
        (s) =>
          s.name.toLowerCase().includes(qLower) ||
          s.mobile.toLowerCase().includes(qLower) ||
          s.email.toLowerCase().includes(qLower) ||
          s.address.toLowerCase().includes(qLower)
      );

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  // Build compact numbered page buttons around currentPage
  const visiblePageNumbers = (() => {
    const pages: number[] = [];
    const maxButtons = 5;
    let start = Math.max(1, currentPage - 2);
    const end = Math.min(totalPages, start + maxButtons - 1);
    start = Math.max(1, end - maxButtons + 1);
    for (let p = start; p <= end; p++) {
      pages.push(p);
    }
    return pages;
  })();

  return (
    <div className="flex-1 flex flex-col min-h-0 md:h-[calc(100vh-3rem)] md:overflow-hidden bg-white select-none font-sans">
      {/* Top Header */}
      <div className="border-b border-zinc-200 bg-white px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-zinc-500 mb-1">
            <span>Purchase Manager</span>
            <span className="text-zinc-300">/</span>
            <span className="font-semibold text-zinc-800">Suppliers</span>
            <span className="rounded border border-emerald-500/30 bg-emerald-50 px-1.5 py-0.2 text-[10px] font-mono font-medium text-emerald-700">
              {totalCount} Total
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-lg font-bold text-zinc-900 tracking-tight">Suppliers</h1>
            <span className="rounded-full bg-zinc-100 border border-zinc-200 px-2 py-0.5 text-[11px] font-mono font-semibold text-zinc-700">
              {totalCount} {totalCount === 1 ? "supplier" : "suppliers"}
            </span>
          </div>
          <p className="text-xs text-zinc-500 mt-0.5">
            Manage vendors, contact details, third-party status, and commission percentages
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleRefresh()}
            title="Refresh from Firebase"
            className="flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 shadow-2xs transition-colors cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-zinc-500 ${loading ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>

          {isEditable && (
            <button
              type="button"
              onClick={openAddModal}
              className="flex items-center gap-1.5 rounded-lg bg-[#107548] hover:bg-[#0e633d] px-3.5 py-1.5 text-xs font-medium text-white shadow-xs transition-colors cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Supplier</span>
            </button>
          )}
        </div>
      </div>

      {/* Table Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 px-4 py-2 bg-white text-xs">
        <div className="flex items-center gap-2 flex-1 min-w-[220px] max-w-sm">
          <div className="relative w-full">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-400" />
            <input
              type="text"
              placeholder="Filter current page by name, mobile, email, address..."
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

      {/* Suppliers Data Table */}
      <div className="flex-1 md:overflow-auto bg-white">
        {loading ? (
          <div className="flex flex-col items-center justify-center h-64 gap-3 text-zinc-400">
            <RefreshCw className="h-6 w-6 animate-spin text-emerald-600" />
            <span className="text-xs">Loading suppliers from Firestore...</span>
          </div>
        ) : displayedSuppliers.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-72 text-center p-6">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-100 text-zinc-400 mb-3 border border-zinc-200">
              <Building2 className="h-6 w-6" />
            </div>
            <h3 className="text-sm font-semibold text-zinc-800">No suppliers found</h3>
            <p className="text-xs text-zinc-500 max-w-xs mt-1">
              {searchQuery
                ? "No suppliers on this page match your filter."
                : "Click 'Add Supplier' above to add your first supplier."}
            </p>
            {!searchQuery && isEditable && (
              <button
                type="button"
                onClick={openAddModal}
                className="mt-4 flex items-center gap-1.5 rounded-lg bg-[#107548] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#0e633d] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add First Supplier</span>
              </button>
            )}
          </div>
        ) : (
          <>
          {/* Mobile Card View */}
          <div className="md:hidden p-3 space-y-2.5 bg-zinc-50/40">
            {displayedSuppliers.map((supplier, idx) => (
              <div key={supplier.id} className="rounded-xl border border-zinc-200 bg-white p-3.5 shadow-2xs space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-mono text-zinc-400">
                        #{(currentPage - 1) * PAGE_SIZE + idx + 1}
                      </span>
                      <Building2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                      <p className="text-sm font-semibold text-zinc-900 truncate">{supplier.name}</p>
                    </div>
                    <div className="mt-1 space-y-0.5 text-xs text-zinc-600">
                      <div className="flex items-center gap-1.5 font-mono">
                        <Phone className="h-3 w-3 text-zinc-400 shrink-0" />
                        <span>{supplier.mobile || "No mobile"}</span>
                      </div>
                      {supplier.email && (
                        <div className="flex items-center gap-1.5 truncate">
                          <Mail className="h-3 w-3 text-zinc-400 shrink-0" />
                          <span className="truncate">{supplier.email}</span>
                        </div>
                      )}
                      {supplier.address && (
                        <div className="flex items-center gap-1.5 truncate text-zinc-500">
                          <MapPin className="h-3 w-3 text-zinc-400 shrink-0" />
                          <span className="truncate">{supplier.address}</span>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    {supplier.isThirdParty ? (
                      <>
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                          3rd Party
                        </span>
                        <span className="inline-flex items-center px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200/70 font-mono text-[11px] font-semibold">
                          {supplier.commissionPercentage}% comm
                        </span>
                      </>
                    ) : (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-zinc-100 text-zinc-600 border border-zinc-200">
                        Direct
                      </span>
                    )}
                  </div>
                </div>

                {isEditable && (
                  <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-zinc-100">
                    <button
                      type="button"
                      onClick={() => openEditModal(supplier)}
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:text-[#107548] hover:border-emerald-300 cursor-pointer"
                    >
                      <Edit3 className="h-3 w-3" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingSupplier(supplier)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>Delete</span>
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>

          <table className="hidden md:table w-full text-left text-xs border-collapse">
            <thead className="sticky top-0 bg-zinc-50/95 backdrop-blur-xs border-b border-zinc-200 text-zinc-500 font-medium z-10">
              <tr>
                <th className="w-12 px-3 py-2 text-center border-r border-zinc-200/60 font-mono text-[10px]">
                  #
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] border-r border-zinc-200/60 uppercase tracking-wider text-zinc-600">
                  supplier_name
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] border-r border-zinc-200/60 uppercase tracking-wider text-zinc-600">
                  mobile_number
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] border-r border-zinc-200/60 uppercase tracking-wider text-zinc-600">
                  email
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] border-r border-zinc-200/60 uppercase tracking-wider text-zinc-600">
                  address
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] border-r border-zinc-200/60 uppercase tracking-wider text-zinc-600 text-center">
                  third_party
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] border-r border-zinc-200/60 uppercase tracking-wider text-zinc-600 text-right">
                  commission
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] text-right uppercase tracking-wider text-zinc-600">
                  actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 text-xs text-zinc-700">
              {displayedSuppliers.map((supplier, idx) => (
                <tr key={supplier.id} className="hover:bg-zinc-50/80 transition-colors">
                  <td className="px-3 py-2.5 text-center border-r border-zinc-200/60 font-mono text-[11px] text-zinc-400">
                    {(currentPage - 1) * PAGE_SIZE + idx + 1}
                  </td>

                  <td className="px-3.5 py-2.5 border-r border-zinc-200/60 font-medium text-zinc-900">
                    <div className="flex items-center gap-2">
                      <Building2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                      <span>{supplier.name}</span>
                    </div>
                  </td>

                  <td className="px-3.5 py-2.5 border-r border-zinc-200/60 font-mono text-[11px] text-zinc-700">
                    <div className="flex items-center gap-1.5">
                      <Phone className="h-3 w-3 text-zinc-400 shrink-0" />
                      <span>{supplier.mobile || "—"}</span>
                    </div>
                  </td>

                  <td className="px-3.5 py-2.5 border-r border-zinc-200/60 text-zinc-600">
                    {supplier.email ? (
                      <div className="flex items-center gap-1.5">
                        <Mail className="h-3 w-3 text-zinc-400 shrink-0" />
                        <span className="truncate max-w-[180px]">{supplier.email}</span>
                      </div>
                    ) : (
                      <span className="text-zinc-400">—</span>
                    )}
                  </td>

                  <td className="px-3.5 py-2.5 border-r border-zinc-200/60 text-zinc-600">
                    {supplier.address ? (
                      <div className="flex items-center gap-1.5">
                        <MapPin className="h-3 w-3 text-zinc-400 shrink-0" />
                        <span className="truncate max-w-[220px]" title={supplier.address}>
                          {supplier.address}
                        </span>
                      </div>
                    ) : (
                      <span className="text-zinc-400">—</span>
                    )}
                  </td>

                  <td className="px-3.5 py-2.5 border-r border-zinc-200/60 text-center">
                    {supplier.isThirdParty ? (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                        Yes
                      </span>
                    ) : (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-zinc-100 text-zinc-600 border border-zinc-200">
                        No
                      </span>
                    )}
                  </td>

                  <td className="px-3.5 py-2.5 border-r border-zinc-200/60 text-right font-mono text-[11px]">
                    {supplier.isThirdParty ? (
                      <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200/70 font-semibold">
                        {supplier.commissionPercentage}%
                      </span>
                    ) : (
                      <span className="text-zinc-400">—</span>
                    )}
                  </td>

                  <td className="px-3.5 py-2.5 text-right">
                    {isEditable && (
                      <div className="inline-flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(supplier)}
                          className="h-7 w-7 rounded-md flex items-center justify-center text-zinc-500 hover:text-[#107548] hover:bg-emerald-50 transition-colors cursor-pointer"
                          title="Edit supplier"
                          aria-label="Edit supplier"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingSupplier(supplier)}
                          className="h-7 w-7 rounded-md flex items-center justify-center text-zinc-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                          title="Delete supplier"
                          aria-label="Delete supplier"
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
          </>
        )}
      </div>

      {/* Pagination Footer (24 items per page via Firestore limit(24)) */}
      <div className="border-t border-zinc-200 px-4 py-2 bg-zinc-50 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 font-mono">
        <div className="flex items-center gap-3">
          <span>
            Page {currentPage} of {totalPages}
          </span>
          <span className="text-zinc-300">|</span>
          <span>{PAGE_SIZE} rows / page</span>
          <span className="text-zinc-300">|</span>
          <span className="text-emerald-700 font-semibold">{totalCount} total records</span>
        </div>

        <div className="flex items-center gap-1 font-sans">
          <button
            type="button"
            onClick={() => void handlePageChange(currentPage - 1)}
            disabled={currentPage <= 1 || loading}
            className="flex items-center gap-1 rounded border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            <span>Prev</span>
          </button>

          {visiblePageNumbers.map((pageNum) => (
            <button
              key={pageNum}
              type="button"
              onClick={() => void handlePageChange(pageNum)}
              disabled={loading || pageNum === currentPage}
              className={`min-w-7 rounded border px-2 py-1 text-xs font-mono font-medium transition-colors cursor-pointer ${
                pageNum === currentPage
                  ? "border-[#107548] bg-[#107548] text-white cursor-default"
                  : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
              }`}
            >
              {pageNum}
            </button>
          ))}

          <button
            type="button"
            onClick={() => void handlePageChange(currentPage + 1)}
            disabled={currentPage >= totalPages || loading}
            className="flex items-center gap-1 rounded border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <span>Next</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Add / Edit Supplier Modal */}
      {isFormModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4"
          onClick={closeFormModal}
        >
          <div
            className="w-full max-w-lg rounded-xl border border-zinc-200 bg-white shadow-2xl overflow-hidden text-zinc-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-zinc-100 px-6 py-4 bg-zinc-50/50">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-[#107548] border border-emerald-200/60">
                  <Building2 className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-zinc-900">
                    {editingSupplier ? "Edit Supplier" : "Add New Supplier"}
                  </h3>
                  <p className="text-xs text-zinc-500">
                    {editingSupplier
                      ? "Update supplier contact and third-party settings"
                      : "Enter supplier details and save to Firebase"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeFormModal}
                className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-600 transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveSupplier} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                    Supplier Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Sri Sai Textiles"
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                    autoFocus
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                    Mobile Number <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="tel"
                    placeholder="e.g. 9876543210"
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                  Email
                </label>
                <input
                  type="email"
                  placeholder="e.g. orders@supplier.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                  Address
                </label>
                <textarea
                  rows={2}
                  placeholder="Street, city, pincode..."
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500 resize-none"
                />
              </div>

              {/* Is Third Party Toggle */}
              <div className="rounded-lg border border-zinc-200 bg-zinc-50/70 p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <span className="block text-xs font-semibold text-zinc-800">
                      Is Third Party?
                    </span>
                    <span className="block text-[11px] text-zinc-500">
                      Enable commission percentage if this supplier is a third-party agent/broker
                    </span>
                  </div>

                  <div className="inline-flex rounded-lg border border-zinc-200 bg-white p-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setIsThirdParty(false);
                        setCommissionPercentage("");
                      }}
                      className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                        !isThirdParty
                          ? "bg-[#107548] text-white shadow-2xs"
                          : "text-zinc-600 hover:text-zinc-900"
                      }`}
                    >
                      No
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsThirdParty(true)}
                      className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                        isThirdParty
                          ? "bg-[#107548] text-white shadow-2xs"
                          : "text-zinc-600 hover:text-zinc-900"
                      }`}
                    >
                      Yes
                    </button>
                  </div>
                </div>

                {isThirdParty && (
                  <div className="pt-2.5 border-t border-zinc-200/80">
                    <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                      Commission Percentage (%) <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <Percent className="absolute right-3 top-2.5 h-3.5 w-3.5 text-zinc-400" />
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.01"
                        placeholder="e.g. 5 or 12.5"
                        value={commissionPercentage}
                        onChange={(e) => setCommissionPercentage(e.target.value)}
                        className="w-full rounded-lg border border-emerald-300 bg-white pl-3 pr-8 py-2 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                        required
                      />
                    </div>
                  </div>
                )}
              </div>

              {modalError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {modalError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-100">
                <button
                  type="button"
                  onClick={closeFormModal}
                  className="rounded-lg border border-zinc-200 bg-white px-3.5 py-1.5 text-xs font-medium text-zinc-600 hover:bg-zinc-50 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex items-center gap-1.5 rounded-lg bg-[#107548] px-4 py-1.5 text-xs font-medium text-white shadow-xs hover:bg-[#0d603a] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {saving ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Check className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {saving
                      ? "Saving..."
                      : editingSupplier
                      ? "Update Supplier"
                      : "Save Supplier"}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirm Delete Supplier Modal */}
      {deletingSupplier && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4"
          onClick={() => !deleting && setDeletingSupplier(null)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-zinc-200 bg-white shadow-2xl overflow-hidden text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-zinc-200 bg-rose-50/70 px-5 py-3.5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-100 text-rose-600">
                  <AlertTriangle className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-zinc-900">Delete Supplier?</h3>
                  <p className="text-[11px] text-zinc-500">{deletingSupplier.name}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !deleting && setDeletingSupplier(null)}
                className="rounded-md p-1 text-zinc-400 hover:bg-zinc-200 hover:text-zinc-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-zinc-600 leading-relaxed">
                Are you sure you want to delete supplier{" "}
                <strong className="text-zinc-900">{deletingSupplier.name}</strong>?
              </p>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-100">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setDeletingSupplier(null)}
                  className="rounded-lg border border-zinc-200 bg-white px-4 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => void handleConfirmDelete()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 px-4 py-1.5 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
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
