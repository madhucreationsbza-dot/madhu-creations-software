"use client";

import { useState, useEffect, useCallback } from "react";
import { 
  collection, 
  getDocs, 
  addDoc, 
  updateDoc, 
  deleteDoc, 
  doc, 
  query, 
  limit 
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import Toast, { type ToastMessage } from "@/components/Toast";
import SearchableDropdown from "@/components/SearchableDropdown";
import { 
  Truck, 
  Plus, 
  Search, 
  RefreshCw, 
  CheckCircle2, 
  ArrowRight, 
  Clock, 
  Trash2, 
  X, 
  Check, 
  Store, 
  Warehouse, 
  FileText, 
  Boxes,
  MapPin,
  Calendar
} from "lucide-react";

export interface StockTransferRecord {
  id: string;
  transferNumber: string;
  sourceType: "warehouse" | "store";
  sourceName: string;
  destinationType: "warehouse" | "store";
  destinationName: string;
  items: Array<{
    productId: string;
    productTitle: string;
    barcode?: string;
    quantity: number;
  }>;
  totalQuantity: number;
  vehicleNumber?: string;
  eWayBill?: string;
  status: "Draft" | "In Transit" | "Completed" | "Cancelled";
  transferDate: string;
  notes?: string;
  createdAt: string;
}

const PAGE_SIZE = 24;

export default function StockTransferView() {
  const [transfers, setTransfers] = useState<StockTransferRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // New Transfer Modal
  const [modalOpen, setModalOpen] = useState<boolean>(false);
  const [sourceName, setSourceName] = useState<string>("Central Warehouse");
  const [destinationName, setDestinationName] = useState<string>("MADHU CREATIONS");
  const [vehicleNo, setVehicleNo] = useState<string>("");
  const [eWayBill, setEWayBill] = useState<string>("");
  const [notes, setNotes] = useState<string>("");
  const [transferDate, setTransferDate] = useState<string>("2026-10-23");
  const [catalogProducts, setCatalogProducts] = useState<
    Array<{ id: string; title: string; sku?: string; shortcode?: string; barcode?: string }>
  >([]);
  const [lineItems, setLineItems] = useState<
    Array<{ productId: string; productTitle: string; barcode?: string; quantity: number }>
  >([]);
  const [savingTransfer, setSavingTransfer] = useState<boolean>(false);

  // Locations options
  const [allLocations, setAllLocations] = useState<Array<{ name: string; type: "warehouse" | "store" }>>([
    { name: "Central Warehouse", type: "warehouse" },
    { name: "MADHU CREATIONS", type: "store" },
  ]);

  // Load locations
  useEffect(() => {
    async function loadLocs() {
      try {
        const list: Array<{ name: string; type: "warehouse" | "store" }> = [];
        const whSnap = await getDocs(collection(db, "warehouses"));
        whSnap.forEach((d) => list.push({ name: d.data().name || "Warehouse", type: "warehouse" }));

        const storeSnap = await getDocs(collection(db, "stores"));
        storeSnap.forEach((d) => list.push({ name: d.data().name || "Store", type: "store" }));

        if (list.length > 0) {
          setAllLocations(list);
          if (list.length >= 2) {
            setSourceName(list[0].name);
            setDestinationName(list[1].name);
          }
        }
      } catch (e) {
        console.warn("Failed to load locations for stock transfer:", e);
      }
    }
    loadLocs();
  }, []);

  // Load catalog
  useEffect(() => {
    async function loadCatalog() {
      try {
        const snap = await getDocs(query(collection(db, "products"), limit(50)));
        const list: Array<{ id: string; title: string; sku?: string; shortcode?: string; barcode?: string }> = [];
        snap.forEach((d) => {
          const data = d.data();
          list.push({
            id: d.id,
            title: data.name || data.title || "Product",
            sku: data.sku || "",
            shortcode: data.shortcode || "",
            barcode: data.barcode || "",
          });
        });
        setCatalogProducts(list);
        if (list.length > 0) {
          setLineItems([{ productId: list[0].id, productTitle: list[0].title, barcode: list[0].barcode, quantity: 20 }]);
        }
      } catch (err) {
        console.warn("Catalog load failed:", err);
      }
    }
    loadCatalog();
  }, []);

  // Fetch Transfers
  const fetchTransfers = useCallback(async () => {
    setLoading(true);
    try {
      const snap = await getDocs(collection(db, "stock_transfers"));
      const list: StockTransferRecord[] = [];

      snap.forEach((d) => {
        const data = d.data();
        list.push({
          id: d.id,
          transferNumber: data.transferNumber || `TRF-${d.id.slice(-4).toUpperCase()}`,
          sourceType: data.sourceType || "warehouse",
          sourceName: data.sourceName || "Central Warehouse",
          destinationType: data.destinationType || "store",
          destinationName: data.destinationName || "MADHU CREATIONS",
          items: Array.isArray(data.items) ? data.items : [],
          totalQuantity: data.totalQuantity ?? 0,
          vehicleNumber: data.vehicleNumber || "",
          eWayBill: data.eWayBill || "",
          status: data.status || "In Transit",
          transferDate: data.transferDate || "2026-10-23",
          notes: data.notes || "",
          createdAt: data.createdAt || new Date().toISOString(),
        });
      });

      // Demo seeds if empty
      if (list.length === 0) {
        const sampleSeeds: Array<Omit<StockTransferRecord, "id">> = [
          {
            transferNumber: "TRF-2026-0881",
            sourceType: "warehouse",
            sourceName: "Central Warehouse",
            destinationType: "store",
            destinationName: "MADHU CREATIONS",
            items: [
              { productId: "p1", productTitle: "Formal Cotton Slim Shirt", barcode: "10048291", quantity: 30 },
              { productId: "p2", productTitle: "Denim Regular Fit Jeans", barcode: "10084723", quantity: 20 },
            ],
            totalQuantity: 50,
            vehicleNumber: "AP-16-TX-9982",
            eWayBill: "241908221804",
            status: "In Transit",
            transferDate: "2026-10-23",
            notes: "Inter-city replenishment dispatch via express freight",
            createdAt: new Date().toISOString(),
          },
          {
            transferNumber: "TRF-2026-0880",
            sourceType: "warehouse",
            sourceName: "Central Warehouse",
            destinationType: "store",
            destinationName: "Guntur Branch",
            items: [
              { productId: "p3", productTitle: "Linen Casual Trousers", barcode: "10099412", quantity: 40 },
            ],
            totalQuantity: 40,
            vehicleNumber: "AP-07-ZZ-1200",
            eWayBill: "241908221799",
            status: "Completed",
            transferDate: "2026-10-22",
            notes: "Delivered & verified by Store Manager",
            createdAt: new Date(Date.now() - 86400000).toISOString(),
          },
        ];

        for (const s of sampleSeeds) {
          const docRef = await addDoc(collection(db, "stock_transfers"), s);
          list.push({ id: docRef.id, ...s });
        }
      }

      setTransfers(list);
    } catch (err: unknown) {
      console.error("Failed to load transfers:", err);
      const msg = err instanceof Error ? err.message : "Failed to load stock transfers";
      setToast({ type: "error", message: msg });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchTransfers();
  }, [fetchTransfers]);

  // Update Status
  const handleUpdateTransferStatus = async (
    id: string,
    newStatus: StockTransferRecord["status"]
  ) => {
    try {
      await updateDoc(doc(db, "stock_transfers", id), {
        status: newStatus,
        updatedAt: new Date().toISOString(),
      });
      setTransfers((prev) =>
        prev.map((t) => (t.id === id ? { ...t, status: newStatus } : t))
      );
      setToast({ type: "success", message: `Transfer marked as ${newStatus}` });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to update status";
      setToast({ type: "error", message: msg });
    }
  };

  // Delete
  const handleDeleteTransfer = async (id: string, num: string) => {
    if (!confirm(`Are you sure you want to delete transfer challan ${num}?`)) return;
    try {
      await deleteDoc(doc(db, "stock_transfers", id));
      setTransfers((prev) => prev.filter((t) => t.id !== id));
      setToast({ type: "success", message: `Transfer ${num} deleted` });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to delete";
      setToast({ type: "error", message: msg });
    }
  };

  // Create Transfer Submit
  const handleCreateTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sourceName === destinationName) {
      setToast({ type: "error", message: "Source and destination locations cannot be the same" });
      return;
    }
    if (lineItems.length === 0) {
      setToast({ type: "error", message: "Please specify items to transfer" });
      return;
    }

    setSavingTransfer(true);
    try {
      const transferNumber = `TRF-${Date.now().toString().slice(-4)}`;
      const totalQuantity = lineItems.reduce((acc, i) => acc + (Number(i.quantity) || 0), 0);

      const srcLoc = allLocations.find((l) => l.name === sourceName);
      const dstLoc = allLocations.find((l) => l.name === destinationName);

      const payload: Omit<StockTransferRecord, "id"> = {
        transferNumber,
        sourceType: srcLoc?.type || "warehouse",
        sourceName,
        destinationType: dstLoc?.type || "store",
        destinationName,
        items: lineItems,
        totalQuantity,
        vehicleNumber: vehicleNo.trim().toUpperCase(),
        eWayBill: eWayBill.trim(),
        status: "In Transit",
        transferDate,
        notes: notes.trim(),
        createdAt: new Date().toISOString(),
      };

      const docRef = await addDoc(collection(db, "stock_transfers"), payload);
      setTransfers((prev) => [{ id: docRef.id, ...payload }, ...prev]);
      setToast({ type: "success", message: `Challan ${transferNumber} created! Goods in transit.` });
      setModalOpen(false);
      setVehicleNo("");
      setEWayBill("");
      setNotes("");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to dispatch transfer";
      setToast({ type: "error", message: msg });
    } finally {
      setSavingTransfer(false);
    }
  };

  // Filtered
  const filteredTransfers = transfers.filter((t) => {
    const q = searchQuery.toLowerCase().trim();
    const matchesSearch =
      !q ||
      t.transferNumber.toLowerCase().includes(q) ||
      t.sourceName.toLowerCase().includes(q) ||
      t.destinationName.toLowerCase().includes(q) ||
      t.vehicleNumber?.toLowerCase().includes(q) ||
      t.eWayBill?.toLowerCase().includes(q);

    const matchesStatus = statusFilter === "all" || t.status.toLowerCase() === statusFilter.toLowerCase();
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
            <span className="font-medium text-white">Stock Transfer</span>
            <span className="rounded border border-[#cbd5e1] bg-white/85 px-1.5 py-0.2 text-[10px] font-mono font-medium text-[#b85418]">
              {transfers.length} Challans
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-base sm:text-lg font-medium text-white tracking-tight">Stock Transfer & E-Way Delivery Challans</h1>
            <span className="rounded border border-[#cbd5e1] bg-[#eef7fc] px-2 py-0.5 text-[11px] font-mono font-medium text-[#b85418]">
              {transfers.filter((t) => t.status === "In Transit").length} in transit
            </span>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              fetchTransfers();
              setToast({ type: "info", message: "Stock transfers refreshed" });
            }}
            title="Refresh from Firebase"
            className="flex items-center gap-1.5 rounded border border-[#cbd5e1] bg-white hover:bg-[#f1f5f9] px-3 py-1.5 text-xs font-medium text-[#0f172a] shadow-2xs transition-colors cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[#366db0] ${loading ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>

          <button
            onClick={() => setModalOpen(true)}
            className="flex items-center gap-1.5 rounded border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-3.5 py-1.5 text-xs font-medium text-white shadow-xs transition-colors cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Create Transfer</span>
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
              placeholder="Search by transfer ID, vehicle number, or e-way bill..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded border border-[#cbd5e1] bg-white pl-8 pr-3 py-1.5 text-xs text-[#0f172a] placeholder:text-[#738aa6] focus:border-[#0284c7] focus:outline-hidden"
            />
          </div>
        </div>

        {/* Status Filter */}
        <div className="flex items-center gap-1 text-xs">
          {["all", "in transit", "completed", "cancelled"].map((st) => (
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

      {/* Transfers Data Table */}
      <div className="flex-1 min-h-0 md:m-3 md:rounded-[3px] md:border md:border-[#cbd5e1] md:bg-white md:shadow-xs md:overflow-auto">
        {loading ? (
          <div className="flex flex-col items-center justify-center h-64 gap-3 text-[#5c7899]">
            <RefreshCw className="h-6 w-6 animate-spin text-[#366db0]" />
            <span className="text-xs">Loading stock transfer challans...</span>
          </div>
        ) : filteredTransfers.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-72 text-center p-6">
            <div className="flex h-12 w-12 items-center justify-center rounded-[3px] bg-[#eef7fc] text-[#b85418] mb-3 border border-[#cbd5e1]">
              <Truck className="h-6 w-6" />
            </div>
            <h3 className="text-sm font-medium text-[#0f172a]">No stock transfers found</h3>
            <p className="text-xs text-[#4f6a8a] max-w-xs mt-1">
              Click 'Create Transfer' above to dispatch stock between any warehouse or retail store.
            </p>
          </div>
        ) : (
          <>
          {/* Mobile Card View */}
          <div className="md:hidden p-3 space-y-2.5 bg-[#f3f5f8]">
            {filteredTransfers.map((t) => (
              <div key={t.id} className="rounded-[3px] border border-[#cbd5e1] bg-white p-3.5 shadow-2xs space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="rounded bg-[#f0f4f8] px-2 py-0.5 border border-[#c5d4e4] font-mono text-xs font-medium text-[#0f172a]">
                      {t.transferNumber}
                    </span>
                    <p className="text-[11px] font-mono text-[#5c7899] mt-1">{t.transferDate}</p>
                  </div>
                  <span className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium ${
                    t.status === "In Transit"
                      ? "bg-[#eef7fc] text-[#b85418] border-[#cbd5e1]"
                      : t.status === "Completed"
                        ? "bg-[#ddf7ec] text-[#0e6b4c] border-[#99d8b5]"
                        : "bg-[#f6dfe1] text-[#8b1e2b] border-[#e2b4b4]"
                  }`}>
                    {t.status}
                  </span>
                </div>

                <div className="rounded bg-[#f4f5f7] border border-[#d5e3f2] px-2.5 py-2 space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#4f6a8a]">From:</span>
                    <span className="font-medium text-[#0f172a] truncate">{t.sourceName}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#4f6a8a]">To:</span>
                    <span className="font-medium text-[#0e6b4c] truncate">{t.destinationName}</span>
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs pt-1">
                  <div>
                    <span className="font-medium text-[#0f172a]">{t.totalQuantity} units</span>
                    <span className="text-[#4f6a8a] ml-1">({t.items.length} SKUs)</span>
                  </div>
                  <div className="text-[11px] font-mono text-[#4f6a8a]">
                    {t.vehicleNumber || t.eWayBill ? `${t.vehicleNumber || ""} ${t.eWayBill ? `• ${t.eWayBill}` : ""}` : "No transit ref"}
                  </div>
                </div>

                <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-[#dbe6f0]">
                  {t.status === "In Transit" && (
                    <button
                      type="button"
                      onClick={() => handleUpdateTransferStatus(t.id, "Completed")}
                      className="rounded border border-[#99d8b5] bg-[#ddf7ec] hover:bg-[#cdebd5] text-[#0e6b4c] px-2.5 py-1 text-xs font-medium cursor-pointer"
                    >
                      Mark Completed
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDeleteTransfer(t.id, t.transferNumber)}
                    className="rounded p-1.5 text-[#5c7899] hover:text-[#8b1e2b] hover:bg-[#f6dfe1] cursor-pointer"
                    title="Delete transfer record"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <table className="hidden md:table w-full min-w-[950px] text-left text-xs border-collapse">
            <thead className="sticky top-0 bg-[#83c7ed] text-[#0f172a] border-b border-[#60acd6] text-[#113147] font-medium whitespace-nowrap z-10">
              <tr>
                <th className="w-10 px-3 py-2 text-center border-r border-[#6eb8e1]">
                  <input type="checkbox" className="rounded border-[#cbd5e1] text-[#366db0] cursor-pointer" />
                </th>
                <th className="w-32 px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] uppercase tracking-wider">
                  challan_no <span className="text-[10px] text-[#3b6680] font-sans lowercase font-normal">code</span>
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] uppercase tracking-wider">
                  source ➔ destination <span className="text-[10px] text-[#3b6680] font-sans lowercase font-normal">route</span>
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] uppercase tracking-wider">
                  items_dispatched <span className="text-[10px] text-[#3b6680] font-sans lowercase font-normal">volume</span>
                </th>
                <th className="w-32 px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] uppercase tracking-wider">
                  transport / vehicle <span className="text-[10px] text-[#3b6680] font-sans lowercase font-normal">reg</span>
                </th>
                <th className="w-28 px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] uppercase tracking-wider">
                  date <span className="text-[10px] text-[#3b6680] font-sans lowercase font-normal">dispatch</span>
                </th>
                <th className="w-28 px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] uppercase tracking-wider">
                  transit_status <span className="text-[10px] text-[#3b6680] font-sans lowercase font-normal">state</span>
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] text-right uppercase tracking-wider">
                  actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#dbe6f0] font-mono text-[11px] text-[#0f172a]">
              {filteredTransfers.map((t, idx) => (
                <tr key={t.id} className={`${idx % 2 === 0 ? "bg-white" : "bg-[#f7fbfe]"} hover:bg-[#eef7fc] transition-colors`}>
                  <td className="px-3 py-2 text-center border-r border-[#dbe6f0]">
                    <input type="checkbox" className="rounded border-[#cbd5e1] text-[#366db0] cursor-pointer" />
                  </td>

                  {/* Transfer No */}
                  <td className="px-3.5 py-2 border-r border-[#dbe6f0] font-medium text-[#0f172a]">
                    <span className="rounded bg-[#f0f4f8] px-2 py-0.5 border border-[#c5d4e4]">
                      {t.transferNumber}
                    </span>
                  </td>

                  {/* Route: Source -> Destination */}
                  <td className="px-3.5 py-2 border-r border-[#dbe6f0] font-sans">
                    <div className="flex items-center gap-1.5 text-[#0f172a] font-medium">
                      <span className="flex items-center gap-1">
                        {t.sourceType === "warehouse" ? <Warehouse className="h-3.5 w-3.5 text-[#312e81]" /> : <Store className="h-3.5 w-3.5 text-[#b85418]" />}
                        <span>{t.sourceName}</span>
                      </span>
                      <ArrowRight className="h-3 w-3 text-[#7fa0c7]" />
                      <span className="flex items-center gap-1 font-medium text-[#0e6b4c]">
                        {t.destinationType === "warehouse" ? <Warehouse className="h-3.5 w-3.5 text-[#312e81]" /> : <Store className="h-3.5 w-3.5 text-[#0e6b4c]" />}
                        <span>{t.destinationName}</span>
                      </span>
                    </div>
                  </td>

                  {/* Items Dispatched */}
                  <td className="px-3.5 py-2 border-r border-[#dbe6f0] font-sans">
                    <div className="flex flex-col">
                      <span className="font-medium text-[#0f172a] font-mono">
                        {t.totalQuantity} units ({t.items.length} {t.items.length === 1 ? "SKU" : "SKUs"})
                      </span>
                      <span className="text-[10px] text-[#4f6a8a] truncate max-w-xs font-mono">
                        {t.items.map((i) => `${i.productTitle} (${i.quantity})`).join(", ")}
                      </span>
                    </div>
                  </td>

                  {/* Vehicle / Waybill */}
                  <td className="px-3.5 py-2 border-r border-[#dbe6f0] font-mono text-[#0f172a]">
                    <div className="flex flex-col">
                      <span className="font-medium">{t.vehicleNumber || "Local Transfer"}</span>
                      {t.eWayBill && <span className="text-[10px] text-[#5c7899]">E-Way: {t.eWayBill}</span>}
                    </div>
                  </td>

                  {/* Date */}
                  <td className="px-3.5 py-2 border-r border-[#dbe6f0] font-mono text-[#3a5472]">
                    {t.transferDate}
                  </td>

                  {/* Status */}
                  <td className="px-3.5 py-2 border-r border-[#dbe6f0]">
                    {t.status === "In Transit" && (
                      <span className="inline-flex items-center gap-1 rounded bg-[#eef7fc] text-[#b85418] border border-[#cbd5e1] px-1.5 py-0.5 text-[10px] font-sans font-medium">
                        <Truck className="h-3 w-3" />
                        <span>In Transit</span>
                      </span>
                    )}
                    {t.status === "Completed" && (
                      <span className="inline-flex items-center gap-1 rounded bg-[#ddf7ec] text-[#0e6b4c] border border-[#99d8b5] px-1.5 py-0.5 text-[10px] font-sans font-medium">
                        <CheckCircle2 className="h-3 w-3" />
                        <span>Delivered</span>
                      </span>
                    )}
                    {t.status === "Cancelled" && (
                      <span className="inline-flex items-center gap-1 rounded bg-[#f6dfe1] text-[#8b1e2b] border border-[#e2b4b4] px-1.5 py-0.5 text-[10px] font-sans font-medium">
                        <span>Cancelled</span>
                      </span>
                    )}
                  </td>

                  {/* Action */}
                  <td className="px-3.5 py-2 text-right">
                    <div className="flex items-center justify-end gap-1 font-sans">
                      {t.status === "In Transit" && (
                        <button
                          onClick={() => handleUpdateTransferStatus(t.id, "Completed")}
                          className="rounded bg-[#ddf7ec] text-[#0e6b4c] border border-[#99d8b5] px-2 py-0.5 text-[10px] font-medium hover:bg-[#cdebd5] transition-colors cursor-pointer"
                        >
                          Mark Delivered
                        </button>
                      )}
                      <button
                        onClick={() => handleDeleteTransfer(t.id, t.transferNumber)}
                        className="rounded p-1 text-[#5c7899] hover:text-[#8b1e2b] hover:bg-[#f6dfe1] transition-colors cursor-pointer"
                        title="Delete challan"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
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
      <div className="border-t border-[#cbd5e1] px-4 py-2 bg-[#f4f5f7] flex items-center justify-between text-xs text-[#456080] font-mono">
        <div className="flex items-center gap-3">
          <span>{PAGE_SIZE} rows / page</span>
          <span className="text-[#b9cde2]">|</span>
          <span className="text-[#0e6b4c] font-medium">{transfers.length} total transfers recorded</span>
        </div>

        <div className="flex items-center gap-2 font-sans text-xs text-[#456080]">
          <span>Compliant with Indian GST E-way delivery requirements</span>
        </div>
      </div>

      {/* CREATE TRANSFER MODAL */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#14263b]/35 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="w-full max-w-lg rounded-[3px] bg-white shadow-xl border border-[#cbd5e1] overflow-hidden flex flex-col">
            <div className="flex items-center justify-between border-b border-[#96410f] px-5 py-3.5 bg-[#b85418] text-white">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded bg-[#eef7fc] text-[#b85418] border border-[#cbd5e1]">
                  <Truck className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-medium text-white">New Stock Transfer Challan</h3>
                  <p className="text-[11px] text-[#3f5e84]">Dispatch stock between warehouses and retail stores</p>
                </div>
              </div>
              <button
                onClick={() => setModalOpen(false)}
                className="rounded p-1 text-white/85 hover:bg-white/15 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateTransfer} className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-[#991b1b]">Source Location</label>
                  <SearchableDropdown
                    value={sourceName}
                    onChange={(val) => setSourceName(val)}
                    searchPlaceholder="Search source..."
                    options={allLocations.map((l) => ({
                      value: l.name,
                      label: `${l.type === "warehouse" ? "🏢 WH: " : "🏪 Store: "}${l.name}`,
                    }))}
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium text-[#991b1b]">Destination Location</label>
                  <SearchableDropdown
                    value={destinationName}
                    onChange={(val) => setDestinationName(val)}
                    searchPlaceholder="Search destination..."
                    options={allLocations.map((l) => ({
                      value: l.name,
                      label: `${l.type === "warehouse" ? "🏢 WH: " : "🏪 Store: "}${l.name}`,
                    }))}
                  />
                </div>
              </div>

              {/* Transit Details */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-[#991b1b]">Vehicle / Driver Reg No</label>
                  <input
                    type="text"
                    value={vehicleNo}
                    onChange={(e) => setVehicleNo(e.target.value)}
                    className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-2 text-xs text-[#0f172a] uppercase font-mono focus:border-[#0284c7] focus:outline-hidden"
                    placeholder="e.g. AP-16-TX-9982"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-[#991b1b]">E-Way Bill No (Optional)</label>
                  <input
                    type="text"
                    value={eWayBill}
                    onChange={(e) => setEWayBill(e.target.value)}
                    className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-2 text-xs text-[#0f172a] font-mono focus:border-[#0284c7] focus:outline-hidden"
                    placeholder="e.g. 241908221804"
                  />
                </div>
              </div>

              {/* Items */}
              <div className="space-y-2">
                <label className="block text-xs font-medium text-[#991b1b]">Stock Items to Transfer</label>
                {catalogProducts.length > 0 ? (
                  <div className="space-y-2 border border-[#cbd5e1] rounded p-3 bg-[#f4f5f7]">
                    {lineItems.map((item, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <SearchableDropdown
                          size="sm"
                          className="flex-1"
                          value={item.productId}
                          onChange={(val) => {
                            const selectedProd = catalogProducts.find((p) => p.id === val);
                            if (selectedProd) {
                              const updated = [...lineItems];
                              updated[idx] = {
                                ...updated[idx],
                                productId: selectedProd.id,
                                productTitle: selectedProd.title,
                                barcode: selectedProd.barcode,
                              };
                              setLineItems(updated);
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
                            const updated = [...lineItems];
                            updated[idx].quantity = val;
                            setLineItems(updated);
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
                <label className="block text-xs font-medium text-[#991b1b]">Dispatch Notes</label>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={2}
                  className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-2 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  placeholder="e.g. Fragile merchandise handled with care"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-[#dbe6f0]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded border border-[#cbd5e1] bg-[#f4f5f7] hover:bg-[#eef7fc] px-3.5 py-2 text-xs font-medium text-[#334155] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingTransfer}
                  className="flex items-center gap-1.5 rounded border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-4 py-2 text-xs font-medium text-white shadow-xs disabled:opacity-50 cursor-pointer"
                >
                  {savingTransfer ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                  <span>{savingTransfer ? "Dispatching..." : "Dispatch Transfer"}</span>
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
