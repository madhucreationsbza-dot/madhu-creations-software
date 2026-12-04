"use client";

import { useState, useEffect, useCallback, useRef } from "react";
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
import CustomerBulkUploadModal from "@/components/CustomerBulkUploadModal";
import CustomerFormModal from "@/components/CustomerFormModal";
import { useAuth } from "@/components/AuthContext";
import {
  Users,
  Plus,
  Search,
  Trash2,
  Edit3,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  Phone,
  MapPin,
  CreditCard,
  Tag,
  FileSpreadsheet,
} from "lucide-react";

export interface CustomerItem {
  id: string;
  // Left side fields from screenshot
  customerCode: string;
  customerName: string;
  hasBirthDate?: boolean;
  birthDate?: string;
  hasAnniversary?: boolean;
  anniversary?: string;
  city: string;
  cardNo?: string;
  validity?: string;
  mobile: string;
  address?: string;
  entryDate?: string;
  pin?: string;
  email?: string;
  tin?: string;
  branch: string;
  ledger?: string;
  stopCredit?: boolean;
  opCreditBalance?: number;
  creditDays?: number;
  creditLimit?: number;

  // Right side fields from screenshot
  group?: string;
  classification?: string;
  landLine?: string;
  billCycle?: number;
  opSales?: number;
  remarks?: string;
  gstNo?: string;
  placeOfSupply?: string;
  discountPercent?: number;
  applyDiscountOnNonDisc?: boolean;

  // Bottom flags from screenshot
  inactive?: boolean;
  blockTSMS?: boolean;
  blockPSMS?: boolean;
  blockWA?: boolean;
  dontFollowup?: boolean;

  createdAt?: string;
  updatedAt?: string;
}

const PAGE_SIZE = 24;

export default function CustomersView() {
  const { canEdit } = useAuth();
  const isEditable = canEdit("/customers");
  const [customers, setCustomers] = useState<CustomerItem[]>([]);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [filterStatus, setFilterStatus] = useState<"all" | "active" | "inactive" | "credit_blocked">("all");

  // Dynamic store branch options from Firestore
  const [storeOptions, setStoreOptions] = useState<string[]>(["MADHU CREATIONS"]);

  // Toast notification state
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Full Screen Modal state
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [isBulkModalOpen, setIsBulkModalOpen] = useState<boolean>(false);
  const [modalMode, setModalMode] = useState<"add" | "edit">("add");
  const [editingCustomer, setEditingCustomer] = useState<CustomerItem | null>(null);


  // Pagination Cursors stored in ref
  const pageSnapshotsRef = useRef<{ [page: number]: DocumentSnapshot }>({});

  // Fetch branches/stores from Firestore to populate Branch dropdown
  useEffect(() => {
    async function loadStores() {
      try {
        const snap = await getDocs(collection(db, "stores"));
        const names: string[] = [];
        snap.forEach((d) => {
          const sName = d.data().name;
          if (sName && !names.includes(sName)) names.push(sName);
        });
        if (names.length > 0) {
          setStoreOptions((prev) => Array.from(new Set(["MADHU CREATIONS", ...names])));
        }
      } catch (err) {
        console.warn("Could not load stores for branches:", err);
      }
    }
    loadStores();
  }, []);

  // Fetch Total Count using getCountFromServer (Firebase Server Count)
  const fetchTotalCount = useCallback(async () => {
    try {
      const coll = collection(db, "customers");
      const snapshot = await getCountFromServer(coll);
      setTotalCount(snapshot.data().count);
    } catch (err) {
      console.warn("Server count fallback for customers:", err);
      try {
        const snap = await getDocs(collection(db, "customers"));
        setTotalCount(snap.size);
      } catch (fallbackErr) {
        console.error("Fallback customer count failed:", fallbackErr);
      }
    }
  }, []);

  // Fetch Page of Customers (Limit 24)
  const fetchPage = useCallback(async (pageToFetch: number) => {
    setLoading(true);
    try {
      const coll = collection(db, "customers");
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
        console.warn("Ordered customer query fallback:", queryErr);
        snap = await getDocs(query(coll, limit(PAGE_SIZE)));
      }

      const items: CustomerItem[] = [];
      snap.forEach((d) => {
        const data = d.data();
        items.push({
          id: d.id,
          customerCode: data.customerCode || "—",
          customerName: data.customerName || "Unnamed Customer",
          hasBirthDate: !!data.hasBirthDate,
          birthDate: data.birthDate || "",
          hasAnniversary: !!data.hasAnniversary,
          anniversary: data.anniversary || "",
          city: data.city || "VIJAYAWADA",
          cardNo: data.cardNo || "",
          validity: data.validity || "2500-01-01",
          mobile: data.mobile || "—",
          address: data.address || "",
          entryDate: data.entryDate || "",
          pin: data.pin || "",
          email: data.email || "",
          tin: data.tin || "",
          branch: data.branch || "MADHU CREATIONS",
          ledger: data.ledger || "SUNDRY DEBTORS",
          stopCredit: !!data.stopCredit,
          opCreditBalance: Number(data.opCreditBalance) || 0,
          creditDays: Number(data.creditDays) || 0,
          creditLimit: Number(data.creditLimit) || 0,
          group: data.group || "General Retail",
          classification: data.classification || "Regular",
          landLine: data.landLine || "",
          billCycle: Number(data.billCycle) || 1,
          opSales: Number(data.opSales) || 0,
          remarks: data.remarks || "",
          gstNo: data.gstNo || "",
          placeOfSupply: data.placeOfSupply || "37-Andhra Pradesh",
          discountPercent: Number(data.discountPercent) || 0,
          applyDiscountOnNonDisc: !!data.applyDiscountOnNonDisc,
          inactive: !!data.inactive,
          blockTSMS: !!data.blockTSMS,
          blockPSMS: !!data.blockPSMS,
          blockWA: !!data.blockWA,
          dontFollowup: !!data.dontFollowup,
          createdAt: data.createdAt || "",
          updatedAt: data.updatedAt || "",
        });
      });

      setCustomers(items);

      if (snap.docs.length > 0) {
        pageSnapshotsRef.current[pageToFetch] = snap.docs[snap.docs.length - 1];
      }
    } catch (err: unknown) {
      console.error("Error loading customers:", err);
      const msg = err instanceof Error ? err.message : "Failed to load customers";
      setToast({ type: "error", message: msg });
    } finally {
      setLoading(false);
    }
  }, []);

  // Initial load
  useEffect(() => {
    fetchTotalCount();
    fetchPage(1);
  }, [fetchTotalCount, fetchPage]);

  // Handle Page Change
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  const handlePageChange = (newPage: number) => {
    if (newPage < 1 || newPage > totalPages) return;
    setCurrentPage(newPage);
    fetchPage(newPage);
  };

  // Open Add Modal
  const handleOpenAddModal = () => {
    setModalMode("add");
    setEditingCustomer(null);
    setIsModalOpen(true);
  };

  // Open Edit Modal
  const handleOpenEditModal = (c: CustomerItem) => {
    setModalMode("edit");
    setEditingCustomer(c);
    setIsModalOpen(true);
  };

  const handleCustomerSaved = (saved: CustomerItem, mode: "add" | "edit") => {
    if (mode === "add") {
      setCustomers((prev) => [saved, ...prev]);
      setTotalCount((prev) => prev + 1);
      setToast({
        type: "success",
        message: `Customer "${saved.customerName}" (${saved.customerCode}) created successfully!`,
      });
    } else {
      setCustomers((prev) => prev.map((c) => (c.id === saved.id ? saved : c)));
      setToast({
        type: "success",
        message: `Customer "${saved.customerName}" updated successfully!`,
      });
    }
  };

  // Delete Customer
  const handleDeleteCustomer = async (id: string, name: string) => {
    if (!confirm(`Are you sure you want to delete customer "${name}"? This action cannot be undone.`)) {
      return;
    }
    try {
      await deleteDoc(doc(db, "customers", id));
      setCustomers((prev) => prev.filter((c) => c.id !== id));
      setTotalCount((prev) => Math.max(0, prev - 1));
      setToast({ type: "success", message: `Customer "${name}" deleted successfully` });
    } catch (err: unknown) {
      console.error("Error deleting customer:", err);
      const msg = err instanceof Error ? err.message : "Failed to delete customer";
      setToast({ type: "error", message: msg });
    }
  };

  // Filtered displayed customers
  const displayedCustomers = customers.filter((c) => {
    const q = searchQuery.toLowerCase().trim();
    const matchesSearch = 
      !q ||
      c.customerName.toLowerCase().includes(q) ||
      c.customerCode.toLowerCase().includes(q) ||
      c.mobile.toLowerCase().includes(q) ||
      c.city.toLowerCase().includes(q) ||
      (c.cardNo && c.cardNo.toLowerCase().includes(q)) ||
      (c.gstNo && c.gstNo.toLowerCase().includes(q));

    if (!matchesSearch) return false;

    if (filterStatus === "active") return !c.inactive;
    if (filterStatus === "inactive") return !!c.inactive;
    if (filterStatus === "credit_blocked") return !!c.stopCredit;

    return true;
  });

  return (
    <div className="flex-1 flex flex-col min-h-0 md:h-full md:overflow-hidden bg-white select-none">
      {/* Top Header Bar matching ProductsView */}
      <div className="border-b border-zinc-200 bg-white px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-zinc-500 mb-1">
            <span>Customer Manager</span>
            <span className="text-zinc-300">/</span>
            <span className="font-semibold text-zinc-800">Customers</span>
            <span className="rounded border border-emerald-500/30 bg-emerald-50 px-1.5 py-0.2 text-[10px] font-mono font-medium text-emerald-700">
              {totalCount} Total
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-lg font-bold text-zinc-900 tracking-tight">Customers Directory</h1>
            <span className="rounded-full bg-zinc-100 border border-zinc-200 px-2 py-0.5 text-[11px] font-mono font-semibold text-zinc-700">
              {totalCount} {totalCount === 1 ? "customer" : "customers"}
            </span>
          </div>
          <p className="text-xs text-zinc-500 mt-0.5">
            Central repository for member accounts, loyalty card validity, credit limits, khata balances, and promotional preferences
          </p>
        </div>

        {/* Action Buttons matching ProductsView */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              pageSnapshotsRef.current = {};
              fetchTotalCount();
              fetchPage(currentPage);
              setToast({ type: "info", message: "Refreshed customers from server" });
            }}
            title="Refresh from Firebase"
            className="flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 shadow-2xs transition-colors cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-zinc-500 ${loading ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>

          {/* Bulk Upload Button matching ProductsView */}
          {isEditable && (
            <button
              onClick={() => setIsBulkModalOpen(true)}
              className="flex items-center gap-1.5 rounded-lg border border-emerald-600/30 bg-emerald-50 hover:bg-emerald-100 text-[#107548] px-3 py-1.5 text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
              title="Import customers in bulk from Excel or CSV"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Bulk Upload</span>
            </button>
          )}

          {/* Add Customer Button matching ProductsView */}
          {isEditable && (
            <button
              onClick={handleOpenAddModal}
              className="flex items-center gap-1.5 rounded-lg bg-[#107548] hover:bg-[#0e633d] px-3.5 py-1.5 text-xs font-medium text-white shadow-xs transition-colors cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Customer</span>
            </button>
          )}
        </div>
      </div>

      {/* Table Toolbar matching ProductsView */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 px-4 py-2 bg-white text-xs">
        <div className="flex items-center gap-2 flex-1 max-w-sm">
          <div className="relative w-full">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-400" />
            <input
              type="text"
              placeholder="Search by customer name, code, mobile, city, or card..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-md border border-zinc-200 bg-zinc-50/70 pl-8 pr-3 py-1.5 text-xs text-zinc-800 focus:border-emerald-500 focus:bg-white focus:outline-hidden"
            />
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs text-zinc-500 font-mono">
          <span>Limit: <strong className="text-zinc-800 font-semibold">{PAGE_SIZE} / page</strong></span>
          <span className="text-zinc-300">|</span>
          <span>Total Count: <strong className="text-emerald-700 font-semibold">{totalCount}</strong></span>
        </div>
      </div>

      {/* Customers Data Table matching ProductsView */}
      <div className="flex-1 md:overflow-auto bg-white">
        {loading ? (
          <div className="flex flex-col items-center justify-center h-64 gap-3 text-zinc-400">
            <RefreshCw className="h-6 w-6 animate-spin text-emerald-600" />
            <span className="text-xs">Loading customers from Firestore (Limit 24)...</span>
          </div>
        ) : displayedCustomers.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-72 text-center p-6">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-100 text-zinc-400 mb-3 border border-zinc-200">
              <Users className="h-6 w-6" />
            </div>
            <h3 className="text-sm font-semibold text-zinc-800">No customers found</h3>
            <p className="text-xs text-zinc-500 max-w-xs mt-1">
              {searchQuery ? "No customers match your search filter." : "Click 'Add Customer' above to create your first customer profile."}
            </p>
            {!searchQuery && (
              <button
                onClick={handleOpenAddModal}
                className="mt-4 flex items-center gap-1.5 rounded-lg bg-[#107548] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#0e633d] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add First Customer</span>
              </button>
            )}
          </div>
        ) : (
          <>
          {/* Mobile Card View */}
          <div className="md:hidden p-3 space-y-2.5 bg-zinc-50/40">
            {displayedCustomers.map((c) => (
              <div key={c.id} className="rounded-xl border border-zinc-200 bg-white p-3.5 shadow-2xs space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="h-9 w-9 rounded-full bg-zinc-100 border border-zinc-200 flex items-center justify-center text-zinc-700 font-bold text-xs uppercase shrink-0">
                      {c.customerName ? c.customerName.charAt(0) : <Users className="h-4 w-4 text-zinc-400" />}
                    </div>
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => handleOpenEditModal(c)}
                        className="text-sm font-semibold text-zinc-900 hover:text-emerald-700 truncate block text-left cursor-pointer"
                      >
                        {c.customerName}
                      </button>
                      <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[10px] font-mono">
                        {c.customerCode && (
                          <span className="rounded bg-zinc-100 px-1.5 py-0.2 border border-zinc-200 text-zinc-700 font-semibold">
                            {c.customerCode}
                          </span>
                        )}
                        {c.cardNo && (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold bg-emerald-50 border border-emerald-200/60 px-1.5 py-0.2 rounded">
                            <CreditCard className="h-2.5 w-2.5" />
                            {c.cardNo}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    {c.inactive ? (
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-zinc-100 text-zinc-600 border border-zinc-200">
                        Inactive
                      </span>
                    ) : (
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200/60">
                        Active
                      </span>
                    )}
                    {c.stopCredit && (
                      <span className="rounded bg-rose-50 text-rose-700 border border-rose-200 px-1 text-[9px] font-semibold">
                        STOP CREDIT
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-zinc-100">
                  <div>
                    <span className="text-[10px] text-zinc-400 block">Contact & Location</span>
                    <p className="font-mono text-zinc-800">{c.mobile || "—"}</p>
                    <p className="text-[11px] text-zinc-500 truncate">{c.city || "—"} • {c.branch}</p>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] text-zinc-400 block">Credit Balance / Limit</span>
                    <p className="font-mono font-bold text-emerald-700">₹{(c.opCreditBalance || 0).toFixed(2)}</p>
                    <p className="font-mono text-[10px] text-zinc-500">Limit: ₹{(c.creditLimit || 0).toLocaleString("en-IN")}</p>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-100">
                  <span className="inline-flex items-center gap-1 rounded bg-zinc-100 text-zinc-700 px-1.5 py-0.5 text-[10px] font-medium">
                    <Tag className="h-2.5 w-2.5 text-zinc-400" />
                    {c.group || "General Retail"}
                  </span>
                  {isEditable ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleOpenEditModal(c)}
                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 cursor-pointer"
                      >
                        <Edit3 className="h-3 w-3" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteCustomer(c.id, c.customerName)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                        <span>Delete</span>
                      </button>
                    </div>
                  ) : (
                    <span className="text-[10px] text-zinc-400">View only</span>
                  )}
                </div>
              </div>
            ))}
          </div>

          <table className="hidden md:table w-full min-w-[1050px] text-left text-xs border-collapse">
            <thead className="sticky top-0 bg-zinc-50 border-b border-zinc-200 text-zinc-500 font-medium whitespace-nowrap z-10">
              <tr>
                <th className="w-10 px-3 py-2 text-center border-r border-zinc-200/60">
                  <input type="checkbox" className="rounded border-zinc-300 text-emerald-600 cursor-pointer" />
                </th>
                <th className="w-12 px-2 py-2 text-center border-r border-zinc-200/60">
                  media
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] border-r border-zinc-200/60 uppercase tracking-wider text-zinc-600">
                  customer_name <span className="text-[10px] text-zinc-400 font-sans lowercase">string</span>
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] border-r border-zinc-200/60 uppercase tracking-wider text-zinc-600">
                  mobile <span className="text-[10px] text-zinc-400 font-sans lowercase">phone</span>
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] border-r border-zinc-200/60 uppercase tracking-wider text-zinc-600">
                  city <span className="text-[10px] text-zinc-400 font-sans lowercase">text</span>
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] border-r border-zinc-200/60 uppercase tracking-wider text-zinc-600">
                  branch <span className="text-[10px] text-zinc-400 font-sans lowercase">text</span>
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] border-r border-zinc-200/60 uppercase tracking-wider text-zinc-600">
                  credit_balance <span className="text-[10px] text-zinc-400 font-sans lowercase">inr</span>
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] border-r border-zinc-200/60 uppercase tracking-wider text-zinc-600">
                  credit_limit <span className="text-[10px] text-zinc-400 font-sans lowercase">inr</span>
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] border-r border-zinc-200/60 uppercase tracking-wider text-zinc-600">
                  group <span className="text-[10px] text-zinc-400 font-sans lowercase">text</span>
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] border-r border-zinc-200/60 uppercase tracking-wider text-zinc-600">
                  status <span className="text-[10px] text-zinc-400 font-sans lowercase">text</span>
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] text-right uppercase tracking-wider text-zinc-600">
                  actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 font-mono text-[11px] text-zinc-700">
              {displayedCustomers.map((c) => (
                <tr key={c.id} className="hover:bg-zinc-50/80 transition-colors">
                  <td className="px-3 py-2 text-center border-r border-zinc-200/60">
                    <input type="checkbox" className="rounded border-zinc-300 text-emerald-600 cursor-pointer" />
                  </td>

                  {/* Card Avatar / Icon Slot */}
                  <td className="px-2 py-1.5 border-r border-zinc-200/60 text-center">
                    <div className="h-8 w-8 rounded bg-zinc-100 border border-zinc-200 mx-auto flex items-center justify-center text-zinc-600 font-bold font-sans text-xs uppercase shadow-2xs">
                      {c.customerName ? c.customerName.charAt(0) : <Users className="h-4 w-4 text-zinc-400" />}
                    </div>
                  </td>

                  {/* Customer Name, Code & Card */}
                  <td className="px-3.5 py-2 border-r border-zinc-200/60 font-sans font-medium text-zinc-900">
                    <div className="flex flex-col">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenEditModal(c)}
                          className="font-semibold text-zinc-900 hover:text-emerald-700 transition-colors text-left cursor-pointer"
                        >
                          {c.customerName}
                        </button>
                        {c.stopCredit && (
                          <span className="rounded bg-rose-50 text-rose-700 border border-rose-200 px-1 text-[9px] font-semibold">
                            STOP CREDIT
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[10px] font-mono">
                        {c.customerCode && (
                          <span className="rounded bg-zinc-100 px-1.5 py-0.2 border border-zinc-200 text-zinc-700 font-semibold">
                            {c.customerCode}
                          </span>
                        )}
                        {c.cardNo && (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold bg-emerald-50 border border-emerald-200/60 px-1.5 py-0.2 rounded tracking-wider">
                            <CreditCard className="h-2.5 w-2.5" />
                            <span>{c.cardNo}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </td>

                  {/* Mobile */}
                  <td className="px-3.5 py-2 border-r border-zinc-200/60 font-mono text-zinc-700">
                    <span className="flex items-center gap-1">
                      <Phone className="h-3 w-3 text-zinc-400" />
                      <span>{c.mobile || "—"}</span>
                    </span>
                  </td>

                  {/* City */}
                  <td className="px-3.5 py-2 border-r border-zinc-200/60 font-sans text-zinc-700">
                    <span className="inline-flex items-center gap-1 rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-700">
                      <MapPin className="h-3 w-3 text-zinc-400" />
                      <span>{c.city || "—"}</span>
                    </span>
                  </td>

                  {/* Branch */}
                  <td className="px-3.5 py-2 border-r border-zinc-200/60 font-sans text-zinc-700 text-[11px]">
                    <span className="truncate max-w-[130px] block" title={c.branch}>
                      {c.branch}
                    </span>
                  </td>

                  {/* Credit Balance */}
                  <td className="px-3.5 py-2 border-r border-zinc-200/60 font-mono text-zinc-900">
                    <span className="font-semibold text-emerald-700">
                      ₹{(c.opCreditBalance || 0).toFixed(2)}
                    </span>
                  </td>

                  {/* Credit Limit */}
                  <td className="px-3.5 py-2 border-r border-zinc-200/60 font-mono text-zinc-600">
                    ₹{(c.creditLimit || 0).toLocaleString("en-IN")}
                  </td>

                  {/* Group */}
                  <td className="px-3.5 py-2 border-r border-zinc-200/60 font-sans">
                    <span className="inline-flex items-center gap-1 rounded bg-zinc-100 text-zinc-700 px-1.5 py-0.5 text-[10px] font-medium">
                      <Tag className="h-2.5 w-2.5 text-zinc-400" />
                      <span>{c.group || "General Retail"}</span>
                    </span>
                  </td>

                  {/* Status */}
                  <td className="px-3.5 py-2 border-r border-zinc-200/60">
                    {c.inactive ? (
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-sans font-medium bg-zinc-100 text-zinc-600 border border-zinc-200">
                        Inactive
                      </span>
                    ) : (
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-sans font-medium bg-emerald-50 text-emerald-700 border border-emerald-200/60">
                        Active
                      </span>
                    )}
                  </td>

                  {/* Actions */}
                  <td className="px-3.5 py-2 text-right">
                    {isEditable ? (
                      <div className="flex items-center justify-end gap-1 font-sans">
                        <button
                          onClick={() => handleOpenEditModal(c)}
                          className="rounded p-1 text-zinc-400 hover:text-emerald-700 hover:bg-emerald-50 transition-colors cursor-pointer"
                          title="Edit customer details"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => handleDeleteCustomer(c.id, c.customerName)}
                          className="rounded p-1 text-zinc-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                          title="Delete customer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <span className="text-[10px] font-sans text-zinc-400">View only</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </>
        )}
      </div>

      {/* Pagination Footer matching ProductsView */}
      <div className="border-t border-zinc-200 px-4 py-2 bg-zinc-50 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 font-mono">
        <div className="flex items-center gap-3">
          <span>Page {currentPage} of {totalPages}</span>
          <span className="text-zinc-300">|</span>
          <span>{PAGE_SIZE} rows / page</span>
          <span className="text-zinc-300">|</span>
          <span className="text-emerald-700 font-semibold">{totalCount} total customers</span>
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
          
          <span className="px-2 py-1 text-xs font-mono font-medium text-zinc-800">
            {currentPage} / {totalPages}
          </span>

          <button
            onClick={() => handlePageChange(currentPage + 1)}
            disabled={currentPage >= totalPages || loading}
            className="flex items-center gap-1 rounded border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <span>Next</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* FULL SCREEN MODAL: ADD / EDIT CUSTOMER */}
      <CustomerFormModal
        isOpen={isModalOpen}
        mode={modalMode}
        initialCustomer={editingCustomer}
        existingCustomers={customers}
        storeOptions={storeOptions}
        onClose={() => setIsModalOpen(false)}
        onSaved={handleCustomerSaved}
        onError={(msg) => setToast({ type: "error", message: msg })}
      />

      {/* Customer Bulk Upload Modal */}
      <CustomerBulkUploadModal
        isOpen={isBulkModalOpen}
        onClose={() => setIsBulkModalOpen(false)}
        onUploadSuccess={(importedCount) => {
          pageSnapshotsRef.current = {};
          fetchTotalCount();
          fetchPage(1);
          setToast({
            type: "success",
            message: `Successfully imported ${importedCount} customers!`,
          });
        }}
      />

      {/* Floating Supabase Toast */}
      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
