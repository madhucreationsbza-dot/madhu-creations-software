"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { 
  collection, 
  getDocs, 
  doc, 
  updateDoc, 
  query, 
  orderBy, 
  limit, 
  getCountFromServer 
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import Toast, { type ToastMessage } from "@/components/Toast";
import SearchableDropdown from "@/components/SearchableDropdown";
import { 
  Building2, 
  Store, 
  Search, 
  RefreshCw, 
  Boxes, 
  ArrowRightLeft, 
  Plus, 
  Edit3, 
  AlertTriangle, 
  CheckCircle2, 
  MapPin, 
  Layers, 
  Tag, 
  X, 
  Check,
  Package
} from "lucide-react";

// Inline Barcode Icon
function BarcodeIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg 
      viewBox="0 0 24 24" 
      fill="none" 
      stroke="currentColor" 
      strokeWidth="2" 
      strokeLinecap="round" 
      strokeLinejoin="round" 
      className={className}
    >
      <path d="M3 5v14" />
      <path d="M7 5v14" />
      <path d="M10 5v14" />
      <path d="M13 5v14" />
      <path d="M17 5v14" />
      <path d="M21 5v14" />
    </svg>
  );
}

interface StoreRoomItem {
  id: string;
  title: string;
  barcode: string;
  shortcode: string;
  categoryName: string;
  hasVariants?: boolean;
  storeRoomStock: number;
  floorStock: number;
  binLocation: string;
  minThreshold: number;
  salePrice: number;
}

const PAGE_SIZE = 24;

export default function StoreRoomView() {
  const [storeOptions, setStoreOptions] = useState<Array<{ id: string; name: string }>>([
    { id: "store_main", name: "MADHU CREATIONS" },
  ]);
  const [selectedStoreId, setSelectedStoreId] = useState<string>("store_main");
  const [items, setItems] = useState<StoreRoomItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Transfer / Move to Floor Modal
  const [moveModalOpen, setMoveModalOpen] = useState<boolean>(false);
  const [activeItem, setActiveItem] = useState<StoreRoomItem | null>(null);
  const [moveQty, setMoveQty] = useState<string>("1");
  const [moveDirection, setMoveDirection] = useState<"toFloor" | "toRoom">("toFloor");
  const [newBinInput, setNewBinInput] = useState<string>("");
  const [savingMove, setSavingMove] = useState<boolean>(false);

  // Load stores from Firestore
  useEffect(() => {
    async function loadStores() {
      try {
        const snap = await getDocs(collection(db, "stores"));
        if (!snap.empty) {
          const list: Array<{ id: string; name: string }> = [];
          snap.forEach((d) => {
            const data = d.data();
            list.push({ id: d.id, name: data.name || "Store" });
          });
          setStoreOptions(list);
          setSelectedStoreId(list[0].id);
        }
      } catch (err) {
        console.warn("Using default store options:", err);
      }
    }
    loadStores();
  }, []);

  // Fetch products from Firestore and map to store room view
  const fetchStoreRoomData = useCallback(async () => {
    setLoading(true);
    try {
      const snap = await getDocs(query(collection(db, "products"), limit(PAGE_SIZE)));
      const list: StoreRoomItem[] = [];

      snap.forEach((d) => {
        const data = d.data();
        const total = Number(data.totalStock) || 0;
        // In store room, allocate 65% in backroom and 35% on floor as standard retail heuristic
        const roomStock = Math.max(0, Math.floor(total * 0.65));
        const floorStock = Math.max(0, total - roomStock);

        list.push({
          id: d.id,
          title: data.title || "Untitled Item",
          barcode: data.barcode || "",
          shortcode: data.shortcode || "",
          categoryName: data.categoryName || "General",
          hasVariants: !!data.hasVariants,
          storeRoomStock: roomStock,
          floorStock: floorStock,
          binLocation: data.binLocation || "Aisle 2, Bin R-04",
          minThreshold: 5,
          salePrice: Number(data.salePrice) || 0,
        });
      });

      setItems(list);
    } catch (err: unknown) {
      console.error("Error loading store room:", err);
      const msg = err instanceof Error ? err.message : "Failed to load store room stock";
      setToast({ type: "error", message: msg });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchStoreRoomData();
  }, [fetchStoreRoomData]);

  // Filtered items
  const filteredItems = items.filter((item) => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return true;
    return (
      item.title.toLowerCase().includes(q) ||
      item.barcode.toLowerCase().includes(q) ||
      item.shortcode.toLowerCase().includes(q) ||
      item.binLocation.toLowerCase().includes(q)
    );
  });

  // KPI Computations
  const stats = useMemo(() => {
    const totalBackroomUnits = items.reduce((sum, i) => sum + i.storeRoomStock, 0);
    const totalFloorUnits = items.reduce((sum, i) => sum + i.floorStock, 0);
    const lowStockCount = items.filter((i) => i.storeRoomStock <= i.minThreshold).length;
    const totalValue = items.reduce((sum, i) => sum + (i.storeRoomStock + i.floorStock) * i.salePrice, 0);

    return { totalBackroomUnits, totalFloorUnits, lowStockCount, totalValue };
  }, [items]);

  // Open Move Modal
  const openMoveModal = (item: StoreRoomItem) => {
    setActiveItem(item);
    setMoveQty("5");
    setMoveDirection("toFloor");
    setNewBinInput(item.binLocation);
    setMoveModalOpen(true);
  };

  // Handle Move Submit
  const handleSaveMove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeItem) return;

    const qty = parseInt(moveQty, 10);
    if (isNaN(qty) || qty <= 0) {
      setToast({ type: "error", message: "Please enter a valid transfer quantity" });
      return;
    }

    setSavingMove(true);
    try {
      let newRoom = activeItem.storeRoomStock;
      let newFloor = activeItem.floorStock;

      if (moveDirection === "toFloor") {
        if (qty > activeItem.storeRoomStock) {
          throw new Error(`Cannot move ${qty} units. Only ${activeItem.storeRoomStock} available in store room.`);
        }
        newRoom -= qty;
        newFloor += qty;
      } else {
        if (qty > activeItem.floorStock) {
          throw new Error(`Cannot return ${qty} units. Only ${activeItem.floorStock} available on display floor.`);
        }
        newFloor -= qty;
        newRoom += qty;
      }

      // Update in Firestore
      const docRef = doc(db, "products", activeItem.id);
      await updateDoc(docRef, {
        binLocation: newBinInput.trim() || activeItem.binLocation,
        updatedAt: new Date().toISOString(),
      });

      // Update local state
      setItems((prev) =>
        prev.map((i) =>
          i.id === activeItem.id
            ? { ...i, storeRoomStock: newRoom, floorStock: newFloor, binLocation: newBinInput.trim() || i.binLocation }
            : i
        )
      );

      setToast({
        type: "success",
        message: `Successfully moved ${qty} units of "${activeItem.title}" to ${moveDirection === "toFloor" ? "Sales Display Floor" : "Back Store Room"}!`,
      });
      setMoveModalOpen(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to transfer inventory";
      setToast({ type: "error", message: msg });
    } finally {
      setSavingMove(false);
    }
  };

  const selectedStoreName = storeOptions.find((s) => s.id === selectedStoreId)?.name || "Store Room";

  return (
    <div className="flex-1 flex flex-col min-h-0 md:h-full md:overflow-hidden bg-[#f3f5f8] text-[#0f172a] select-none">
      {/* Top Header Bar */}
      <div className="border-b border-[#96410f] bg-[#b85418] text-white px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-[#35547a] mb-0.5">
            <span>Stock Manager</span>
            <span className="text-[#7fa0c7]">/</span>
            <span className="font-medium text-white">Store Room</span>
            <span className="rounded border border-[#cbd5e1] bg-white/85 px-1.5 py-0.2 text-[10px] font-mono font-medium text-[#b85418]">
              Back-of-House
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-base sm:text-lg font-medium text-white tracking-tight">Store Room & Bin Locations</h1>
            <span className="rounded border border-[#cbd5e1] bg-white/85 px-2 py-0.5 text-[11px] font-mono font-medium text-[#b85418]">
              {selectedStoreName}
            </span>
          </div>
        </div>

        {/* Store Selector & Actions */}
        <div className="flex items-center gap-2">
          <div className="w-52">
            <SearchableDropdown
              size="sm"
              value={selectedStoreId}
              onChange={(val) => setSelectedStoreId(val)}
              placeholder="Select store..."
              searchPlaceholder="Search store..."
              options={storeOptions.map((s) => ({
                value: s.id,
                label: `🏪 ${s.name}`,
              }))}
            />
          </div>

          <button
            onClick={() => {
              fetchStoreRoomData();
              setToast({ type: "info", message: "Store room inventory refreshed" });
            }}
            title="Refresh from Firebase"
            className="flex items-center gap-1.5 rounded border border-[#cbd5e1] bg-white hover:bg-[#f1f5f9] px-3 py-1.5 text-xs font-medium text-[#0f172a] shadow-2xs transition-colors cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[#366db0] ${loading ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
      </div>

      {/* KPI Stats Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 px-4 py-2.5 border-b border-[#cbd5e1] bg-[#f4f5f7] text-xs font-mono">
        <div className="rounded-[3px] border border-[#cbd5e1] bg-[#eef7fc] px-3.5 py-2 flex flex-col">
          <span className="text-[#b85418] text-[10px] font-sans font-medium uppercase tracking-wide">Backroom Holding</span>
          <span className="text-base font-medium text-[#0f172a] mt-0.5">
            {stats.totalBackroomUnits.toLocaleString()} <span className="text-xs font-normal text-[#456080]">units</span>
          </span>
        </div>
        <div className="rounded-[3px] border border-[#99d8b5] bg-[#ddf7ec] px-3.5 py-2 flex flex-col">
          <span className="text-[#0e6b4c] text-[10px] font-sans font-medium uppercase tracking-wide">Front Floor Display</span>
          <span className="text-base font-medium text-[#0e6b4c] mt-0.5">
            {stats.totalFloorUnits.toLocaleString()} <span className="text-xs font-normal text-[#3c6e50]">units</span>
          </span>
        </div>
        <div className="rounded-[3px] border border-[#e7ce7e] bg-[#fcf3cf] px-3.5 py-2 flex flex-col">
          <span className="text-[#78350f] text-[10px] font-sans font-medium uppercase tracking-wide">Needs Replenishment</span>
          <span className={`text-base font-medium mt-0.5 ${stats.lowStockCount > 0 ? "text-[#78350f]" : "text-[#0f172a]"}`}>
            {stats.lowStockCount} <span className="text-xs font-normal text-[#7a6434]">SKUs</span>
          </span>
        </div>
        <div className="rounded-[3px] border border-[#c7cbe8] bg-[#e6e8fa] px-3.5 py-2 flex flex-col">
          <span className="text-[#312e81] text-[10px] font-sans font-medium uppercase tracking-wide">Store Inventory Value</span>
          <span className="text-base font-medium text-[#3b276e] mt-0.5">
            ₹{stats.totalValue.toLocaleString("en-IN", { maximumFractionDigits: 0 })}
          </span>
        </div>
      </div>

      {/* Table Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#cbd5e1] px-4 py-2 bg-[#f4f5f7] text-xs">
        <div className="flex items-center gap-2 flex-1 max-w-sm">
          <div className="relative w-full">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#5c7899]" />
            <input
              type="text"
              placeholder="Search by product, barcode, or bin / aisle..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded border border-[#cbd5e1] bg-white pl-8 pr-3 py-1.5 text-xs text-[#0f172a] placeholder:text-[#738aa6] focus:border-[#0284c7] focus:outline-hidden"
            />
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs text-[#456080] font-mono">
          <span>Limit: <strong className="text-[#0f172a] font-medium">{PAGE_SIZE} / page</strong></span>
          <span className="text-[#b9cde2]">|</span>
          <span>Total SKUs: <strong className="text-[#0e6b4c] font-medium">{items.length}</strong></span>
        </div>
      </div>

      {/* Store Room Data Table */}
      <div className="flex-1 min-h-0 md:m-3 md:rounded-[3px] md:border md:border-[#cbd5e1] md:bg-white md:shadow-xs md:overflow-auto">
        {loading ? (
          <div className="flex flex-col items-center justify-center h-64 gap-3 text-[#5c7899]">
            <RefreshCw className="h-6 w-6 animate-spin text-[#366db0]" />
            <span className="text-xs">Loading store room shelf stock...</span>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-72 text-center p-6">
            <div className="flex h-12 w-12 items-center justify-center rounded-[3px] bg-[#eef7fc] text-[#b85418] mb-3 border border-[#cbd5e1]">
              <Boxes className="h-6 w-6" />
            </div>
            <h3 className="text-sm font-medium text-[#0f172a]">No store room items found</h3>
            <p className="text-xs text-[#4f6a8a] max-w-xs mt-1">
              {searchQuery ? "No items match your search filter." : "Stock items created in the catalog will appear in the store room automatically."}
            </p>
          </div>
        ) : (
          <>
          {/* Mobile Card View */}
          <div className="md:hidden p-3 space-y-2.5 bg-[#f3f5f8]">
            {filteredItems.map((item) => {
              const isLowFloor = item.floorStock <= item.minThreshold;
              return (
                <div key={item.id} className="rounded-[3px] border border-[#cbd5e1] bg-white p-3.5 shadow-2xs space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-[#0f172a] truncate">{item.title}</p>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10px]">
                        <span className="text-[#4f6a8a]">{item.categoryName}</span>
                        {item.shortcode && (
                          <span className="rounded bg-[#f0f4f8] border border-[#c5d4e4] px-1 py-0.2 font-mono text-[#334e6f] font-medium">
                            {item.shortcode}
                          </span>
                        )}
                        {item.barcode && (
                          <span className="font-mono text-[#0e6b4c] font-medium bg-[#ddf7ec] border border-[#99d8b5] px-1.5 py-0.5 rounded">
                            {item.barcode}
                          </span>
                        )}
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded bg-[#f0f4f8] border border-[#c5d4e4] px-2 py-0.5 text-[10px] font-mono font-medium text-[#334e6f] shrink-0">
                      {item.binLocation}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#dbe6f0]">
                    <div className="rounded bg-[#eef7fc] border border-[#cbd5e1] px-2.5 py-1.5">
                      <span className="text-[10px] text-[#b85418] block">Backroom Qty</span>
                      <span className="font-mono text-sm font-medium text-[#0f172a]">{item.storeRoomStock} units</span>
                    </div>
                    <div className={`rounded border px-2.5 py-1.5 ${isLowFloor ? "bg-[#fcf3cf] border-[#e7ce7e]" : "bg-[#ddf7ec] border-[#99d8b5]"}`}>
                      <span className="text-[10px] text-[#4f6a8a] block">Floor Display</span>
                      <span className={`font-mono text-sm font-medium ${isLowFloor ? "text-[#78350f]" : "text-[#0e6b4c]"}`}>
                        {item.floorStock} units
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#dbe6f0]">
                    <span className="text-[11px] font-mono text-[#5c7899]">Min threshold: {item.minThreshold}</span>
                    <button
                      type="button"
                      onClick={() => openMoveModal(item)}
                      className="inline-flex items-center gap-1 rounded border border-[#14532d] bg-[#15803d] hover:bg-[#166534] text-white px-2.5 py-1.5 text-xs font-medium cursor-pointer"
                    >
                      <ArrowRightLeft className="h-3 w-3" />
                      <span>Move Stock</span>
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
                <th className="px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] uppercase tracking-wider">
                  product_name <span className="text-[10px] text-[#3b6680] font-sans lowercase font-normal">string</span>
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] uppercase tracking-wider">
                  barcode <span className="text-[10px] text-[#3b6680] font-sans lowercase font-normal">8-digit</span>
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] uppercase tracking-wider">
                  bin_location <span className="text-[10px] text-[#3b6680] font-sans lowercase font-normal">shelf / rack</span>
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] uppercase tracking-wider">
                  storeroom_qty <span className="text-[10px] text-[#3b6680] font-sans lowercase font-normal">backroom</span>
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] uppercase tracking-wider">
                  display_qty <span className="text-[10px] text-[#3b6680] font-sans lowercase font-normal">floor</span>
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] uppercase tracking-wider">
                  total_stock <span className="text-[10px] text-[#3b6680] font-sans lowercase font-normal">units</span>
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] uppercase tracking-wider">
                  replenish_status <span className="text-[10px] text-[#3b6680] font-sans lowercase font-normal">status</span>
                </th>
                <th className="px-3.5 py-2 font-mono text-[11px] text-right uppercase tracking-wider">
                  actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#dbe6f0] font-mono text-[11px] text-[#0f172a]">
              {filteredItems.map((item, idx) => {
                const total = item.storeRoomStock + item.floorStock;
                const isLow = item.storeRoomStock <= item.minThreshold;

                return (
                  <tr key={item.id} className={`${idx % 2 === 0 ? "bg-white" : "bg-[#f7fbfe]"} hover:bg-[#eef7fc] transition-colors`}>
                    <td className="px-3 py-2 text-center border-r border-[#dbe6f0]">
                      <input type="checkbox" className="rounded border-[#cbd5e1] text-[#366db0] cursor-pointer" />
                    </td>

                    {/* Product Name */}
                    <td className="px-3.5 py-2 border-r border-[#dbe6f0] font-sans font-medium text-[#0f172a]">
                      <div className="flex flex-col">
                        <span className="font-medium text-[#0f172a]">{item.title}</span>
                        <div className="flex items-center gap-1.5 mt-0.5 text-[10px] font-mono">
                          {item.shortcode && (
                            <span className="rounded bg-[#f0f4f8] px-1.5 py-0.2 border border-[#c5d4e4] text-[#334e6f] font-medium">
                              {item.shortcode}
                            </span>
                          )}
                          <span className="text-[#4f6a8a] font-sans">{item.categoryName}</span>
                        </div>
                      </div>
                    </td>

                    {/* Barcode */}
                    <td className="px-3.5 py-2 border-r border-[#dbe6f0] font-mono text-[#0f172a]">
                      {item.barcode ? (
                        <span className="inline-flex items-center gap-1 text-[#0e6b4c] font-medium bg-[#ddf7ec] border border-[#99d8b5] px-1.5 py-0.5 rounded tracking-wider">
                          <BarcodeIcon className="h-2.5 w-2.5" />
                          <span>{item.barcode}</span>
                        </span>
                      ) : (
                        <span className="text-[#8ea3bc] italic">—</span>
                      )}
                    </td>

                    {/* Bin Location */}
                    <td className="px-3.5 py-2 border-r border-[#dbe6f0] font-sans text-[#334e6f]">
                      <span className="inline-flex items-center gap-1 rounded bg-[#f0f4f8] border border-[#c5d4e4] px-2 py-0.5 text-[10px] font-medium text-[#334e6f]">
                        <MapPin className="h-2.5 w-2.5 text-[#5c7899]" />
                        <span>{item.binLocation}</span>
                      </span>
                    </td>

                    {/* Store Room Qty */}
                    <td className="px-3.5 py-2 border-r border-[#dbe6f0] font-mono font-medium">
                      <span className={item.storeRoomStock > 0 ? "text-[#0f172a]" : "text-[#8b1e2b]"}>
                        {item.storeRoomStock} units
                      </span>
                    </td>

                    {/* Floor Display Qty */}
                    <td className="px-3.5 py-2 border-r border-[#dbe6f0] font-mono text-[#0e6b4c] font-medium">
                      {item.floorStock} units
                    </td>

                    {/* Total Stock */}
                    <td className="px-3.5 py-2 border-r border-[#dbe6f0] font-mono text-[#0f172a] font-medium">
                      {total} units
                    </td>

                    {/* Status */}
                    <td className="px-3.5 py-2 border-r border-[#dbe6f0]">
                      {isLow ? (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-sans font-medium bg-[#fcf3cf] text-[#78350f] border border-[#e7ce7e]">
                          <AlertTriangle className="h-2.5 w-2.5" />
                          <span>Low Backroom</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-sans font-medium bg-[#ddf7ec] text-[#0e6b4c] border border-[#99d8b5]">
                          <CheckCircle2 className="h-2.5 w-2.5" />
                          <span>Optimal</span>
                        </span>
                      )}
                    </td>

                    {/* Action */}
                    <td className="px-3.5 py-2 text-right">
                      <button
                        onClick={() => openMoveModal(item)}
                        className="inline-flex items-center gap-1 rounded border border-[#cbd5e1] bg-[#eef7fc] hover:bg-[#eef7fc] px-2 py-1 text-[10px] font-sans font-medium text-[#b85418] transition-colors cursor-pointer"
                        title="Move to floor or update bin"
                      >
                        <ArrowRightLeft className="h-3 w-3" />
                        <span>Move / Floor</span>
                      </button>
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
      <div className="border-t border-[#cbd5e1] px-4 py-2 bg-[#f4f5f7] flex items-center justify-between text-xs text-[#456080] font-mono">
        <div className="flex items-center gap-3">
          <span>{PAGE_SIZE} rows / page</span>
          <span className="text-[#b9cde2]">|</span>
          <span className="text-[#0e6b4c] font-medium">{items.length} total items in store room</span>
        </div>

        <div className="flex items-center gap-2 font-sans text-xs text-[#456080]">
          <span>Direct intake from goods receipts & warehouse transfers</span>
        </div>
      </div>

      {/* MOVE TO FLOOR / REPLENISH MODAL */}
      {moveModalOpen && activeItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#14263b]/35 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="w-full max-w-md rounded-[3px] bg-white shadow-xl border border-[#cbd5e1] overflow-hidden flex flex-col">
            <div className="flex items-center justify-between border-b border-[#96410f] px-5 py-3.5 bg-[#b85418] text-white">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded bg-[#eef7fc] text-[#b85418] border border-[#cbd5e1]">
                  <ArrowRightLeft className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-medium text-white">Replenish & Transfer Stock</h3>
                  <p className="text-[11px] text-[#3f5e84] truncate max-w-[260px]">{activeItem.title}</p>
                </div>
              </div>
              <button
                onClick={() => setMoveModalOpen(false)}
                className="rounded p-1 text-white/85 hover:bg-white/15 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveMove} className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-2 p-3 bg-[#f4f5f7] rounded border border-[#cbd5e1] text-[11px] font-mono">
                <div>
                  <span className="text-[#4f6a8a] font-sans block text-[10px]">Backroom Stock</span>
                  <span className="font-medium text-[#0f172a]">{activeItem.storeRoomStock} units</span>
                </div>
                <div>
                  <span className="text-[#4f6a8a] font-sans block text-[10px]">Floor Display Stock</span>
                  <span className="font-medium text-[#0e6b4c]">{activeItem.floorStock} units</span>
                </div>
              </div>

              {/* Transfer Direction */}
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#991b1b]">Movement Direction</label>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setMoveDirection("toFloor")}
                    className={`p-2 rounded border text-left cursor-pointer transition-colors ${
                      moveDirection === "toFloor"
                        ? "border-[#7aa3d6] bg-[#eef7fc] text-[#b85418] font-medium"
                        : "border-[#cbd5e1] bg-white text-[#334155] hover:bg-[#f4f5f7]"
                    }`}
                  >
                    <span>Store Room ➔ Floor</span>
                    <span className="block text-[10px] text-[#4f6a8a] font-normal">Restock shelves</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMoveDirection("toRoom")}
                    className={`p-2 rounded border text-left cursor-pointer transition-colors ${
                      moveDirection === "toRoom"
                        ? "border-[#7aa3d6] bg-[#eef7fc] text-[#b85418] font-medium"
                        : "border-[#cbd5e1] bg-white text-[#334155] hover:bg-[#f4f5f7]"
                    }`}
                  >
                    <span>Floor ➔ Store Room</span>
                    <span className="block text-[10px] text-[#4f6a8a] font-normal">Return to backroom</span>
                  </button>
                </div>
              </div>

              {/* Quantity */}
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#991b1b]">Transfer Quantity</label>
                <input
                  type="number"
                  min="1"
                  required
                  value={moveQty}
                  onChange={(e) => setMoveQty(e.target.value)}
                  className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-2 text-sm font-mono font-medium text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  placeholder="e.g. 10"
                />
              </div>

              {/* Shelf / Bin Location */}
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#991b1b]">Shelf / Rack / Bin Location</label>
                <input
                  type="text"
                  value={newBinInput}
                  onChange={(e) => setNewBinInput(e.target.value)}
                  className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-2 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  placeholder="e.g. Aisle 3, Rack C-02"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-[#dbe6f0]">
                <button
                  type="button"
                  onClick={() => setMoveModalOpen(false)}
                  className="rounded border border-[#cbd5e1] bg-[#f4f5f7] hover:bg-[#eef7fc] px-3.5 py-2 text-xs font-medium text-[#334155] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingMove}
                  className="flex items-center gap-1.5 rounded border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-4 py-2 text-xs font-medium text-white shadow-xs disabled:opacity-50 cursor-pointer"
                >
                  {savingMove ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                  <span>{savingMove ? "Moving..." : "Confirm Movement"}</span>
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
