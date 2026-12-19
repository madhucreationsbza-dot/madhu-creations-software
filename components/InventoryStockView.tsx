"use client";

import { useState, useEffect, useCallback, useMemo, Fragment } from "react";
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
  Warehouse, 
  Store, 
  Search, 
  RefreshCw, 
  ChevronDown, 
  ChevronRight, 
  Plus, 
  Minus, 
  Edit3, 
  Sliders, 
  Boxes, 
  PackageCheck, 
  AlertTriangle,
  ArrowUpDown,
  X,
  Check,
  Building2,
  Tag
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

export interface StoreStockAllocation {
  locationId: string;
  locationName: string;
  type: "store" | "warehouse";
  quantity: number;
}

export interface ProductVariantItem {
  id: string;
  name: string;
  color?: string;
  size?: string;
  barcode?: string;
  shortcode?: string;
  inventory?: StoreStockAllocation[];
  totalStock?: number;
  salePrice?: number;
}

export interface InventoryProductItem {
  id: string;
  title: string;
  categoryName?: string;
  shortcode?: string;
  barcode?: string;
  sku?: string;
  hasVariants?: boolean;
  totalStock?: number;
  inventory?: StoreStockAllocation[];
  variants?: ProductVariantItem[];
  status?: string;
  createdAt?: string;
}

export interface LocationCol {
  id: string;
  name: string;
  type: "warehouse" | "store";
}

const PAGE_SIZE = 24;

export default function InventoryStockView() {
  const [products, setProducts] = useState<InventoryProductItem[]>([]);
  const [locations, setLocations] = useState<LocationCol[]>([]);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [expandedProductIds, setExpandedProductIds] = useState<Set<string>>(new Set());

  // Toast State
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Quick Adjust Modal State
  const [adjustModalOpen, setAdjustModalOpen] = useState(false);
  const [adjustingProduct, setAdjustingProduct] = useState<InventoryProductItem | null>(null);
  const [adjustingVariant, setAdjustingVariant] = useState<ProductVariantItem | null>(null);
  const [adjustLocationId, setAdjustLocationId] = useState<string>("");
  const [adjustQtyInput, setAdjustQtyInput] = useState<string>("");
  const [adjustMode, setAdjustMode] = useState<"set" | "add">("set");
  const [savingAdjust, setSavingAdjust] = useState<boolean>(false);

  // Fetch Locations (Warehouses + Stores)
  const fetchLocations = useCallback(async () => {
    try {
      const locs: LocationCol[] = [];

      // 1. Fetch Warehouses
      try {
        const whSnap = await getDocs(collection(db, "warehouses"));
        whSnap.forEach((d) => {
          const data = d.data();
          locs.push({
            id: d.id,
            name: data.name || "Main Warehouse",
            type: "warehouse",
          });
        });
      } catch (err) {
        console.warn("Error fetching warehouses:", err);
      }

      // 2. Fetch Stores
      try {
        const storeSnap = await getDocs(collection(db, "stores"));
        storeSnap.forEach((d) => {
          const data = d.data();
          locs.push({
            id: d.id,
            name: data.name || "Retail Store",
            type: "store",
          });
        });
      } catch (err) {
        console.warn("Error fetching stores:", err);
      }

      // Fallback defaults if database hasn't populated stores/warehouses yet
      if (locs.length === 0) {
        locs.push(
          { id: "wh_central", name: "Central Warehouse", type: "warehouse" },
          { id: "store_main", name: "MADHU CREATIONS", type: "store" }
        );
      }

      setLocations(locs);
      if (locs.length > 0 && !adjustLocationId) {
        setAdjustLocationId(locs[0].id);
      }
    } catch (err) {
      console.error("Failed to load locations:", err);
    }
  }, [adjustLocationId]);

  // Fetch Total Count
  const fetchTotalCount = useCallback(async () => {
    try {
      const coll = collection(db, "products");
      const snapshot = await getCountFromServer(coll);
      setTotalCount(snapshot.data().count);
    } catch (err) {
      console.warn("Fallback count for inventory:", err);
      try {
        const snap = await getDocs(collection(db, "products"));
        setTotalCount(snap.size);
      } catch (e) {
        console.error("Count fallback failed:", e);
      }
    }
  }, []);

  // Fetch Products
  const fetchProducts = useCallback(async () => {
    setLoading(true);
    try {
      const coll = collection(db, "products");
      let snap;
      try {
        snap = await getDocs(query(coll, orderBy("createdAt", "desc"), limit(PAGE_SIZE)));
      } catch {
        snap = await getDocs(query(coll, limit(PAGE_SIZE)));
      }

      const items: InventoryProductItem[] = [];
      snap.forEach((d) => {
        const data = d.data();
        items.push({
          id: d.id,
          title: data.title || "Untitled Product",
          categoryName: data.categoryName || "General",
          shortcode: data.shortcode || "",
          barcode: data.barcode || "",
          sku: data.sku || "",
          hasVariants: !!data.hasVariants,
          totalStock: data.totalStock ?? 0,
          inventory: Array.isArray(data.inventory) ? data.inventory : [],
          variants: Array.isArray(data.variants) ? data.variants : [],
          status: data.status || "Active",
          createdAt: data.createdAt || "",
        });
      });

      setProducts(items);

      // Auto-expand products with variants by default
      const withVariants = new Set<string>();
      items.forEach((p) => {
        if (p.hasVariants && p.variants && p.variants.length > 0) {
          withVariants.add(p.id);
        }
      });
      setExpandedProductIds(withVariants);
    } catch (err: unknown) {
      console.error("Error loading products for inventory:", err);
      const msg = err instanceof Error ? err.message : "Failed to load stock data";
      setToast({ type: "error", message: msg });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchLocations();
    fetchTotalCount();
    fetchProducts();
  }, [fetchLocations, fetchTotalCount, fetchProducts]);

  // Toggle variant rows
  const toggleExpand = (productId: string) => {
    setExpandedProductIds((prev) => {
      const next = new Set(prev);
      if (next.has(productId)) next.delete(productId);
      else next.add(productId);
      return next;
    });
  };

  // Helper to extract stock for a specific location
  const getLocationStock = (
    inventory: StoreStockAllocation[] | undefined,
    loc: LocationCol,
    fallbackTotal?: number
  ): number => {
    if (inventory && Array.isArray(inventory) && inventory.length > 0) {
      // Match by ID first, then by name
      const match = inventory.find(
        (item) => item.locationId === loc.id || item.locationName.toLowerCase() === loc.name.toLowerCase()
      );
      if (match) return match.quantity || 0;
      // If inventory has allocations for other locations, this one is 0
      const totalAllocated = inventory.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
      if (totalAllocated > 0) return 0;
    }
    // If completely unallocated and product has totalStock, show in primary warehouse
    if (fallbackTotal && fallbackTotal > 0 && locations.length > 0) {
      if (loc.id === locations[0].id) {
        return fallbackTotal;
      }
    }
    return 0;
  };

  // Calculate sum of stock across all locations for display
  const calculateTotalStock = (inventory: StoreStockAllocation[] | undefined, fallback = 0): number => {
    if (!inventory || !Array.isArray(inventory) || inventory.length === 0) return fallback;
    return inventory.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
  };

  // Categories list for filter
  const categoriesList = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      if (p.categoryName) set.add(p.categoryName);
    });
    return Array.from(set);
  }, [products]);

  // Filtered products
  const filteredProducts = products.filter((p) => {
    const q = searchQuery.toLowerCase().trim();
    const matchesSearch =
      !q ||
      p.title.toLowerCase().includes(q) ||
      p.barcode?.toLowerCase().includes(q) ||
      p.shortcode?.toLowerCase().includes(q) ||
      p.sku?.toLowerCase().includes(q) ||
      p.variants?.some(
        (v) =>
          v.name.toLowerCase().includes(q) ||
          v.barcode?.toLowerCase().includes(q) ||
          v.shortcode?.toLowerCase().includes(q)
      );

    const matchesCategory =
      selectedCategory === "all" || p.categoryName === selectedCategory;

    return matchesSearch && matchesCategory;
  });

  // Calculate grand total units across all loaded products
  const grandTotalUnits = useMemo(() => {
    return products.reduce((acc, p) => acc + (p.totalStock || 0), 0);
  }, [products]);

  // Open Adjust Modal
  const openAdjustModal = (product: InventoryProductItem, variant?: ProductVariantItem) => {
    setAdjustingProduct(product);
    setAdjustingVariant(variant || null);
    const targetInv = variant ? variant.inventory : product.inventory;
    const initialLoc = locations[0]?.id || "";
    setAdjustLocationId(initialLoc);

    const currentQty = getLocationStock(
      targetInv,
      locations.find((l) => l.id === initialLoc) || locations[0]
    );
    setAdjustQtyInput(currentQty.toString());
    setAdjustMode("set");
    setAdjustModalOpen(true);
  };

  // Save Stock Adjustment directly to Firestore
  const handleSaveStockAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustingProduct) return;

    const targetLoc = locations.find((l) => l.id === adjustLocationId);
    if (!targetLoc) {
      setToast({ type: "error", message: "Please select a valid warehouse or store" });
      return;
    }

    const inputNum = parseInt(adjustQtyInput, 10);
    if (isNaN(inputNum) || inputNum < 0) {
      setToast({ type: "error", message: "Please enter a valid non-negative quantity" });
      return;
    }

    setSavingAdjust(true);
    try {
      const productRef = doc(db, "products", adjustingProduct.id);

      if (!adjustingVariant) {
        // Simple product adjustment
        const currentInv = Array.isArray(adjustingProduct.inventory)
          ? [...adjustingProduct.inventory]
          : [];
        
        const locIndex = currentInv.findIndex(
          (i) => i.locationId === targetLoc.id || i.locationName.toLowerCase() === targetLoc.name.toLowerCase()
        );

        let newQty = inputNum;
        if (adjustMode === "add") {
          const prevQty = locIndex >= 0 ? currentInv[locIndex].quantity : 0;
          newQty = Math.max(0, prevQty + inputNum);
        }

        if (locIndex >= 0) {
          currentInv[locIndex] = {
            ...currentInv[locIndex],
            quantity: newQty,
          };
        } else {
          currentInv.push({
            locationId: targetLoc.id,
            locationName: targetLoc.name,
            type: targetLoc.type,
            quantity: newQty,
          });
        }

        const newTotalStock = currentInv.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);

        await updateDoc(productRef, {
          inventory: currentInv,
          totalStock: newTotalStock,
          updatedAt: new Date().toISOString(),
        });

        // Update local state
        setProducts((prev) =>
          prev.map((p) =>
            p.id === adjustingProduct.id
              ? { ...p, inventory: currentInv, totalStock: newTotalStock }
              : p
          )
        );

        setToast({
          type: "success",
          message: `Updated ${targetLoc.name} stock to ${newQty} for "${adjustingProduct.title}"`,
        });
      } else {
        // Variant adjustment
        const updatedVariants = (adjustingProduct.variants || []).map((v) => {
          if (v.id !== adjustingVariant.id) return v;

          const currentInv = Array.isArray(v.inventory) ? [...v.inventory] : [];
          const locIndex = currentInv.findIndex(
            (i) => i.locationId === targetLoc.id || i.locationName.toLowerCase() === targetLoc.name.toLowerCase()
          );

          let newQty = inputNum;
          if (adjustMode === "add") {
            const prevQty = locIndex >= 0 ? currentInv[locIndex].quantity : 0;
            newQty = Math.max(0, prevQty + inputNum);
          }

          if (locIndex >= 0) {
            currentInv[locIndex] = {
              ...currentInv[locIndex],
              quantity: newQty,
            };
          } else {
            currentInv.push({
              locationId: targetLoc.id,
              locationName: targetLoc.name,
              type: targetLoc.type,
              quantity: newQty,
            });
          }

          const vTotal = currentInv.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
          return {
            ...v,
            inventory: currentInv,
            totalStock: vTotal,
          };
        });

        const overallTotal = updatedVariants.reduce((sum, v) => sum + (v.totalStock || 0), 0);

        await updateDoc(productRef, {
          variants: updatedVariants,
          totalStock: overallTotal,
          updatedAt: new Date().toISOString(),
        });

        setProducts((prev) =>
          prev.map((p) =>
            p.id === adjustingProduct.id
              ? { ...p, variants: updatedVariants, totalStock: overallTotal }
              : p
          )
        );

        setToast({
          type: "success",
          message: `Updated ${targetLoc.name} stock for variant "${adjustingVariant.name}"`,
        });
      }

      setAdjustModalOpen(false);
    } catch (err: unknown) {
      console.error("Failed to update stock:", err);
      const msg = err instanceof Error ? err.message : "Failed to update stock in database";
      setToast({ type: "error", message: msg });
    } finally {
      setSavingAdjust(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 md:h-full md:overflow-hidden bg-[#f3f5f8] text-[#0f172a] select-none">
      {/* Top Header Bar */}
      <div className="border-b border-[#96410f] bg-[#b85418] text-white px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-[#35547a] mb-0.5">
            <span>Stock Manager</span>
            <span className="text-[#7fa0c7]">/</span>
            <span className="font-medium text-white">Inventory Stock</span>
            <span className="rounded border border-[#cbd5e1] bg-white/85 px-1.5 py-0.2 text-[10px] font-mono font-medium text-[#b85418]">
              {totalCount} SKUs
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-base sm:text-lg font-medium text-white tracking-tight">Multi-Location Inventory Matrix</h1>
            <span className="rounded border border-[#99d8b5] bg-[#ddf7ec] px-2 py-0.5 text-[11px] font-mono font-medium text-[#0e6b4c]">
              {grandTotalUnits.toLocaleString()} units total
            </span>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              fetchLocations();
              fetchTotalCount();
              fetchProducts();
              setToast({ type: "info", message: "Inventory matrix refreshed from server" });
            }}
            title="Refresh stock from Firebase"
            className="flex items-center gap-1.5 rounded border border-[#cbd5e1] bg-white hover:bg-[#f1f5f9] px-3 py-1.5 text-xs font-medium text-[#0f172a] shadow-2xs transition-colors cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[#366db0] ${loading ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>

          {products.length > 0 && (
            <button
              onClick={() => openAdjustModal(products[0])}
              className="flex items-center gap-1.5 rounded border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-3.5 py-1.5 text-xs font-medium text-white shadow-xs transition-colors cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Quick Stock In</span>
            </button>
          )}
        </div>
      </div>

      {/* Table Toolbar */}
      <div className="flex flex-wrap items-center justify-between border-b border-[#cbd5e1] px-4 py-2 bg-[#f4f5f7] text-xs gap-3">
        <div className="flex items-center gap-2 flex-1 max-w-md">
          <div className="relative w-full">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#5c7899]" />
            <input
              type="text"
              placeholder="Search by product name, 8-digit barcode, or short code..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded border border-[#cbd5e1] bg-white pl-8 pr-3 py-1.5 text-xs text-[#0f172a] placeholder:text-[#738aa6] focus:border-[#0284c7] focus:outline-hidden"
            />
          </div>
        </div>

        <div className="flex items-center gap-3">
          {/* Category Filter */}
          {categoriesList.length > 0 && (
            <div className="w-48">
              <SearchableDropdown
                size="sm"
                value={selectedCategory}
                onChange={(val) => setSelectedCategory(val)}
                searchPlaceholder="Search categories..."
                options={[
                  { value: "all", label: `All Categories (${categoriesList.length})` },
                  ...categoriesList.map((cat) => ({ value: cat, label: cat })),
                ]}
              />
            </div>
          )}

          <div className="flex items-center gap-2 text-xs text-[#456080] font-mono">
            <span>Locations: <strong className="text-[#0f172a] font-medium">{locations.length}</strong></span>
            <span className="text-[#b9cde2]">|</span>
            <span>SKUs: <strong className="text-[#0e6b4c] font-medium">{totalCount}</strong></span>
          </div>
        </div>
      </div>

      {/* Matrix Data Table */}
      <div className="flex-1 min-h-0 md:m-3 md:rounded-[3px] md:border md:border-[#cbd5e1] md:bg-white md:shadow-xs md:overflow-auto">
        {loading ? (
          <div className="flex flex-col items-center justify-center h-64 gap-3 text-[#5c7899]">
            <RefreshCw className="h-6 w-6 animate-spin text-[#366db0]" />
            <span className="text-xs">Loading multi-location inventory matrix...</span>
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-72 text-center p-6">
            <div className="flex h-12 w-12 items-center justify-center rounded-[3px] bg-[#eef7fc] text-[#b85418] mb-3 border border-[#cbd5e1]">
              <Boxes className="h-6 w-6" />
            </div>
            <h3 className="text-sm font-medium text-[#0f172a]">No inventory products found</h3>
            <p className="text-xs text-[#4f6a8a] max-w-xs mt-1">
              {searchQuery ? "No items match your search filter." : "Create products in the Products Catalog to see their live inventory matrix here."}
            </p>
          </div>
        ) : (
          <>
          {/* Mobile Card View */}
          <div className="md:hidden p-3 space-y-2.5 bg-[#f3f5f8]">
            {filteredProducts.map((p) => {
              const isExpanded = expandedProductIds.has(p.id);
              const hasVariants = !!p.hasVariants && Array.isArray(p.variants) && p.variants.length > 0;
              const pTotal = p.totalStock ?? 0;

              return (
                <div key={p.id} className="rounded-[3px] border border-[#cbd5e1] bg-white p-3.5 shadow-2xs space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-[#0f172a] truncate">{p.title}</p>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10px]">
                        <span className="inline-flex items-center gap-1 text-[#4f6a8a]">
                          <Tag className="h-2.5 w-2.5" />
                          {p.categoryName || "General"}
                        </span>
                        {p.barcode && (
                          <span className="inline-flex items-center gap-1 font-mono text-[#0e6b4c] font-medium bg-[#ddf7ec] border border-[#99d8b5] px-1.5 py-0.5 rounded">
                            <BarcodeIcon className="h-2.5 w-2.5" />
                            {p.barcode}
                          </span>
                        )}
                        {p.shortcode && (
                          <span className="rounded bg-[#f0f4f8] px-1.5 py-0.5 border border-[#c5d4e4] font-mono text-[#334e6f] font-medium">
                            {p.shortcode}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span className={`font-mono text-sm font-medium ${pTotal > 0 ? "text-[#0e6b4c]" : "text-[#8b1e2b]"}`}>
                        {pTotal}
                      </span>
                      <p className="text-[10px] text-[#5c7899]">units</p>
                    </div>
                  </div>

                  {/* Location breakdown */}
                  {locations.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-2 border-t border-[#dbe6f0]">
                      {locations.map((loc) => {
                        const locQty = hasVariants
                          ? (p.variants || []).reduce((acc, v) => acc + getLocationStock(v.inventory, loc), 0)
                          : getLocationStock(p.inventory, loc, p.totalStock);
                        return (
                          <button
                            key={loc.id}
                            type="button"
                            onClick={() => {
                              if (!hasVariants) {
                                setAdjustLocationId(loc.id);
                                openAdjustModal(p);
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded border border-[#c5d4e4] bg-[#f4f5f7] px-2 py-1 text-[10px] font-mono text-[#334155]"
                          >
                            <span className="font-sans text-[#4f6a8a] truncate max-w-[90px]">{loc.name}:</span>
                            <span className={locQty > 0 ? "font-medium text-[#0f172a]" : "text-[#8ea3bc]"}>{locQty}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#dbe6f0]">
                    {hasVariants ? (
                      <button
                        type="button"
                        onClick={() => toggleExpand(p.id)}
                        className="inline-flex items-center gap-1 rounded bg-[#e6e8fa] text-[#312e81] border border-[#c7cbe8] px-2.5 py-1 text-[11px] font-medium cursor-pointer"
                      >
                        {isExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                        <span>{p.variants?.length} Variants</span>
                      </button>
                    ) : (
                      <span />
                    )}
                    <button
                      type="button"
                      onClick={() => openAdjustModal(p)}
                      className="inline-flex items-center gap-1 rounded border border-[#cbd5e1] bg-[#f4f5f7] hover:bg-[#eef7fc] px-2.5 py-1 text-xs font-medium text-[#334155] cursor-pointer"
                    >
                      <Edit3 className="h-3 w-3" />
                      <span>Adjust</span>
                    </button>
                  </div>

                  {hasVariants && isExpanded && (
                    <div className="space-y-1.5 pt-2 border-t border-[#dbe6f0]">
                      {p.variants?.map((v) => {
                        const vTotal = v.totalStock ?? calculateTotalStock(v.inventory, 0);
                        return (
                          <div key={v.id} className="rounded bg-[#f7fbfe] border border-[#d5e3f2] px-2.5 py-2 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-[#0f172a] truncate">{v.name}</p>
                              <div className="flex flex-wrap gap-1 mt-0.5 text-[10px] font-mono text-[#5c7899]">
                                {v.barcode && <span>#{v.barcode}</span>}
                                {v.size && <span>• {v.size}</span>}
                                {v.color && <span>• {v.color}</span>}
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className={`font-mono text-xs font-medium ${vTotal > 0 ? "text-[#0e6b4c]" : "text-[#8b1e2b]"}`}>
                                {vTotal}
                              </span>
                              <button
                                type="button"
                                onClick={() => openAdjustModal(p, v)}
                                className="rounded border border-[#cbd5e1] bg-white hover:bg-[#eef7fc] px-2 py-0.5 text-[10px] font-medium text-[#334155] cursor-pointer"
                              >
                                Adjust
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <table className="hidden md:table w-full min-w-[1050px] text-left text-xs border-collapse">
            <thead className="sticky top-0 bg-[#83c7ed] text-[#0f172a] border-b border-[#60acd6] text-[#113147] font-medium z-10 whitespace-nowrap">
              <tr>
                <th className="w-10 px-3 py-2 text-center border-r border-[#6eb8e1]">
                  <input type="checkbox" className="rounded border-[#cbd5e1] text-[#366db0] cursor-pointer" />
                </th>
                <th className="min-w-[240px] px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] uppercase tracking-wider">
                  product_name <span className="text-[10px] text-[#3b6680] font-sans lowercase font-normal">string</span>
                </th>
                <th className="w-36 px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] uppercase tracking-wider">
                  barcode_id <span className="text-[10px] text-[#3b6680] font-sans lowercase font-normal">8-digit</span>
                </th>
                <th className="w-28 px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] uppercase tracking-wider">
                  short_code <span className="text-[10px] text-[#3b6680] font-sans lowercase font-normal">text</span>
                </th>

                {/* Dynamic Columns for Warehouses and Stores */}
                {locations.map((loc) => (
                  <th
                    key={loc.id}
                    className="min-w-[130px] px-3 py-2 font-mono text-[11px] border-r border-[#6eb8e1] uppercase tracking-wider"
                  >
                    <div className="flex items-center gap-1.5">
                      {loc.type === "warehouse" ? (
                        <Warehouse className="h-3.5 w-3.5 text-[#312e81] shrink-0" />
                      ) : (
                        <Store className="h-3.5 w-3.5 text-[#b85418] shrink-0" />
                      )}
                      <span className="truncate" title={loc.name}>
                        {loc.name}
                      </span>
                    </div>
                  </th>
                ))}

                {/* Total Stock Column */}
                <th className="w-28 px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] uppercase tracking-wider bg-[#cfe9e0] text-[#114228]">
                  total_stock <span className="text-[10px] text-[#2a6b48] font-sans lowercase font-normal">units</span>
                </th>

                {/* Actions */}
                <th className="w-24 px-3 py-2 font-mono text-[11px] text-right uppercase tracking-wider">
                  actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#dbe6f0] font-mono text-[11px] text-[#0f172a]">
              {filteredProducts.map((p, idx) => {
                const isExpanded = expandedProductIds.has(p.id);
                const hasVariants = !!p.hasVariants && Array.isArray(p.variants) && p.variants.length > 0;
                const pTotal = p.totalStock ?? 0;

                return (
                  <Fragment key={p.id}>
                    {/* Main Product Row */}
                    <tr className={`transition-colors hover:bg-[#eef7fc] ${idx % 2 === 0 ? "bg-white" : "bg-[#f7fbfe]"}`}>
                      <td className="px-3 py-2 text-center border-r border-[#dbe6f0]">
                        <input type="checkbox" className="rounded border-[#cbd5e1] text-[#366db0] cursor-pointer" />
                      </td>

                      {/* Product Name */}
                      <td className="px-3.5 py-2 border-r border-[#dbe6f0] font-sans text-[#0f172a]">
                        <div className="flex items-center gap-2">
                          {hasVariants && (
                            <button
                              type="button"
                              onClick={() => toggleExpand(p.id)}
                              className="p-1 rounded hover:bg-[#eef7fc] text-[#456080] cursor-pointer"
                              title={isExpanded ? "Collapse variants" : "Expand variants"}
                            >
                              {isExpanded ? (
                                <ChevronDown className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5" />
                              )}
                            </button>
                          )}
                          <div className="flex flex-col">
                            <span className="font-medium text-[#0f172a]">{p.title}</span>
                            <div className="flex items-center gap-1.5 mt-0.5 text-[10px] font-sans">
                              <span className="inline-flex items-center gap-1 text-[#4f6a8a]">
                                <Tag className="h-2.5 w-2.5" />
                                {p.categoryName || "General"}
                              </span>
                              {hasVariants && (
                                <span className="rounded bg-[#e6e8fa] text-[#312e81] border border-[#c7cbe8] px-1.5 py-0.2 text-[9px] font-medium">
                                  {p.variants?.length} Variants
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Barcode ID */}
                      <td className="px-3.5 py-2 border-r border-[#dbe6f0] font-mono text-[#0f172a]">
                        {p.barcode ? (
                          <span className="inline-flex items-center gap-1 text-[#0e6b4c] font-medium bg-[#ddf7ec] border border-[#99d8b5] px-1.5 py-0.5 rounded tracking-wider">
                            <BarcodeIcon className="h-2.5 w-2.5" />
                            <span>{p.barcode}</span>
                          </span>
                        ) : (
                          <span className="text-[#8ea3bc] italic">No barcode</span>
                        )}
                      </td>

                      {/* Short Code */}
                      <td className="px-3.5 py-2 border-r border-[#dbe6f0] font-mono">
                        {p.shortcode ? (
                          <span className="rounded bg-[#f0f4f8] px-1.5 py-0.5 border border-[#c5d4e4] text-[#334e6f] font-medium">
                            {p.shortcode}
                          </span>
                        ) : (
                          <span className="text-[#8ea3bc]">—</span>
                        )}
                      </td>

                      {/* Each Location Column */}
                      {locations.map((loc) => {
                        if (hasVariants) {
                          // Aggregate stock across all variants for this location
                          const totalLocVariantStock = (p.variants || []).reduce(
                            (acc, v) => acc + getLocationStock(v.inventory, loc),
                            0
                          );
                          return (
                            <td
                              key={loc.id}
                              className="px-3 py-2 border-r border-[#dbe6f0] font-mono text-[#334155] font-medium"
                            >
                              <span className={totalLocVariantStock > 0 ? "text-[#0f172a] font-medium" : "text-[#8ea3bc]"}>
                                {totalLocVariantStock}
                              </span>
                            </td>
                          );
                        }

                        // Simple product stock
                        const stockInLoc = getLocationStock(p.inventory, loc, p.totalStock);
                        return (
                          <td
                            key={loc.id}
                            className="px-3 py-2 border-r border-[#dbe6f0] font-mono"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setAdjustLocationId(loc.id);
                                openAdjustModal(p);
                              }}
                              className={`group inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded hover:bg-[#eef7fc] transition-colors cursor-pointer ${
                                stockInLoc > 0 ? "text-[#0f172a] font-medium" : "text-[#8ea3bc]"
                              }`}
                              title={`Click to adjust stock at ${loc.name}`}
                            >
                              <span>{stockInLoc}</span>
                              <Edit3 className="h-2.5 w-2.5 opacity-0 group-hover:opacity-100 text-[#366db0]" />
                            </button>
                          </td>
                        );
                      })}

                      {/* Total Stock */}
                      <td className="px-3.5 py-2 border-r border-[#dbe6f0] font-mono bg-[#ddf7ec]">
                        <span
                          className={`font-medium ${
                            pTotal > 0 ? "text-[#0e6b4c]" : "text-[#8b1e2b]"
                          }`}
                        >
                          {pTotal} units
                        </span>
                      </td>

                      {/* Action */}
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => openAdjustModal(p)}
                          className="inline-flex items-center gap-1 rounded border border-[#cbd5e1] bg-[#f4f5f7] px-2 py-1 text-[10px] font-sans font-medium text-[#334155] hover:bg-[#eef7fc] hover:text-[#b85418] hover:border-[#cbd5e1] transition-colors cursor-pointer"
                          title="Adjust or add stock"
                        >
                          <Edit3 className="h-3 w-3" />
                          <span>Adjust</span>
                        </button>
                      </td>
                    </tr>

                    {/* Expandable Variant Sub-rows */}
                    {hasVariants &&
                      isExpanded &&
                      p.variants?.map((v) => {
                        const vTotal = v.totalStock ?? calculateTotalStock(v.inventory, 0);

                        return (
                          <tr
                            key={v.id}
                            className="bg-[#f3f7fc] border-t border-[#dbe6f0] hover:bg-[#e6f0fb] transition-colors"
                          >
                            <td className="px-3 py-1.5 text-center border-r border-[#dbe6f0]">
                              <span className="text-[#7fa0c7] text-[10px]">↳</span>
                            </td>

                            {/* Variant Title */}
                            <td className="px-3.5 py-1.5 pl-8 border-r border-[#dbe6f0] font-sans">
                              <div className="flex items-center gap-1.5">
                                <span className="font-medium text-[#334155]">{v.name}</span>
                                {v.color && (
                                  <span className="rounded bg-white border border-[#c5d4e4] px-1 text-[9px] text-[#3a5472]">
                                    {v.color}
                                  </span>
                                )}
                                {v.size && (
                                  <span className="rounded bg-white border border-[#c5d4e4] px-1 text-[9px] text-[#3a5472]">
                                    {v.size}
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* Variant Barcode */}
                            <td className="px-3.5 py-1.5 border-r border-[#dbe6f0] font-mono">
                              {v.barcode ? (
                                <span className="inline-flex items-center gap-1 text-[#0e6b4c] font-medium bg-[#ddf7ec] border border-[#99d8b5] px-1 py-0.2 rounded text-[10px]">
                                  <BarcodeIcon className="h-2 w-2" />
                                  <span>{v.barcode}</span>
                                </span>
                              ) : (
                                <span className="text-[#8ea3bc]">—</span>
                              )}
                            </td>

                            {/* Variant Shortcode */}
                            <td className="px-3.5 py-1.5 border-r border-[#dbe6f0] font-mono text-[#4f6a8a]">
                              {v.shortcode || "—"}
                            </td>

                            {/* Variant Location Stocks */}
                            {locations.map((loc) => {
                              const vLocStock = getLocationStock(v.inventory, loc, vTotal);
                              return (
                                <td
                                  key={loc.id}
                                  className="px-3 py-1.5 border-r border-[#dbe6f0] font-mono"
                                >
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setAdjustLocationId(loc.id);
                                      openAdjustModal(p, v);
                                    }}
                                    className={`group inline-flex items-center gap-1 px-1 py-0.2 rounded hover:bg-white transition-colors cursor-pointer ${
                                      vLocStock > 0 ? "text-[#0f172a] font-medium" : "text-[#8ea3bc]"
                                    }`}
                                    title={`Adjust ${v.name} stock at ${loc.name}`}
                                  >
                                    <span>{vLocStock}</span>
                                    <Edit3 className="h-2 w-2 opacity-0 group-hover:opacity-100 text-[#366db0]" />
                                  </button>
                                </td>
                              );
                            })}

                            {/* Variant Total */}
                            <td className="px-3.5 py-1.5 border-r border-[#dbe6f0] font-mono font-medium bg-[#ddf7ec]">
                              <span className={vTotal > 0 ? "text-[#0e6b4c]" : "text-[#8b1e2b]"}>
                                {vTotal}
                              </span>
                            </td>

                            {/* Variant Action */}
                            <td className="px-3 py-1.5 text-right">
                              <button
                                type="button"
                                onClick={() => openAdjustModal(p, v)}
                                className="inline-flex items-center gap-1 rounded bg-white border border-[#cbd5e1] px-1.5 py-0.5 text-[9px] font-sans text-[#334155] hover:text-[#b85418] hover:bg-[#eef7fc] hover:border-[#cbd5e1] transition-colors cursor-pointer"
                              >
                                <span>Adjust</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          </>
        )}
      </div>

      {/* Pagination Footer */}
      <div className="border-t border-[#cbd5e1] px-4 py-2 bg-[#f4f5f7] flex flex-wrap items-center justify-between gap-2 text-xs text-[#456080] font-mono">
        <div className="flex items-center gap-3">
          <span>{PAGE_SIZE} rows / page</span>
          <span className="text-[#b9cde2]">|</span>
          <span className="text-[#0e6b4c] font-medium">{totalCount} total products registered</span>
          <span className="text-[#b9cde2]">|</span>
          <span className="text-[#0f172a] font-medium">{locations.length} active locations</span>
        </div>

        <div className="flex items-center gap-2 font-sans text-xs text-[#456080]">
          <span>Auto-synchronized with POS and Store Room</span>
        </div>
      </div>

      {/* QUICK STOCK ADJUST MODAL */}
      {adjustModalOpen && adjustingProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#14263b]/35 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="w-full max-w-md rounded-[3px] bg-white shadow-xl border border-[#cbd5e1] overflow-hidden flex flex-col">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-[#96410f] px-5 py-3.5 bg-[#b85418] text-white">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded bg-[#d9f0e0] text-[#0e6b4c] border border-[#99d8b5]">
                  <PackageCheck className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-medium text-white">
                    Adjust Inventory Stock
                  </h3>
                  <p className="text-[11px] text-[#3f5e84] truncate max-w-[260px]">
                    {adjustingProduct.title} {adjustingVariant ? `(${adjustingVariant.name})` : ""}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setAdjustModalOpen(false)}
                className="rounded p-1 text-white/85 hover:bg-white/15 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Form */}
            <form onSubmit={handleSaveStockAdjust} className="p-5 space-y-4 text-xs">
              {/* Product Info Summary */}
              <div className="rounded bg-[#f4f5f7] border border-[#cbd5e1] p-3 space-y-1.5 font-mono text-[11px]">
                <div className="flex justify-between">
                  <span className="text-[#4f6a8a] font-sans">Barcode ID:</span>
                  <span className="font-medium text-[#0e6b4c]">
                    {adjustingVariant?.barcode || adjustingProduct.barcode || "—"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#4f6a8a] font-sans">Short Code:</span>
                  <span className="font-medium text-[#0f172a]">
                    {adjustingVariant?.shortcode || adjustingProduct.shortcode || "—"}
                  </span>
                </div>
                {adjustingVariant && (
                  <div className="flex justify-between">
                    <span className="text-[#4f6a8a] font-sans">Variant:</span>
                    <span className="font-medium text-[#312e81]">
                      {adjustingVariant.name}
                    </span>
                  </div>
                )}
              </div>

              {/* Location Select */}
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#991b1b]">
                  Target Location (Warehouse / Store)
                </label>
                <SearchableDropdown
                  value={adjustLocationId}
                  onChange={(val) => {
                    setAdjustLocationId(val);
                    const targetLoc = locations.find((l) => l.id === val);
                    if (targetLoc) {
                      const cur = getLocationStock(
                        adjustingVariant ? adjustingVariant.inventory : adjustingProduct.inventory,
                        targetLoc
                      );
                      setAdjustQtyInput(cur.toString());
                    }
                  }}
                  searchPlaceholder="Search warehouse or store..."
                  options={locations.map((loc) => ({
                    value: loc.id,
                    label: `${loc.type === "warehouse" ? "🏢 Warehouse: " : "🏪 Store: "}${loc.name}`,
                  }))}
                />
              </div>

              {/* Adjust Mode */}
              <div className="flex rounded border border-[#cbd5e1] bg-[#f4f5f7] p-1 gap-1">
                <button
                  type="button"
                  onClick={() => setAdjustMode("set")}
                  className={`flex-1 rounded py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    adjustMode === "set"
                      ? "bg-[#15803d] text-white shadow-2xs font-medium"
                      : "text-[#456080] hover:text-[#0f172a]"
                  }`}
                >
                  Set Absolute Stock
                </button>
                <button
                  type="button"
                  onClick={() => setAdjustMode("add")}
                  className={`flex-1 rounded py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    adjustMode === "add"
                      ? "bg-[#15803d] text-white shadow-2xs font-medium"
                      : "text-[#456080] hover:text-[#0f172a]"
                  }`}
                >
                  + Add Inbound Stock
                </button>
              </div>

              {/* Quantity Input */}
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#991b1b]">
                  {adjustMode === "set" ? "New Exact Stock Count" : "Quantity to Add to Current Stock"}
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min="0"
                    required
                    value={adjustQtyInput}
                    onChange={(e) => setAdjustQtyInput(e.target.value)}
                    className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-2 text-sm font-mono font-medium text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                    placeholder="e.g. 50"
                  />
                  <span className="absolute right-3 top-2.5 text-xs text-[#5c7899] font-mono">
                    units
                  </span>
                </div>
              </div>

              {/* Footer Buttons */}
              <div className="pt-2 flex items-center justify-end gap-2 border-t border-[#dbe6f0]">
                <button
                  type="button"
                  onClick={() => setAdjustModalOpen(false)}
                  className="rounded border border-[#cbd5e1] bg-[#f4f5f7] hover:bg-[#eef7fc] px-3.5 py-2 text-xs font-medium text-[#334155] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingAdjust}
                  className="flex items-center gap-1.5 rounded border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-4 py-2 text-xs font-medium text-white shadow-xs disabled:opacity-50 cursor-pointer"
                >
                  {savingAdjust ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Check className="h-3.5 w-3.5" />
                  )}
                  <span>{savingAdjust ? "Updating Stock..." : "Confirm Stock Update"}</span>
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
