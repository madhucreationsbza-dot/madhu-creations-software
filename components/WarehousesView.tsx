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
  Warehouse, 
  Plus, 
  Search, 
  Trash2, 
  Edit3, 
  RefreshCw, 
  X, 
  Check, 
  ChevronLeft, 
  ChevronRight, 
  Phone, 
  MapPin, 
  Boxes 
} from "lucide-react";

export interface WarehouseItem {
  id: string;
  name: string;
  mobile: string;
  address: string;
  status?: string;
  createdAt?: string;
}

const PAGE_SIZE = 24;

export default function WarehousesView() {
  const [warehouses, setWarehouses] = useState<WarehouseItem[]>([]);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>("");

  // Toast Notification State
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Add Warehouse Modal State
  const [isAddModalOpen, setIsAddModalOpen] = useState<boolean>(false);
  const [warehouseName, setWarehouseName] = useState<string>("");
  const [mobileNumber, setMobileNumber] = useState<string>("");
  const [address, setAddress] = useState<string>("");
  const [saving, setSaving] = useState<boolean>(false);
  const [modalError, setModalError] = useState<string>("");

  // Edit State
  const [editingWarehouse, setEditingWarehouse] = useState<WarehouseItem | null>(null);
  const [editName, setEditName] = useState<string>("");
  const [editMobile, setEditMobile] = useState<string>("");
  const [editAddress, setEditAddress] = useState<string>("");

  // Pagination Cursors stored in ref
  const pageSnapshotsRef = useRef<{ [page: number]: DocumentSnapshot }>({});

  // Fetch Total Count using getCountFromServer (no document reads)
  const fetchTotalCount = useCallback(async () => {
    try {
      const coll = collection(db, "warehouses");
      const snapshot = await getCountFromServer(coll);
      setTotalCount(snapshot.data().count);
    } catch (err) {
      console.warn("Server count fallback for warehouses:", err);
      try {
        const snap = await getDocs(collection(db, "warehouses"));
        setTotalCount(snap.size);
      } catch (fallbackErr) {
        console.error("Fallback count failed:", fallbackErr);
      }
    }
  }, []);

  // Fetch Page of Warehouses (Limit 24)
  const fetchPage = useCallback(async (pageToFetch: number) => {
    setLoading(true);
    try {
      const coll = collection(db, "warehouses");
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

      const items: WarehouseItem[] = [];
      snap.forEach((d) => {
        const data = d.data();
        items.push({
          id: d.id,
          name: data.name || "Unnamed Warehouse",
          mobile: data.mobile || "—",
          address: data.address || "—",
          status: data.status || "Active",
          createdAt: data.createdAt || new Date().toISOString(),
        });
      });

      setWarehouses(items);

      if (snap.docs.length > 0) {
        pageSnapshotsRef.current[pageToFetch] = snap.docs[snap.docs.length - 1];
      }
    } catch (err: unknown) {
      console.error("Error loading warehouses:", err);
      const msg = err instanceof Error ? err.message : "Failed to load warehouses";
      setToast({ type: "error", message: msg });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchTotalCount();
    fetchPage(1);
  }, [fetchTotalCount, fetchPage]);

  const handlePageChange = (newPage: number) => {
    if (newPage < 1 || newPage > Math.max(1, Math.ceil(totalCount / PAGE_SIZE))) return;
    setCurrentPage(newPage);
    fetchPage(newPage);
  };

  const handleAddWarehouse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!warehouseName.trim()) {
      setModalError("Please enter a warehouse name");
      return;
    }

    setSaving(true);
    setModalError("");
    try {
      const createdAt = new Date().toISOString();
      const newWarehouseData = {
        name: warehouseName.trim(),
        mobile: mobileNumber.trim() || "—",
        address: address.trim() || "—",
        status: "Active",
        createdAt,
      };

      const docRef = await addDoc(collection(db, "warehouses"), newWarehouseData);

      // Instant optimistic update without full refetch
      const newItem: WarehouseItem = {
        id: docRef.id,
        ...newWarehouseData,
      };
      setWarehouses((prev) => [newItem, ...prev]);
      setTotalCount((prev) => prev + 1);

      setWarehouseName("");
      setMobileNumber("");
      setAddress("");
      setIsAddModalOpen(false);
      setToast({ type: "success", message: `Warehouse "${newWarehouseData.name}" added successfully!` });
    } catch (err: unknown) {
      console.error("Error adding warehouse:", err);
      const msg = err instanceof Error ? err.message : "Failed to add warehouse";
      setModalError(msg);
      setToast({ type: "error", message: msg });
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateWarehouse = async (id: string) => {
    if (!editName.trim()) return;
    setSaving(true);
    try {
      await updateDoc(doc(db, "warehouses", id), {
        name: editName.trim(),
        mobile: editMobile.trim() || "—",
        address: editAddress.trim() || "—",
        updatedAt: new Date().toISOString(),
      });

      setWarehouses((prev) =>
        prev.map((w) =>
          w.id === id
            ? { ...w, name: editName.trim(), mobile: editMobile.trim(), address: editAddress.trim() }
            : w
        )
      );
      setToast({ type: "success", message: `Warehouse "${editName.trim()}" updated successfully!` });
      setEditingWarehouse(null);
    } catch (err: unknown) {
      console.error("Error updating warehouse:", err);
      const msg = err instanceof Error ? err.message : "Failed to update warehouse";
      setToast({ type: "error", message: msg });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteWarehouse = async (id: string, name: string) => {
    if (!confirm(`Are you sure you want to delete warehouse "${name}"?`)) return;
    try {
      await deleteDoc(doc(db, "warehouses", id));
      setWarehouses((prev) => prev.filter((w) => w.id !== id));
      setTotalCount((prev) => Math.max(0, prev - 1));
      setToast({ type: "success", message: `Warehouse "${name}" deleted successfully!` });
    } catch (err: unknown) {
      console.error("Error deleting warehouse:", err);
      const msg = err instanceof Error ? err.message : "Failed to delete warehouse";
      setToast({ type: "error", message: msg });
    }
  };

  const displayedWarehouses = warehouses.filter((w) =>
    w.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    w.mobile.toLowerCase().includes(searchQuery.toLowerCase()) ||
    w.address.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  return (
    <div className="flex-1 flex flex-col min-h-0 md:h-[calc(100vh-3rem)] md:overflow-hidden bg-[#f3f5f8] text-[#0f172a] select-none">
      {/* Top Header Bar */}
      <div className="border-b border-[#96410f] bg-[#b85418] text-white px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-white/85 mb-0.5">
            <span>Inventory & Locations</span>
            <span className="text-white/50">/</span>
            <span className="font-medium text-white">Warehouses</span>
            <span className="rounded-[3px] border border-[#d67a42] bg-[#9e4510] px-1.5 py-0.2 text-[10px] font-mono font-medium text-white">
              {totalCount} Total
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-base sm:text-lg font-medium text-white tracking-tight">Central Warehouses & Godowns</h1>
            <span className="rounded-[3px] border border-[#d67a42] bg-[#9e4510] px-2 py-0.5 text-[11px] font-mono font-medium text-white">
              {totalCount} {totalCount === 1 ? "warehouse" : "warehouses"}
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
              setToast({ type: "info", message: "Refreshed warehouses from server" });
            }}
            title="Refresh from Firebase"
            className="flex items-center gap-1.5 rounded-[3px] border border-[#cbd5e1] bg-white hover:bg-[#f1f5f9] px-3 py-1.5 text-xs font-medium text-[#1e293b] transition-colors cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[#1e293b] ${loading ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>

          <button
            onClick={() => {
              setWarehouseName("");
              setMobileNumber("");
              setAddress("");
              setModalError("");
              setIsAddModalOpen(true);
            }}
            className="flex items-center gap-1.5 rounded-[3px] border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-3.5 py-1.5 text-xs font-medium text-white transition-colors cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Warehouse</span>
          </button>
        </div>
      </div>

      {/* Table Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#cbd5e1] px-4 py-2 bg-[#f8fafc] text-xs">
        <div className="flex items-center gap-2 flex-1 max-w-sm">
          <div className="relative w-full">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#64748b]" />
            <input
              type="text"
              placeholder="Search warehouses by name, phone or address..."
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

      {/* Warehouses Data Table */}
      <div className="flex-1 min-h-0 md:overflow-auto bg-[#949da8] md:p-2.5">
        {loading ? (
          <div className="flex flex-col items-center justify-center h-64 gap-3 text-[#475569] bg-white rounded-[3px] border border-[#cbd5e1]">
            <RefreshCw className="h-6 w-6 animate-spin text-[#0284c7]" />
            <span className="text-xs font-medium">Loading warehouses from Firestore...</span>
          </div>
        ) : displayedWarehouses.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-72 text-center p-6 bg-white rounded-[3px] border border-[#cbd5e1]">
            <div className="flex h-12 w-12 items-center justify-center rounded-[3px] bg-[#e6e8fa] text-[#312e81] mb-3 border border-[#c4c8f0]">
              <Warehouse className="h-6 w-6" />
            </div>
            <h3 className="text-sm font-medium text-[#0f172a]">No warehouses found</h3>
            <p className="text-xs text-[#475569] max-w-xs mt-1">
              {searchQuery ? "No warehouses match your search filter." : "Click 'Add Warehouse' above to configure your first godown or storage location."}
            </p>
            {!searchQuery && (
              <button
                onClick={() => setIsAddModalOpen(true)}
                className="mt-4 flex items-center gap-1.5 rounded-[3px] border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-3.5 py-1.5 text-xs font-medium text-white cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add First Warehouse</span>
              </button>
            )}
          </div>
        ) : (
          <>
          {/* Mobile Card View */}
          <div className="md:hidden p-3 space-y-2.5 bg-[#f3f5f8]">
            {displayedWarehouses.map((w) => (
              <div key={w.id} className="rounded-[3px] border border-[#cbd5e1] bg-white p-3.5 space-y-2.5">
                {editingWarehouse?.id === w.id ? (
                  <div className="space-y-2">
                    <input
                      type="text"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      placeholder="Warehouse name"
                      className="rounded-[3px] border border-[#0284c7] bg-white px-2.5 py-1.5 text-xs text-[#0f172a] focus:outline-hidden w-full"
                      autoFocus
                    />
                    <input
                      type="text"
                      value={editMobile}
                      onChange={(e) => setEditMobile(e.target.value)}
                      placeholder="Mobile number"
                      className="rounded-[3px] border border-[#0284c7] bg-white px-2.5 py-1.5 text-xs text-[#0f172a] focus:outline-hidden w-full"
                    />
                    <input
                      type="text"
                      value={editAddress}
                      onChange={(e) => setEditAddress(e.target.value)}
                      placeholder="Address"
                      className="rounded-[3px] border border-[#0284c7] bg-white px-2.5 py-1.5 text-xs text-[#0f172a] focus:outline-hidden w-full"
                    />
                    <div className="flex items-center justify-end gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => handleUpdateWarehouse(w.id)}
                        className="inline-flex items-center gap-1 rounded-[3px] border border-[#14532d] bg-[#15803d] hover:bg-[#166534] text-white px-3 py-1.5 text-xs font-medium cursor-pointer"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>Save</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingWarehouse(null)}
                        className="inline-flex items-center gap-1 rounded-[3px] border border-[#cbd5e1] bg-white hover:bg-[#f1f5f9] text-[#1e293b] px-3 py-1.5 text-xs font-medium cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                        <span>Cancel</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <Boxes className="h-4 w-4 text-[#312e81] shrink-0" />
                          <p className="text-sm font-medium text-[#0f172a] truncate">{w.name}</p>
                        </div>
                        <div className="mt-1 space-y-0.5 text-xs text-[#475569]">
                          <div className="flex items-center gap-1.5 font-mono">
                            <Phone className="h-3 w-3 text-[#64748b] shrink-0" />
                            <span>{w.mobile}</span>
                          </div>
                          <div className="flex items-center gap-1.5 text-[#475569]">
                            <MapPin className="h-3 w-3 text-[#64748b] shrink-0" />
                            <span className="truncate">{w.address}</span>
                          </div>
                        </div>
                      </div>
                      <span className="inline-flex items-center px-2 py-0.5 rounded-[3px] text-[10px] font-medium bg-[#ddf7ec] text-[#0e6b4c] border border-[#99d8b5] shrink-0">
                        {w.status || "Active"}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e2e8f0]">
                      <span className="text-[10px] font-mono text-[#64748b]">
                        {w.createdAt ? new Date(w.createdAt).toLocaleDateString() : "—"}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingWarehouse(w);
                            setEditName(w.name);
                            setEditMobile(w.mobile);
                            setEditAddress(w.address);
                          }}
                          className="inline-flex items-center gap-1 rounded-[3px] border border-[#cbd5e1] bg-white hover:bg-[#f1f5f9] px-2.5 py-1 text-xs font-medium text-[#1e293b] cursor-pointer"
                        >
                          <Edit3 className="h-3 w-3" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteWarehouse(w.id, w.name)}
                          className="inline-flex items-center gap-1 rounded-[3px] border border-[#e2b4b4] bg-[#f6dfe1] hover:bg-[#f0cdd0] px-2.5 py-1 text-xs font-medium text-[#8b1e2b] cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>Delete</span>
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>

          <table className="hidden md:table w-full text-left text-xs border-collapse bg-white border border-[#cbd5e1]">
            <thead className="sticky top-0 bg-[#83c7ed] border-b border-[#60acd6] text-[#0f172a] font-medium z-10">
              <tr>
                <th className="w-10 px-3 py-2 text-center border-r border-[#6eb8e1]">
                  <input type="checkbox" className="rounded-[3px] border-[#60acd6] text-[#15803d] cursor-pointer" />
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] font-medium border-r border-[#6eb8e1] uppercase tracking-wider">
                  id <span className="text-[10px] text-[#1e4963] font-sans lowercase">uuid</span>
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] font-medium border-r border-[#6eb8e1] uppercase tracking-wider">
                  warehouse_name <span className="text-[10px] text-[#1e4963] font-sans lowercase">string</span>
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] font-medium border-r border-[#6eb8e1] uppercase tracking-wider">
                  mobile_number <span className="text-[10px] text-[#1e4963] font-sans lowercase">phone</span>
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] font-medium border-r border-[#6eb8e1] uppercase tracking-wider">
                  address <span className="text-[10px] text-[#1e4963] font-sans lowercase">location</span>
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] font-medium border-r border-[#6eb8e1] uppercase tracking-wider">
                  status <span className="text-[10px] text-[#1e4963] font-sans lowercase">text</span>
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] font-medium border-r border-[#6eb8e1] uppercase tracking-wider">
                  created_at <span className="text-[10px] text-[#1e4963] font-sans lowercase">timestamp</span>
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] font-medium text-right uppercase tracking-wider">
                  actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#d8e3ec] font-mono text-[11px] text-[#0f172a]">
              {displayedWarehouses.map((w, idx) => (
                <tr key={w.id} className={`${idx % 2 === 0 ? "bg-white" : "bg-[#eef7fc]"} hover:bg-[#dff1fb] transition-colors`}>
                  <td className="px-3 py-2 text-center border-r border-[#e2e8f0]">
                    <input type="checkbox" className="rounded-[3px] border-[#cbd5e1] text-[#15803d] cursor-pointer" />
                  </td>

                  {/* ID */}
                  <td className="px-3.5 py-2 border-r border-[#e2e8f0] text-[#64748b] font-mono text-[10px]">
                    {w.id.length > 14 ? `${w.id.slice(0, 14)}...` : w.id}
                  </td>

                  {/* Warehouse Name */}
                  <td className="px-3.5 py-2 border-r border-[#e2e8f0] font-sans font-medium text-[#0f172a]">
                    {editingWarehouse?.id === w.id ? (
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="rounded-[3px] border border-[#0284c7] bg-white px-2 py-0.5 text-xs font-sans text-[#0f172a] focus:outline-hidden w-full"
                        autoFocus
                      />
                    ) : (
                      <div className="flex items-center gap-2">
                        <Boxes className="h-3.5 w-3.5 text-[#312e81] shrink-0" />
                        <span className="font-medium text-[#0f172a]">{w.name}</span>
                      </div>
                    )}
                  </td>

                  {/* Mobile Number */}
                  <td className="px-3.5 py-2 border-r border-[#e2e8f0] font-sans text-[#1e293b]">
                    {editingWarehouse?.id === w.id ? (
                      <input
                        type="text"
                        value={editMobile}
                        onChange={(e) => setEditMobile(e.target.value)}
                        className="rounded-[3px] border border-[#0284c7] bg-white px-2 py-0.5 text-xs font-sans text-[#0f172a] focus:outline-hidden w-full"
                      />
                    ) : (
                      <div className="flex items-center gap-1.5 text-[#475569]">
                        <Phone className="h-3 w-3 text-[#64748b] shrink-0" />
                        <span>{w.mobile}</span>
                      </div>
                    )}
                  </td>

                  {/* Address */}
                  <td className="px-3.5 py-2 border-r border-[#e2e8f0] font-sans text-[#475569] max-w-xs truncate">
                    {editingWarehouse?.id === w.id ? (
                      <input
                        type="text"
                        value={editAddress}
                        onChange={(e) => setEditAddress(e.target.value)}
                        className="rounded-[3px] border border-[#0284c7] bg-white px-2 py-0.5 text-xs font-sans text-[#0f172a] focus:outline-hidden w-full"
                      />
                    ) : (
                      <div className="flex items-center gap-1.5 truncate" title={w.address}>
                        <MapPin className="h-3 w-3 text-[#64748b] shrink-0" />
                        <span className="truncate">{w.address}</span>
                      </div>
                    )}
                  </td>

                  {/* Status */}
                  <td className="px-3.5 py-2 border-r border-[#e2e8f0]">
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded-[3px] text-[10px] font-sans font-medium bg-[#ddf7ec] text-[#0e6b4c] border border-[#99d8b5]">
                      {w.status || "Active"}
                    </span>
                  </td>

                  {/* Created At */}
                  <td className="px-3.5 py-2 border-r border-[#e2e8f0] text-[#64748b] text-[10px]">
                    {w.createdAt ? new Date(w.createdAt).toLocaleDateString() : "—"}
                  </td>

                  {/* Actions */}
                  <td className="px-3.5 py-2 text-right">
                    <div className="flex items-center justify-end gap-1 font-sans">
                      {editingWarehouse?.id === w.id ? (
                        <>
                          <button
                            onClick={() => handleUpdateWarehouse(w.id)}
                            className="rounded-[3px] p-1 border border-[#14532d] bg-[#15803d] text-white hover:bg-[#166534] cursor-pointer"
                            title="Save changes"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => setEditingWarehouse(null)}
                            className="rounded-[3px] p-1 border border-[#cbd5e1] bg-white text-[#1e293b] hover:bg-[#f1f5f9] cursor-pointer"
                            title="Cancel"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            onClick={() => {
                              setEditingWarehouse(w);
                              setEditName(w.name);
                              setEditMobile(w.mobile);
                              setEditAddress(w.address);
                            }}
                            className="rounded-[3px] p-1 text-[#475569] hover:text-[#0f172a] hover:bg-[#eef7fc] transition-colors cursor-pointer"
                            title="Edit warehouse"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => handleDeleteWarehouse(w.id, w.name)}
                            className="rounded-[3px] p-1 text-[#8b1e2b] hover:bg-[#f6dfe1] transition-colors cursor-pointer"
                            title="Delete warehouse"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </>
        )}
      </div>

      {/* Pagination Footer */}
      <div className="border-t border-[#cbd5e1] px-4 py-2 bg-[#f8fafc] flex flex-wrap items-center justify-between gap-2 text-xs text-[#475569] font-mono">
        <div className="flex items-center gap-3">
          <span>Page {currentPage} of {totalPages}</span>
          <span className="text-[#cbd5e1]">|</span>
          <span>{PAGE_SIZE} rows / page</span>
          <span className="text-[#cbd5e1]">|</span>
          <span className="text-[#0e6b4c] font-medium">{totalCount} total warehouses</span>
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

      {/* Add Warehouse Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div 
            className="w-full max-w-md rounded-[3px] border border-[#cbd5e1] bg-white shadow-xl overflow-hidden text-[#0f172a]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#96410f] px-5 py-3 bg-[#b85418] text-white">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-[3px] border border-[#d67a42] bg-[#9e4510] text-white">
                  <Warehouse className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-medium text-white">Add New Warehouse</h3>
                  <p className="text-xs text-white/85">Add bulk godown or fulfillment depot</p>
                </div>
              </div>
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="rounded-[3px] p-1 text-white/85 hover:bg-[#9e4510] hover:text-white transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleAddWarehouse} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#991b1b] mb-1.5">
                  Warehouse Name <span className="text-[#8b1e2b]">*</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. Central Godown, Warehouse Hub A, Shamshabad Hub"
                  value={warehouseName}
                  onChange={(e) => setWarehouseName(e.target.value)}
                  className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-2 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden focus:ring-1 focus:ring-[#0284c7]"
                  autoFocus
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#991b1b] mb-1.5">
                  Mobile Number
                </label>
                <input
                  type="tel"
                  placeholder="e.g. +91 91234 56789"
                  value={mobileNumber}
                  onChange={(e) => setMobileNumber(e.target.value)}
                  className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-2 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden focus:ring-1 focus:ring-[#0284c7]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#991b1b] mb-1.5">
                  Address
                </label>
                <textarea
                  placeholder="e.g. Survey 84, Industrial Area, Hyderabad - 500077"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  rows={3}
                  className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-2 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden focus:ring-1 focus:ring-[#0284c7]"
                />
              </div>

              {modalError && (
                <div className="rounded-[3px] border border-[#e2b4b4] bg-[#f6dfe1] px-3 py-2 text-xs text-[#8b1e2b]">
                  {modalError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#e2e8f0]">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="rounded-[3px] border border-[#cbd5e1] bg-white hover:bg-[#f1f5f9] px-3.5 py-1.5 text-xs font-medium text-[#1e293b] transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || !warehouseName.trim()}
                  className="flex items-center gap-1.5 rounded-[3px] border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-4 py-1.5 text-xs font-medium text-white disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {saving ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Check className="h-3.5 w-3.5" />
                  )}
                  <span>{saving ? "Saving..." : "Save Warehouse"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Floating Supabase Toast */}
      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
