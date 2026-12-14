"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { 
  collection, 
  getDocs, 
  addDoc, 
  updateDoc, 
  deleteDoc, 
  doc, 
  query, 
  orderBy, 
  limit 
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import Toast, { type ToastMessage } from "@/components/Toast";
import SearchableDropdown from "@/components/SearchableDropdown";
import { 
  Inbox, 
  Plus, 
  Search, 
  RefreshCw, 
  CheckCircle2, 
  Clock, 
  Truck, 
  AlertCircle, 
  X, 
  Check, 
  Store, 
  Warehouse, 
  Layers, 
  Trash2, 
  ChevronRight,
  FileText
} from "lucide-react";

export interface StoreRequestItem {
  id: string;
  requestCode: string;
  requestingStore: string;
  sourceLocation: string;
  items: Array<{
    productId: string;
    productTitle: string;
    barcode?: string;
    quantity: number;
  }>;
  priority: "High" | "Medium" | "Normal";
  status: "Pending" | "Approved" | "Dispatched" | "Received" | "Rejected";
  notes?: string;
  createdAt: string;
  updatedAt?: string;
}

const PAGE_SIZE = 24;

export default function StoreRequestsView() {
  const [requests, setRequests] = useState<StoreRequestItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // New Request Modal State
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [requestingStore, setRequestingStore] = useState<string>("MADHU CREATIONS");
  const [sourceLocation, setSourceLocation] = useState<string>("Central Warehouse");
  const [priority, setPriority] = useState<"High" | "Medium" | "Normal">("Normal");
  const [notes, setNotes] = useState<string>("");
  const [requestItems, setRequestItems] = useState<
    Array<{ productId: string; productTitle: string; barcode?: string; quantity: number }>
  >([]);
  const [catalogProducts, setCatalogProducts] = useState<
    Array<{ id: string; title: string; sku?: string; shortcode?: string; barcode?: string }>
  >([]);
  const [savingRequest, setSavingRequest] = useState<boolean>(false);

  // Store & Warehouse Options
  const [stores, setStores] = useState<string[]>(["MADHU CREATIONS"]);
  const [sources, setSources] = useState<string[]>(["Central Warehouse"]);

  // Fetch locations
  useEffect(() => {
    async function loadLocations() {
      try {
        const storeSnap = await getDocs(collection(db, "stores"));
        if (!storeSnap.empty) {
          const sList: string[] = [];
          storeSnap.forEach((d) => sList.push(d.data().name || "Store"));
          setStores(sList);
          setRequestingStore(sList[0]);
        }

        const whSnap = await getDocs(collection(db, "warehouses"));
        if (!whSnap.empty) {
          const wList: string[] = [];
          whSnap.forEach((d) => wList.push(d.data().name || "Warehouse"));
          setSources(wList);
          setSourceLocation(wList[0]);
        }
      } catch (err) {
        console.warn("Locations fallback:", err);
      }
    }
    loadLocations();
  }, []);

  // Fetch product catalog for request item selection
  useEffect(() => {
    async function loadCatalog() {
      try {
        const snap = await getDocs(query(collection(db, "products"), limit(50)));
        const list: Array<{ id: string; title: string; sku?: string; shortcode?: string; barcode?: string }> = [];
        snap.forEach((d) => {
          const data = d.data();
          list.push({
            id: d.id,
            title: data.name || data.title || "Untitled Product",
            sku: data.sku || "",
            shortcode: data.shortcode || "",
            barcode: data.barcode || "",
          });
        });
        setCatalogProducts(list);
        if (list.length > 0) {
          setRequestItems([{ productId: list[0].id, productTitle: list[0].title, barcode: list[0].barcode, quantity: 10 }]);
        }
      } catch (err) {
        console.warn("Product load for store requests:", err);
      }
    }
    loadCatalog();
  }, []);

  // Fetch store requests from Firestore
  const fetchRequests = useCallback(async () => {
    setLoading(true);
    try {
      const snap = await getDocs(collection(db, "store_requests"));
      const list: StoreRequestItem[] = [];

      snap.forEach((d) => {
        const data = d.data();
        list.push({
          id: d.id,
          requestCode: data.requestCode || `REQ-${d.id.slice(-4).toUpperCase()}`,
          requestingStore: data.requestingStore || "MADHU CREATIONS",
          sourceLocation: data.sourceLocation || "Central Warehouse",
          items: Array.isArray(data.items) ? data.items : [],
          priority: data.priority || "Normal",
          status: data.status || "Pending",
          notes: data.notes || "",
          createdAt: data.createdAt || new Date().toISOString(),
          updatedAt: data.updatedAt || "",
        });
      });

      // If empty in database, seed demo realistic store requests so users see immediate value
      if (list.length === 0) {
        const sampleSeed: Array<Omit<StoreRequestItem, "id">> = [
          {
            requestCode: "REQ-2026-0101",
            requestingStore: "MADHU CREATIONS",
            sourceLocation: "Central Warehouse",
            items: [
              { productId: "p1", productTitle: "Formal Cotton Slim Shirt", barcode: "10048291", quantity: 25 },
              { productId: "p2", productTitle: "Denim Regular Fit Jeans", barcode: "10084723", quantity: 15 },
            ],
            priority: "High",
            status: "Pending",
            notes: "Weekend festive rush replenishment for Vijayawada showroom",
            createdAt: new Date(Date.now() - 3600000 * 4).toISOString(),
          },
          {
            requestCode: "REQ-2026-0102",
            requestingStore: "MADHU CREATIONS",
            sourceLocation: "Central Warehouse",
            items: [
              { productId: "p3", productTitle: "Linen Casual Trousers", barcode: "10099412", quantity: 30 },
            ],
            priority: "Normal",
            status: "Approved",
            notes: "Routine weekly replenishment",
            createdAt: new Date(Date.now() - 3600000 * 24).toISOString(),
          },
          {
            requestCode: "REQ-2026-0103",
            requestingStore: "Guntur Branch",
            sourceLocation: "Central Warehouse",
            items: [
              { productId: "p4", productTitle: "Polo T-Shirt Athletic Navy", barcode: "10077112", quantity: 50 },
            ],
            priority: "Medium",
            status: "Dispatched",
            notes: "In transit via dispatch van AP-16-TX-4402",
            createdAt: new Date(Date.now() - 3600000 * 48).toISOString(),
          },
        ];

        for (const seed of sampleSeed) {
          const docRef = await addDoc(collection(db, "store_requests"), seed);
          list.push({ id: docRef.id, ...seed });
        }
      }

      setRequests(list);
    } catch (err: unknown) {
      console.error("Failed to load requests:", err);
      const msg = err instanceof Error ? err.message : "Failed to load store requests";
      setToast({ type: "error", message: msg });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchRequests();
  }, [fetchRequests]);

  // Update Status in Firestore
  const handleUpdateStatus = async (
    id: string,
    newStatus: StoreRequestItem["status"]
  ) => {
    try {
      await updateDoc(doc(db, "store_requests", id), {
        status: newStatus,
        updatedAt: new Date().toISOString(),
      });
      setRequests((prev) =>
        prev.map((r) => (r.id === id ? { ...r, status: newStatus } : r))
      );
      setToast({ type: "success", message: `Request status updated to ${newStatus}` });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to update status";
      setToast({ type: "error", message: msg });
    }
  };

  // Delete Request
  const handleDeleteRequest = async (id: string, code: string) => {
    if (!confirm(`Are you sure you want to delete request ${code}?`)) return;
    try {
      await deleteDoc(doc(db, "store_requests", id));
      setRequests((prev) => prev.filter((r) => r.id !== id));
      setToast({ type: "success", message: `Request ${code} deleted` });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to delete request";
      setToast({ type: "error", message: msg });
    }
  };

  // Create Request Submit
  const handleCreateRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (requestItems.length === 0) {
      setToast({ type: "error", message: "Please add at least one item to the request" });
      return;
    }

    setSavingRequest(true);
    try {
      const requestCode = `REQ-${Date.now().toString().slice(-4)}`;
      const payload: Omit<StoreRequestItem, "id"> = {
        requestCode,
        requestingStore,
        sourceLocation,
        items: requestItems,
        priority,
        status: "Pending",
        notes: notes.trim(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      const docRef = await addDoc(collection(db, "store_requests"), payload);
      setRequests((prev) => [{ id: docRef.id, ...payload }, ...prev]);
      setToast({ type: "success", message: `Request ${requestCode} created successfully!` });
      setIsModalOpen(false);
      setNotes("");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to create store request";
      setToast({ type: "error", message: msg });
    } finally {
      setSavingRequest(false);
    }
  };

  // Filtered requests
  const filteredRequests = requests.filter((r) => {
    const q = searchQuery.toLowerCase().trim();
    const matchesSearch =
      !q ||
      r.requestCode.toLowerCase().includes(q) ||
      r.requestingStore.toLowerCase().includes(q) ||
      r.sourceLocation.toLowerCase().includes(q) ||
      r.items.some((i) => i.productTitle.toLowerCase().includes(q));

    const matchesStatus = statusFilter === "all" || r.status.toLowerCase() === statusFilter.toLowerCase();
    return matchesSearch && matchesStatus;
  });

  return (
    <div className="flex-1 flex flex-col min-h-0 md:h-full md:overflow-hidden bg-[#f3f5f8] text-[#0f172a] select-none">
      {/* Top Header Bar */}
      <div className="border-b border-[#96410f] bg-[#b85418] text-white px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-[#35547a] mb-0.5">
            <span>Stock Manager</span>
            <span className="text-[#7fa0c7]">/</span>
            <span className="font-medium text-white">Store Requests</span>
            <span className="rounded border border-[#cbd5e1] bg-white/85 px-1.5 py-0.2 text-[10px] font-mono font-medium text-[#b85418]">
              {requests.length} Requests
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-base sm:text-lg font-medium text-white tracking-tight">Inter-Store & Warehouse Stock Requests</h1>
            <span className="rounded border border-[#e7ce7e] bg-[#fcf3cf] px-2 py-0.5 text-[11px] font-mono font-medium text-[#78350f]">
              {requests.filter((r) => r.status === "Pending").length} pending
            </span>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              fetchRequests();
              setToast({ type: "info", message: "Store requests refreshed" });
            }}
            title="Refresh from Firebase"
            className="flex items-center gap-1.5 rounded border border-[#cbd5e1] bg-white hover:bg-[#f1f5f9] px-3 py-1.5 text-xs font-medium text-[#0f172a] shadow-2xs transition-colors cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[#366db0] ${loading ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>

          <button
            onClick={() => setIsModalOpen(true)}
            className="flex items-center gap-1.5 rounded border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-3.5 py-1.5 text-xs font-medium text-white shadow-xs transition-colors cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New Store Request</span>
          </button>
        </div>
      </div>

      {/* Table Toolbar */}
      <div className="flex flex-wrap items-center justify-between border-b border-[#cbd5e1] px-4 py-2 bg-[#f4f5f7] text-xs gap-3">
        <div className="flex items-center gap-2 flex-1 max-w-sm">
          <div className="relative w-full">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#5c7899]" />
            <input
              type="text"
              placeholder="Search by request code, store, or product item..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded border border-[#cbd5e1] bg-white pl-8 pr-3 py-1.5 text-xs text-[#0f172a] placeholder:text-[#738aa6] focus:border-[#0284c7] focus:outline-hidden"
            />
          </div>
        </div>

        {/* Filter Pills */}
        <div className="flex items-center gap-1 text-xs">
          {["all", "pending", "approved", "dispatched", "received"].map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`rounded border px-2.5 py-1 capitalize cursor-pointer transition-colors ${
                statusFilter === st
                  ? "border-[#14532d] bg-[#15803d] text-white font-medium"
                  : "border-[#cbd5e1] bg-white text-[#2a4a6e] hover:bg-[#eef7fc]"
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Requests Data Table */}
      <div className="flex-1 min-h-0 md:m-3 md:rounded-[3px] md:border md:border-[#cbd5e1] md:bg-white md:shadow-xs md:overflow-auto">
        {loading ? (
          <div className="flex flex-col items-center justify-center h-64 gap-3 text-[#5c7899]">
            <RefreshCw className="h-6 w-6 animate-spin text-[#366db0]" />
            <span className="text-xs">Loading store requisitions...</span>
          </div>
        ) : filteredRequests.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-72 text-center p-6">
            <div className="flex h-12 w-12 items-center justify-center rounded-[3px] bg-[#e6e8fa] text-[#312e81] mb-3 border border-[#c7cbe8]">
              <Inbox className="h-6 w-6" />
            </div>
            <h3 className="text-sm font-medium text-[#0f172a]">No store requests found</h3>
            <p className="text-xs text-[#4f6a8a] max-w-xs mt-1">
              Click 'New Store Request' to raise a replenishment requisition for any store outlet.
            </p>
          </div>
        ) : (
          <>
          {/* Mobile Card View */}
          <div className="md:hidden p-3 space-y-2.5 bg-[#f3f5f8]">
            {filteredRequests.map((r) => {
              const totalUnits = r.items.reduce((sum, i) => sum + (Number(i.quantity) || 0), 0);
              return (
                <div key={r.id} className="rounded-[3px] border border-[#cbd5e1] bg-white p-3.5 shadow-2xs space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded bg-[#f0f4f8] px-2 py-0.5 border border-[#c5d4e4] font-mono text-xs font-medium text-[#0f172a]">
                        {r.requestCode}
                      </span>
                      <span className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                        r.priority === "High"
                          ? "bg-[#f6dfe1] text-[#8b1e2b] border-[#e2b4b4]"
                          : r.priority === "Medium"
                            ? "bg-[#fcf3cf] text-[#78350f] border-[#e7ce7e]"
                            : "bg-[#f0f4f8] text-[#334e6f] border-[#c5d4e4]"
                      }`}>
                        {r.priority}
                      </span>
                    </div>
                    <span className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium shrink-0 ${
                      r.status === "Pending"
                        ? "bg-[#fcf3cf] text-[#78350f] border-[#e7ce7e]"
                        : r.status === "Approved"
                          ? "bg-[#e6e8fa] text-[#312e81] border-[#c7cbe8]"
                          : r.status === "Dispatched"
                            ? "bg-[#eef7fc] text-[#b85418] border-[#cbd5e1]"
                            : "bg-[#ddf7ec] text-[#0e6b4c] border-[#99d8b5]"
                    }`}>
                      {r.status}
                    </span>
                  </div>

                  <div className="space-y-1 text-xs">
                    <div className="flex items-center gap-1.5 font-medium text-[#0f172a]">
                      <Store className="h-3.5 w-3.5 text-[#b85418] shrink-0" />
                      <span className="truncate">{r.requestingStore}</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-[#3a5472]">
                      <Warehouse className="h-3.5 w-3.5 text-[#312e81] shrink-0" />
                      <span className="truncate">From: {r.sourceLocation}</span>
                    </div>
                  </div>

                  <div className="rounded bg-[#f4f5f7] border border-[#d5e3f2] px-2.5 py-2">
                    <p className="text-xs font-medium text-[#0f172a]">
                      {totalUnits} units ({r.items.length} {r.items.length === 1 ? "SKU" : "SKUs"})
                    </p>
                    <p className="text-[11px] text-[#4f6a8a] font-mono truncate mt-0.5">
                      {r.items.map((i) => `${i.productTitle} (${i.quantity})`).join(", ")}
                    </p>
                  </div>

                  <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-[#dbe6f0]">
                    {r.status === "Pending" && (
                      <button
                        type="button"
                        onClick={() => handleUpdateStatus(r.id, "Approved")}
                        className="rounded border border-[#c4b5eb] bg-[#e6e8fa] hover:bg-[#e1d7fa] text-[#422b7d] px-2.5 py-1 text-xs font-medium cursor-pointer"
                      >
                        Approve
                      </button>
                    )}
                    {r.status === "Approved" && (
                      <button
                        type="button"
                        onClick={() => handleUpdateStatus(r.id, "Dispatched")}
                        className="rounded border border-[#cbd5e1] bg-[#eef7fc] hover:bg-[#eef7fc] text-[#b85418] px-2.5 py-1 text-xs font-medium cursor-pointer"
                      >
                        Dispatch
                      </button>
                    )}
                    {r.status === "Dispatched" && (
                      <button
                        type="button"
                        onClick={() => handleUpdateStatus(r.id, "Received")}
                        className="rounded border border-[#99d8b5] bg-[#ddf7ec] hover:bg-[#cdebd5] text-[#0e6b4c] px-2.5 py-1 text-xs font-medium cursor-pointer"
                      >
                        Mark Received
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeleteRequest(r.id, r.requestCode)}
                      className="rounded p-1.5 text-[#5c7899] hover:text-[#8b1e2b] hover:bg-[#f6dfe1] cursor-pointer"
                      title="Delete request"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <table className="hidden md:table w-full min-w-[950px] text-left text-xs border-collapse">
            <thead className="sticky top-0 bg-[#83c7ed] text-[#0f172a] border-b border-[#60acd6] text-[#113147] font-medium whitespace-nowrap z-10">
              <tr>
                <th className="w-10 px-3 py-2 text-center border-r border-[#6eb8e1]">
                  <input type="checkbox" className="rounded border-[#cbd5e1] text-[#366db0] cursor-pointer" />
                </th>
                <th className="w-32 px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] uppercase tracking-wider">
                  request_id <span className="text-[10px] text-[#3b6680] font-sans lowercase font-normal">code</span>
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] uppercase tracking-wider">
                  requesting_store <span className="text-[10px] text-[#3b6680] font-sans lowercase font-normal">destination</span>
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] uppercase tracking-wider">
                  source_depot <span className="text-[10px] text-[#3b6680] font-sans lowercase font-normal">warehouse</span>
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] uppercase tracking-wider">
                  items_requested <span className="text-[10px] text-[#3b6680] font-sans lowercase font-normal">quantity</span>
                </th>
                <th className="w-24 px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] uppercase tracking-wider">
                  priority <span className="text-[10px] text-[#3b6680] font-sans lowercase font-normal">tier</span>
                </th>
                <th className="w-28 px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] uppercase tracking-wider">
                  status <span className="text-[10px] text-[#3b6680] font-sans lowercase font-normal">state</span>
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] text-right uppercase tracking-wider">
                  workflow_action
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#dbe6f0] font-mono text-[11px] text-[#0f172a]">
              {filteredRequests.map((r, idx) => {
                const totalUnits = r.items.reduce((sum, i) => sum + (Number(i.quantity) || 0), 0);

                return (
                  <tr key={r.id} className={`${idx % 2 === 0 ? "bg-white" : "bg-[#f7fbfe]"} hover:bg-[#eef7fc] transition-colors`}>
                    <td className="px-3 py-2 text-center border-r border-[#dbe6f0]">
                      <input type="checkbox" className="rounded border-[#cbd5e1] text-[#366db0] cursor-pointer" />
                    </td>

                    {/* Request Code */}
                    <td className="px-3.5 py-2 border-r border-[#dbe6f0] font-medium text-[#0f172a]">
                      <span className="rounded bg-[#f0f4f8] px-2 py-0.5 border border-[#c5d4e4]">
                        {r.requestCode}
                      </span>
                    </td>

                    {/* Requesting Store */}
                    <td className="px-3.5 py-2 border-r border-[#dbe6f0] font-sans font-medium text-[#0f172a]">
                      <div className="flex items-center gap-1.5">
                        <Store className="h-3.5 w-3.5 text-[#b85418]" />
                        <span>{r.requestingStore}</span>
                      </div>
                    </td>

                    {/* Source Warehouse */}
                    <td className="px-3.5 py-2 border-r border-[#dbe6f0] font-sans text-[#2a4563]">
                      <div className="flex items-center gap-1.5">
                        <Warehouse className="h-3.5 w-3.5 text-[#312e81]" />
                        <span>{r.sourceLocation}</span>
                      </div>
                    </td>

                    {/* Items Requested */}
                    <td className="px-3.5 py-2 border-r border-[#dbe6f0] font-sans">
                      <div className="flex flex-col">
                        <span className="font-medium text-[#0f172a]">
                          {totalUnits} units ({r.items.length} {r.items.length === 1 ? "SKU" : "SKUs"})
                        </span>
                        <div className="text-[10px] text-[#4f6a8a] truncate max-w-xs font-mono">
                          {r.items.map((i) => `${i.productTitle} (${i.quantity})`).join(", ")}
                        </div>
                      </div>
                    </td>

                    {/* Priority */}
                    <td className="px-3.5 py-2 border-r border-[#dbe6f0]">
                      {r.priority === "High" ? (
                        <span className="rounded bg-[#f6dfe1] text-[#8b1e2b] border border-[#e2b4b4] px-1.5 py-0.2 font-sans font-medium text-[10px]">
                          High
                        </span>
                      ) : r.priority === "Medium" ? (
                        <span className="rounded bg-[#fcf3cf] text-[#78350f] border border-[#e7ce7e] px-1.5 py-0.2 font-sans font-medium text-[10px]">
                          Medium
                        </span>
                      ) : (
                        <span className="rounded bg-[#f0f4f8] text-[#334e6f] border border-[#c5d4e4] px-1.5 py-0.2 font-sans text-[10px]">
                          Normal
                        </span>
                      )}
                    </td>

                    {/* Status */}
                    <td className="px-3.5 py-2 border-r border-[#dbe6f0]">
                      {r.status === "Pending" && (
                        <span className="inline-flex items-center gap-1 rounded bg-[#fcf3cf] text-[#78350f] border border-[#e7ce7e] px-1.5 py-0.5 text-[10px] font-sans font-medium">
                          <Clock className="h-3 w-3" />
                          <span>Pending</span>
                        </span>
                      )}
                      {r.status === "Approved" && (
                        <span className="inline-flex items-center gap-1 rounded bg-[#e6e8fa] text-[#312e81] border border-[#c7cbe8] px-1.5 py-0.5 text-[10px] font-sans font-medium">
                          <Check className="h-3 w-3" />
                          <span>Approved</span>
                        </span>
                      )}
                      {r.status === "Dispatched" && (
                        <span className="inline-flex items-center gap-1 rounded bg-[#eef7fc] text-[#b85418] border border-[#cbd5e1] px-1.5 py-0.5 text-[10px] font-sans font-medium">
                          <Truck className="h-3 w-3" />
                          <span>Dispatched</span>
                        </span>
                      )}
                      {r.status === "Received" && (
                        <span className="inline-flex items-center gap-1 rounded bg-[#ddf7ec] text-[#0e6b4c] border border-[#99d8b5] px-1.5 py-0.5 text-[10px] font-sans font-medium">
                          <CheckCircle2 className="h-3 w-3" />
                          <span>Received</span>
                        </span>
                      )}
                    </td>

                    {/* Workflow Actions */}
                    <td className="px-3.5 py-2 text-right">
                      <div className="flex items-center justify-end gap-1.5 font-sans">
                        {r.status === "Pending" && (
                          <button
                            onClick={() => handleUpdateStatus(r.id, "Approved")}
                            className="rounded bg-[#e6e8fa] text-[#422b7d] border border-[#c4b5eb] px-2 py-0.5 text-[10px] font-medium hover:bg-[#e1d7fa] transition-colors cursor-pointer"
                          >
                            Approve
                          </button>
                        )}
                        {r.status === "Approved" && (
                          <button
                            onClick={() => handleUpdateStatus(r.id, "Dispatched")}
                            className="rounded bg-[#eef7fc] text-[#b85418] border border-[#cbd5e1] px-2 py-0.5 text-[10px] font-medium hover:bg-[#eef7fc] transition-colors cursor-pointer"
                          >
                            Dispatch
                          </button>
                        )}
                        {r.status === "Dispatched" && (
                          <button
                            onClick={() => handleUpdateStatus(r.id, "Received")}
                            className="rounded bg-[#ddf7ec] text-[#0e6b4c] border border-[#99d8b5] px-2 py-0.5 text-[10px] font-medium hover:bg-[#cdebd5] transition-colors cursor-pointer"
                          >
                            Mark Received
                          </button>
                        )}
                        <button
                          onClick={() => handleDeleteRequest(r.id, r.requestCode)}
                          className="rounded p-1 text-[#5c7899] hover:text-[#8b1e2b] hover:bg-[#f6dfe1] transition-colors cursor-pointer ml-1"
                          title="Delete request"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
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

      {/* CREATE NEW REQUEST MODAL */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#14263b]/35 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="w-full max-w-lg rounded-[3px] bg-white shadow-xl border border-[#cbd5e1] overflow-hidden flex flex-col">
            <div className="flex items-center justify-between border-b border-[#96410f] px-5 py-3.5 bg-[#b85418] text-white">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded bg-[#e5defb] text-[#312e81] border border-[#c7cbe8]">
                  <Inbox className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-medium text-white">Create Stock Requisition</h3>
                  <p className="text-[11px] text-[#3f5e84]">Order inventory from warehouse or inter-branch</p>
                </div>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="rounded p-1 text-white/85 hover:bg-white/15 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateRequest} className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-[#991b1b]">Requesting Store</label>
                  <SearchableDropdown
                    value={requestingStore}
                    onChange={(val) => setRequestingStore(val)}
                    searchPlaceholder="Search store..."
                    options={stores.map((s) => ({ value: s, label: s }))}
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium text-[#991b1b]">Fulfilling Location</label>
                  <SearchableDropdown
                    value={sourceLocation}
                    onChange={(val) => setSourceLocation(val)}
                    searchPlaceholder="Search location..."
                    options={sources.map((w) => ({ value: w, label: w }))}
                  />
                </div>
              </div>

              {/* Priority */}
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#991b1b]">Priority Level</label>
                <div className="flex gap-2">
                  {(["Normal", "Medium", "High"] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPriority(p)}
                      className={`flex-1 py-1.5 rounded border text-xs font-medium cursor-pointer transition-colors ${
                        priority === p
                          ? p === "High"
                            ? "border-[#e2b4b4] bg-[#f6dfe1] text-[#8b1e2b] font-medium"
                            : p === "Medium"
                              ? "border-[#e7ce7e] bg-[#fcf3cf] text-[#78350f] font-medium"
                              : "border-[#7aa3d6] bg-[#eef7fc] text-[#b85418] font-medium"
                          : "border-[#cbd5e1] bg-white text-[#456080] hover:bg-[#f4f5f7]"
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              {/* Items Section */}
              <div className="space-y-2">
                <label className="block text-xs font-medium text-[#991b1b]">Items to Requisition</label>
                {catalogProducts.length > 0 ? (
                  <div className="space-y-2 border border-[#cbd5e1] rounded p-3 bg-[#f4f5f7]">
                    {requestItems.map((item, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <SearchableDropdown
                          size="sm"
                          className="flex-1"
                          value={item.productId}
                          onChange={(val) => {
                            const selectedProd = catalogProducts.find((p) => p.id === val);
                            if (selectedProd) {
                              const updated = [...requestItems];
                              updated[idx] = {
                                ...updated[idx],
                                productId: selectedProd.id,
                                productTitle: selectedProd.title,
                                barcode: selectedProd.barcode,
                              };
                              setRequestItems(updated);
                            }
                          }}
                          searchPlaceholder="Search product or barcode..."
                          options={catalogProducts.map((p) => {
                            const codePart = [p.shortcode, p.sku].filter(Boolean).join(" / ");
                            return {
                              value: p.id,
                              label: codePart ? `${codePart} — ${p.title}` : p.title,
                              sublabel: p.barcode ? `BC: ${p.barcode}` : undefined,
                            };
                          })}
                        />
                        <input
                          type="number"
                          min="1"
                          value={item.quantity}
                          onChange={(e) => {
                            const val = parseInt(e.target.value, 10) || 1;
                            const updated = [...requestItems];
                            updated[idx].quantity = val;
                            setRequestItems(updated);
                          }}
                          className="w-20 rounded border border-[#cbd5e1] bg-white px-2 py-1.5 text-xs font-mono font-medium text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                          placeholder="Qty"
                        />
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[#5c7899] italic">No products available in catalog.</p>
                )}
              </div>

              {/* Notes */}
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#991b1b]">Requisition Notes (Optional)</label>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={2}
                  className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-2 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  placeholder="e.g. Replenish ahead of weekend promotion"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-[#dbe6f0]">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="rounded border border-[#cbd5e1] bg-[#f4f5f7] hover:bg-[#eef7fc] px-3.5 py-2 text-xs font-medium text-[#334155] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingRequest}
                  className="flex items-center gap-1.5 rounded border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-4 py-2 text-xs font-medium text-white shadow-xs disabled:opacity-50 cursor-pointer"
                >
                  {savingRequest ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                  <span>{savingRequest ? "Submitting..." : "Submit Requisition"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Floating Toast */}
      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
