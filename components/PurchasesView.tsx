"use client";

import { useState, useEffect, useCallback, useMemo, useRef, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/components/AuthContext";
import SearchableDropdown, { type DropdownOption } from "@/components/SearchableDropdown";
import CustomDateTimePicker from "@/components/CustomDateTimePicker";
import Toast, { type ToastMessage } from "@/components/Toast";
import { formatCurrency } from "@/lib/salesTypes";
import {
  buildPurchaseRecordFromGrid,
  clearGridDraft,
  computeGridRowMetrics,
  createBlankGridRow,
  flattenCatalogForSearch,
  generate8DigitBarcode,
  getTodayYMD,
  isRowNonEmpty,
  loadGridDraft,
  loadLocalPurchases,
  loadMasterCache,
  removeLocalPurchase,
  saveGridDraft,
  saveMasterCache,
  upsertLocalPurchase,
  type BrandMasterOption,
  type CatalogProductRaw,
  type CatalogSearchEntry,
  type LocationMasterOption,
  type PurchaseGridRow,
  type PurchaseRecord,
  type SupplierMasterOption,
} from "@/lib/purchaseTypes";
import {
  syncPendingLocalPurchases,
  syncPurchaseRecordToFirestore,
} from "@/lib/purchaseSync";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Cloud,
  CloudOff,
  Copy,
  Edit3,
  Eye,
  FileSpreadsheet,
  HardDrive,
  Keyboard,
  Layers,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShoppingBag,
  Sparkles,
  Trash2,
  TrendingUp,
  UploadCloud,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";

const GRID_COLUMNS = [
  "company",
  "barcode",
  "brandName",
  "designNo",
  "size",
  "color",
  "invDate",
  "supplierName",
  "orgRate",
  "costRate",
  "saleRate",
  "inQty",
  "outQty",
] as const;

const STANDARD_SIZES = ["XS", "S", "M", "L", "XL", "XXL", "3XL", "Free"];
const STANDARD_COLORS = ["Black", "White", "Red", "Blue", "Green", "Yellow", "Pink", "Navy", "Beige", "Maroon"];

function subscribeOnlineStatus(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

function getOnlineSnapshot() {
  return navigator.onLine ?? true;
}

function getServerOnlineSnapshot() {
  return true;
}

export default function PurchasesView() {
  const { canEdit } = useAuth();
  const isEditable = canEdit("/purchases");

  const [viewMode, setViewMode] = useState<"list" | "grid">("list");
  const isOnline = useSyncExternalStore(
    subscribeOnlineStatus,
    getOnlineSnapshot,
    getServerOnlineSnapshot
  );
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Master Data (Firestore + Offline Local Cache)
  const [catalogProducts, setCatalogProducts] = useState<CatalogProductRaw[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierMasterOption[]>([]);
  const [brands, setBrands] = useState<BrandMasterOption[]>([]);
  const [locations, setLocations] = useState<LocationMasterOption[]>([]);

  // Saved Purchases (Merged Local Queue + Firestore Synced)
  const [firestorePurchases, setFirestorePurchases] = useState<PurchaseRecord[]>([]);
  const [localPurchases, setLocalPurchases] = useState<PurchaseRecord[]>([]);
  const [loadingList, setLoadingList] = useState<boolean>(true);
  const [syncingAll, setSyncingAll] = useState<boolean>(false);
  const [listSearch, setListSearch] = useState<string>("");
  const [syncFilter, setSyncFilter] = useState<"all" | "pending" | "synced">("all");

  // View & Delete Modals for Ledger
  const [viewingPurchase, setViewingPurchase] = useState<PurchaseRecord | null>(null);
  const [deletingPurchase, setDeletingPurchase] = useState<PurchaseRecord | null>(null);
  const [deleting, setDeleting] = useState<boolean>(false);

  // Excel Add Purchase Grid State (deterministic initial state for Next.js 16 prerendering)
  const [todayYmd, setTodayYmd] = useState<string>("");
  const [editingLocalId, setEditingLocalId] = useState<string | null>(null);
  const [editingFirestoreId, setEditingFirestoreId] = useState<string | null>(null);
  const [selectedLocationId, setSelectedLocationId] = useState<string>("");
  const [defaultInvDate, setDefaultInvDate] = useState<string>("");
  const [gridRows, setGridRows] = useState<PurchaseGridRow[]>(() => [
    createBlankGridRow({ id: "prow_init_1", invDate: "" }),
    createBlankGridRow({ id: "prow_init_2", invDate: "" }),
    createBlankGridRow({ id: "prow_init_3", invDate: "" }),
  ]);
  const [activeCell, setActiveCell] = useState<{ row: number; col: number }>({
    row: 0,
    col: 0,
  });
  const [savingPurchase, setSavingPurchase] = useState<boolean>(false);
  const [hasSavedDraft, setHasSavedDraft] = useState<boolean>(false);

  // F2 Product Search Lookup Modal State
  const [searchModalOpen, setSearchModalOpen] = useState<boolean>(false);
  const [searchTargetRowIdx, setSearchTargetRowIdx] = useState<number>(0);
  const [productLookupQuery, setProductLookupQuery] = useState<string>("");
  const [lookupSelectedIdx, setLookupSelectedIdx] = useState<number>(0);
  const lookupInputRef = useRef<HTMLInputElement>(null);

  // F4 Quick Variant Matrix Builder Modal State
  const [variantModalOpen, setVariantModalOpen] = useState<boolean>(false);
  const [variantTargetRowIdx, setVariantTargetRowIdx] = useState<number>(0);
  const [selectedVarColors, setSelectedVarColors] = useState<string[]>([]);
  const [selectedVarSizes, setSelectedVarSizes] = useState<string[]>([]);
  const [customColorInput, setCustomColorInput] = useState<string>("");
  const [customSizeInput, setCustomSizeInput] = useState<string>("");

  const gridContainerRef = useRef<HTMLDivElement>(null);

  // Searchable Catalog entries
  const catalogEntries = useMemo(
    () => flattenCatalogForSearch(catalogProducts),
    [catalogProducts]
  );

  // Load Local Purchases, today's date & Draft on mount (microtask avoids synchronous setState in effect)
  useEffect(() => {
    queueMicrotask(() => {
      const today = getTodayYMD();
      setTodayYmd(today);
      setDefaultInvDate((prev) => prev || today);
      setGridRows((prev) =>
        prev.map((r) => (r.invDate ? r : { ...r, invDate: today }))
      );

      setLocalPurchases(loadLocalPurchases());
      const draft = loadGridDraft();
      if (draft && Array.isArray(draft.rows) && draft.rows.some(isRowNonEmpty)) {
        setHasSavedDraft(true);
      }

      const cached = loadMasterCache();
      if (cached) {
        if (cached.products.length > 0) setCatalogProducts(cached.products);
        if (cached.suppliers.length > 0) setSuppliers(cached.suppliers);
        if (cached.brands.length > 0) setBrands(cached.brands);
        if (cached.locations.length > 0) {
          setLocations(cached.locations);
          setSelectedLocationId((prev) => prev || cached.locations[0].id);
        }
      }
    });
  }, []);

  // Fetch Master Data + Purchases from Firestore
  const fetchMasterAndPurchases = useCallback(async () => {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setLoadingList(false);
      return;
    }

    try {
      const [prodSnap, supSnap, brandSnap, whSnap, storeSnap, purSnap] =
        await Promise.all([
          getDocs(query(collection(db, "products"), limit(600))),
          getDocs(collection(db, "suppliers")),
          getDocs(collection(db, "brands")),
          getDocs(collection(db, "warehouses")),
          getDocs(collection(db, "stores")),
          getDocs(
            query(collection(db, "purchases"), orderBy("timestamp", "desc"), limit(200))
          ),
        ]);

      const loadedProducts: CatalogProductRaw[] = prodSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Record<string, unknown>),
      })) as CatalogProductRaw[];

      const loadedSuppliers: SupplierMasterOption[] = supSnap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          name: String(data.name || "Supplier"),
          mobile: String(data.mobile || ""),
          email: String(data.email || ""),
          isThirdParty: Boolean(data.isThirdParty),
          commissionPercentage: Number(data.commissionPercentage ?? 0),
        };
      });

      const loadedBrands: BrandMasterOption[] = brandSnap.docs.map((d) => ({
        id: d.id,
        name: String(d.data().name || "Brand"),
      }));

      const loadedLocations: LocationMasterOption[] = [];
      whSnap.docs.forEach((d) =>
        loadedLocations.push({
          id: d.id,
          name: String(d.data().name || "Warehouse"),
          type: "warehouse",
        })
      );
      storeSnap.docs.forEach((d) =>
        loadedLocations.push({
          id: d.id,
          name: String(d.data().name || "Store"),
          type: "store",
        })
      );
      if (loadedLocations.length === 0) {
        loadedLocations.push({
          id: "loc_main_warehouse",
          name: "Main Warehouse",
          type: "warehouse",
        });
      }

      const loadedPurchases: PurchaseRecord[] = purSnap.docs.map((d) => ({
        ...(d.data() as PurchaseRecord),
        firestoreId: d.id,
        syncStatus: "synced",
      }));

      setCatalogProducts(loadedProducts);
      setSuppliers(loadedSuppliers);
      setBrands(loadedBrands);
      setLocations(loadedLocations);
      setSelectedLocationId((prev) => prev || loadedLocations[0].id);
      setFirestorePurchases(loadedPurchases);

      saveMasterCache({
        products: loadedProducts,
        suppliers: loadedSuppliers,
        brands: loadedBrands,
        locations: loadedLocations,
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      console.warn("Could not fetch Firestore purchase master data:", err);
    } finally {
      setLoadingList(false);
    }
  }, []);

  // Auto-sync any pending local purchases when online
  const handleSyncPending = useCallback(
    async (silent = false) => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        if (!silent) {
          setToast({
            type: "info",
            message: "Currently offline. Local purchases will sync automatically when connected.",
          });
        }
        return;
      }

      setSyncingAll(true);
      try {
        const res = await syncPendingLocalPurchases(brands);
        setLocalPurchases(loadLocalPurchases());
        if (res.syncedCount > 0) {
          await fetchMasterAndPurchases();
          setToast({
            type: "success",
            message: `Synced ${res.syncedCount} local purchase${res.syncedCount > 1 ? "s" : ""} & updated inventory in Firebase!`,
          });
        } else if (res.failedCount > 0 && !silent) {
          setToast({
            type: "error",
            message: `${res.failedCount} purchase(s) failed to sync. Check connection and retry.`,
          });
        } else if (!silent) {
          setToast({ type: "info", message: "All local purchases are already synced." });
        }
      } catch (err) {
        console.error("Sync pending failed:", err);
        if (!silent) {
          setToast({ type: "error", message: "Failed to sync local purchases." });
        }
      } finally {
        setSyncingAll(false);
      }
    },
    [brands, fetchMasterAndPurchases]
  );

  // Trigger auto-sync when internet returns
  useEffect(() => {
    const onOnline = () => {
      void handleSyncPending(false);
    };
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("online", onOnline);
    };
  }, [handleSyncPending]);

  useEffect(() => {
    let active = true;
    (async () => {
      await fetchMasterAndPurchases();
      if (active && (typeof navigator === "undefined" || navigator.onLine)) {
        const pending = loadLocalPurchases().some(
          (r) => r.syncStatus === "pending" || r.syncStatus === "error"
        );
        if (pending) {
          await handleSyncPending(true);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [fetchMasterAndPurchases, handleSyncPending]);

  // Persist active Excel Grid draft locally on every edit (when in grid mode & not editing historical synced)
  useEffect(() => {
    if (viewMode !== "grid") return;
    if (gridRows.some(isRowNonEmpty)) {
      saveGridDraft({
        locationId: selectedLocationId,
        invDate: defaultInvDate,
        rows: gridRows,
        updatedAt: new Date().toISOString(),
      });
    }
  }, [defaultInvDate, gridRows, selectedLocationId, viewMode]);

  const showResumeDraft = hasSavedDraft || gridRows.some(isRowNonEmpty);

  // Merged list of purchases (Local pending/unsynced + Firestore synced deduplicated by localId/firestoreId)
  const mergedPurchases = useMemo(() => {
    const byKey = new Map<string, PurchaseRecord>();
    for (const fsRec of firestorePurchases) {
      byKey.set(fsRec.localId || fsRec.firestoreId || fsRec.purchaseNo, fsRec);
    }
    for (const locRec of localPurchases) {
      const key = locRec.localId || locRec.firestoreId || locRec.purchaseNo;
      const existing = byKey.get(key);
      if (!existing || locRec.syncStatus !== "synced") {
        byKey.set(key, locRec);
      }
    }
    return Array.from(byKey.values()).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  }, [firestorePurchases, localPurchases]);

  const pendingSyncCount = useMemo(
    () =>
      localPurchases.filter(
        (r) => r.syncStatus === "pending" || r.syncStatus === "error"
      ).length,
    [localPurchases]
  );

  // Dropdown Options
  const locationOptions: DropdownOption[] = useMemo(
    () =>
      locations.map((loc) => ({
        value: loc.id,
        label: loc.name,
        sublabel: loc.type === "warehouse" ? "Warehouse" : "Store",
      })),
    [locations]
  );

  const brandOptions: DropdownOption[] = useMemo(
    () =>
      brands.map((b) => ({
        value: b.name,
        label: b.name,
      })),
    [brands]
  );

  const supplierOptions: DropdownOption[] = useMemo(
    () =>
      suppliers.map((s) => ({
        value: s.id,
        label: s.name,
        sublabel: s.isThirdParty
          ? `Third Party • ${s.commissionPercentage}% Comm.`
          : s.mobile || "Direct Supplier",
      })),
    [suppliers]
  );

  // Grid Cell Focus Navigation
  const focusCell = useCallback((rowIdx: number, colIdx: number) => {
    setActiveCell({ row: rowIdx, col: colIdx });
    requestAnimationFrame(() => {
      const container = gridContainerRef.current;
      if (!container) return;
      const cellEl = container.querySelector<HTMLElement>(
        `[data-grid-row="${rowIdx}"][data-grid-col="${colIdx}"]`
      );
      if (!cellEl) return;
      cellEl.scrollIntoView({ block: "nearest", inline: "nearest" });
      const targetInput =
        cellEl.querySelector<HTMLElement>("input, button") || cellEl;
      targetInput.focus();
      if (targetInput instanceof HTMLInputElement && targetInput.type === "text") {
        targetInput.select();
      }
    });
  }, []);

  // Apply matched catalog entry to a specific Excel row
  const applyCatalogEntryToRow = useCallback(
    (rowIdx: number, entry: CatalogSearchEntry) => {
      setGridRows((prev) =>
        prev.map((row, idx) => {
          if (idx !== rowIdx) return row;
          return {
            ...row,
            company: entry.company || row.company,
            barcode: entry.barcode || row.barcode,
            brandId: entry.brandId || row.brandId,
            brandName: entry.brandName || row.brandName,
            designNo: entry.designNo || entry.title || row.designNo,
            size: entry.size || row.size,
            color: entry.color || row.color,
            orgRate: entry.orgRate > 0 ? String(entry.orgRate) : row.orgRate,
            costRate: entry.costRate > 0 ? String(entry.costRate) : row.costRate,
            saleRate: entry.saleRate > 0 ? String(entry.saleRate) : row.saleRate,
            existingStock: entry.existingStock,
            matchedProductId: entry.productId,
            matchedVariantId: entry.variantId,
            matchedProductTitle: entry.title,
          };
        })
      );
      setToast({
        type: "info",
        message: `Matched existing product "${entry.title}" (Current Stock: ${entry.existingStock})`,
      });
    },
    []
  );

  // Open F2 Product Search Lookup Modal
  const openProductLookup = useCallback(
    (rowIdx: number, initialQuery = "") => {
      const row = gridRows[rowIdx];
      const seed =
        initialQuery || row?.barcode || row?.designNo || "";
      setSearchTargetRowIdx(rowIdx);
      setProductLookupQuery(seed);
      setLookupSelectedIdx(0);
      setSearchModalOpen(true);
      requestAnimationFrame(() => {
        lookupInputRef.current?.focus();
        lookupInputRef.current?.select();
      });
    },
    [gridRows]
  );

  const filteredLookupEntries = useMemo(() => {
    const q = productLookupQuery.trim().toLowerCase();
    if (!q) return catalogEntries.slice(0, 40);
    return catalogEntries
      .filter(
        (e) =>
          e.barcode.toLowerCase().includes(q) ||
          e.shortcode.toLowerCase().includes(q) ||
          e.designNo.toLowerCase().includes(q) ||
          e.title.toLowerCase().includes(q) ||
          e.brandName.toLowerCase().includes(q) ||
          e.sku.toLowerCase().includes(q) ||
          e.size.toLowerCase().includes(q) ||
          e.color.toLowerCase().includes(q)
      )
      .slice(0, 50);
  }, [catalogEntries, productLookupQuery]);

  // Try direct exact match by barcode or shortcode when pressing Enter inside BARCODE/DESIGNNO
  const tryDirectBarcodeMatch = useCallback(
    (rowIdx: number, code: string): boolean => {
      const clean = code.trim().toLowerCase();
      if (!clean) return false;
      const exact = catalogEntries.find(
        (e) =>
          e.barcode.toLowerCase() === clean ||
          e.shortcode.toLowerCase() === clean
      );
      if (exact) {
        applyCatalogEntryToRow(rowIdx, exact);
        return true;
      }
      return false;
    },
    [applyCatalogEntryToRow, catalogEntries]
  );

  // Add / Duplicate / Delete Row Helpers
  const handleAddRow = useCallback(
    (copyContextFromIdx?: number) => {
      setGridRows((prev) => {
        const src =
          copyContextFromIdx !== undefined ? prev[copyContextFromIdx] : prev[prev.length - 1];
        const newRow = createBlankGridRow({
          invDate: src?.invDate || defaultInvDate,
          supplierId: src?.supplierId || "",
          supplierName: src?.supplierName || "",
          isThirdParty: src?.isThirdParty || false,
          commissionPercentage: src?.commissionPercentage || 0,
        });
        const nextIdx = prev.length;
        requestAnimationFrame(() => focusCell(nextIdx, 0));
        return [...prev, newRow];
      });
    },
    [defaultInvDate, focusCell]
  );

  const handleDuplicateRow = useCallback(
    (rowIdx: number) => {
      setGridRows((prev) => {
        const src = prev[rowIdx];
        if (!src) return prev;
        const copy: PurchaseGridRow = {
          ...src,
          id: `prow_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          barcode: src.matchedProductId ? "" : generate8DigitBarcode(),
          matchedVariantId: undefined,
        };
        const next = [...prev];
        next.splice(rowIdx + 1, 0, copy);
        requestAnimationFrame(() => focusCell(rowIdx + 1, 4)); // Focus Size/Variant cell
        return next;
      });
    },
    [focusCell]
  );

  const handleDeleteRow = useCallback(
    (rowIdx: number) => {
      setGridRows((prev) => {
        if (prev.length <= 1) {
          return [createBlankGridRow({ invDate: defaultInvDate })];
        }
        const next = prev.filter((_, i) => i !== rowIdx);
        const focusRow = Math.min(rowIdx, next.length - 1);
        requestAnimationFrame(() => focusCell(focusRow, 0));
        return next;
      });
    },
    [defaultInvDate, focusCell]
  );

  // F4 Quick Variant Matrix Builder
  const openVariantMatrix = useCallback(
    (rowIdx: number) => {
      const row = gridRows[rowIdx];
      setVariantTargetRowIdx(rowIdx);
      setSelectedVarColors(row?.color ? [row.color] : ["Black"]);
      setSelectedVarSizes(row?.size ? [row.size] : ["M", "L", "XL"]);
      setCustomColorInput("");
      setCustomSizeInput("");
      setVariantModalOpen(true);
    },
    [gridRows]
  );

  const handleApplyVariantMatrix = () => {
    const colors = selectedVarColors.length > 0 ? selectedVarColors : ["Standard"];
    const sizes = selectedVarSizes.length > 0 ? selectedVarSizes : ["Free"];
    const baseRow = gridRows[variantTargetRowIdx];
    if (!baseRow) return;

    const generated: PurchaseGridRow[] = [];
    for (const color of colors) {
      for (const size of sizes) {
        // Check if matching existing variant exists under matchedProductId
        const matchedVariant = baseRow.matchedProductId
          ? catalogEntries.find(
              (e) =>
                e.productId === baseRow.matchedProductId &&
                e.color.toLowerCase() === color.toLowerCase() &&
                e.size.toLowerCase() === size.toLowerCase()
            )
          : undefined;

        generated.push({
          ...baseRow,
          id: `prow_${Date.now()}_${color}_${size}_${Math.random().toString(36).slice(2, 5)}`,
          size,
          color,
          barcode: matchedVariant?.barcode || generate8DigitBarcode(),
          matchedVariantId: matchedVariant?.variantId,
          existingStock: matchedVariant ? matchedVariant.existingStock : 0,
          orgRate:
            matchedVariant && matchedVariant.orgRate > 0
              ? String(matchedVariant.orgRate)
              : baseRow.orgRate,
          costRate:
            matchedVariant && matchedVariant.costRate > 0
              ? String(matchedVariant.costRate)
              : baseRow.costRate,
          saleRate:
            matchedVariant && matchedVariant.saleRate > 0
              ? String(matchedVariant.saleRate)
              : baseRow.saleRate,
        });
      }
    }

    setGridRows((prev) => {
      const next = [...prev];
      next.splice(variantTargetRowIdx, 1, ...generated);
      return next;
    });
    setVariantModalOpen(false);
    setToast({
      type: "success",
      message: `Expanded ${generated.length} variant rows (${colors.length} color × ${sizes.length} size).`,
    });
    requestAnimationFrame(() => focusCell(variantTargetRowIdx, 11)); // Focus IN QTY
  };

  // Save Locally First, Then Sync to Firebase Firestore if online
  const handleSavePurchase = useCallback(
    async (syncIfOnline: boolean) => {
      if (!isEditable || savingPurchase) return;
      const targetLoc = locations.find((l) => l.id === selectedLocationId) ||
        locations[0] || {
          id: "loc_main_warehouse",
          name: "Main Warehouse",
          type: "warehouse" as const,
        };

      const built = buildPurchaseRecordFromGrid(gridRows, {
        location: targetLoc,
        defaultInvDate,
        suppliers,
      });

      if (built.error || !built.record) {
        setToast({ type: "error", message: built.error || "Invalid purchase rows" });
        return;
      }

      const recordToSave: PurchaseRecord = {
        ...built.record,
        ...(editingLocalId ? { localId: editingLocalId } : {}),
        ...(editingFirestoreId ? { firestoreId: editingFirestoreId } : {}),
      };

      setSavingPurchase(true);
      try {
        // 1. ALWAYS save locally first
        const updatedLocal = upsertLocalPurchase(recordToSave);
        setLocalPurchases(updatedLocal);
        clearGridDraft();
        setHasSavedDraft(false);

        const onlineNow =
          typeof navigator === "undefined" ? true : navigator.onLine;

        if (syncIfOnline && onlineNow) {
          try {
            await syncPurchaseRecordToFirestore(recordToSave, brands);
            setLocalPurchases(loadLocalPurchases());
            await fetchMasterAndPurchases();
            setToast({
              type: "success",
              message: `Purchase ${recordToSave.purchaseNo} saved locally & synced to Firebase (stock & products updated)!`,
            });
          } catch (syncErr) {
            const msg =
              syncErr instanceof Error ? syncErr.message : "Sync deferred";
            upsertLocalPurchase({
              ...recordToSave,
              syncStatus: "error",
              syncError: msg,
            });
            setLocalPurchases(loadLocalPurchases());
            setToast({
              type: "error",
              message: `Saved locally (${recordToSave.purchaseNo}), but Firebase sync failed: ${msg}`,
            });
          }
        } else {
          setToast({
            type: "info",
            message: onlineNow
              ? `Saved locally (${recordToSave.purchaseNo}). Click "Sync Now" anytime to push to Firebase.`
              : `Offline: Saved ${recordToSave.purchaseNo} locally. Will auto-sync when internet connects.`,
          });
        }

        // Reset grid cleanly after save
        setEditingLocalId(null);
        setEditingFirestoreId(null);
        setGridRows([
          createBlankGridRow({ invDate: defaultInvDate }),
          createBlankGridRow({ invDate: defaultInvDate }),
          createBlankGridRow({ invDate: defaultInvDate }),
        ]);
        setViewMode("list");
      } finally {
        setSavingPurchase(false);
      }
    },
    [
      brands,
      defaultInvDate,
      editingFirestoreId,
      editingLocalId,
      fetchMasterAndPurchases,
      gridRows,
      isEditable,
      locations,
      savingPurchase,
      selectedLocationId,
      suppliers,
    ]
  );

  // Open Add Purchase Grid (fresh or resume draft)
  const openAddPurchaseGrid = useCallback(
    (resumeDraft = false) => {
      setEditingLocalId(null);
      setEditingFirestoreId(null);
      if (resumeDraft) {
        const draft = loadGridDraft();
        if (draft && Array.isArray(draft.rows) && draft.rows.length > 0) {
          setGridRows(draft.rows);
          if (draft.locationId) setSelectedLocationId(draft.locationId);
          if (draft.invDate) setDefaultInvDate(draft.invDate);
        }
      } else {
        setGridRows([
          createBlankGridRow({ invDate: defaultInvDate }),
          createBlankGridRow({ invDate: defaultInvDate }),
          createBlankGridRow({ invDate: defaultInvDate }),
        ]);
      }
      setViewMode("grid");
      requestAnimationFrame(() => focusCell(0, 0));
    },
    [defaultInvDate, focusCell]
  );

  // Load saved purchase into grid (for pending local edits or viewing)
  const loadPurchaseIntoGrid = (rec: PurchaseRecord) => {
    setEditingLocalId(rec.localId);
    setEditingFirestoreId(rec.firestoreId || null);
    setSelectedLocationId(rec.locationId || selectedLocationId);
    setDefaultInvDate(rec.invDate || getTodayYMD());
    setGridRows(
      rec.rows.map((r) => ({
        id: r.rowId || `prow_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        company: r.company,
        barcode: r.barcode,
        brandId: r.brandId,
        brandName: r.brandName,
        designNo: r.designNo,
        size: r.size,
        color: r.color,
        invDate: r.invDate,
        supplierId: r.supplierId,
        supplierName: r.supplierName,
        isThirdParty: r.isThirdParty,
        commissionPercentage: r.commissionPercentage,
        orgRate: String(r.orgRate),
        costRate: String(r.costRate),
        saleRate: String(r.saleRate),
        inQty: String(r.inQty),
        outQty: String(r.outQty),
        existingStock: r.existingStock,
        matchedProductId: r.matchedProductId,
        matchedVariantId: r.matchedVariantId,
      }))
    );
    setViewMode("grid");
    requestAnimationFrame(() => focusCell(0, 0));
  };

  // Global Keyboard Shortcuts
  useEffect(() => {
    const handleGlobalKey = (e: KeyboardEvent) => {
      if (searchModalOpen || variantModalOpen || viewingPurchase || deletingPurchase) {
        return;
      }

      if (e.altKey && e.key.toLowerCase() === "l") {
        e.preventDefault();
        setViewMode("list");
        return;
      }

      if (viewMode === "list") {
        if (e.altKey && e.key.toLowerCase() === "n" && isEditable) {
          e.preventDefault();
          openAddPurchaseGrid(false);
        }
        return;
      }

      // Grid Mode shortcuts
      if (e.key === "F2") {
        e.preventDefault();
        openProductLookup(activeCell.row);
      } else if (e.key === "F4") {
        e.preventDefault();
        openVariantMatrix(activeCell.row);
      } else if (e.altKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        handleAddRow(activeCell.row);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
        e.preventDefault();
        handleDuplicateRow(activeCell.row);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void handleSavePurchase(false);
      } else if (e.key === "F9" || ((e.ctrlKey || e.metaKey) && e.key === "Enter")) {
        e.preventDefault();
        void handleSavePurchase(true);
      }
    };

    window.addEventListener("keydown", handleGlobalKey);
    return () => window.removeEventListener("keydown", handleGlobalKey);
  }, [
    activeCell.row,
    deletingPurchase,
    handleAddRow,
    handleDuplicateRow,
    handleSavePurchase,
    isEditable,
    openAddPurchaseGrid,
    openProductLookup,
    openVariantMatrix,
    searchModalOpen,
    variantModalOpen,
    viewMode,
    viewingPurchase,
  ]);

  // Cell Keyboard Navigation Handler
  const handleCellKeyDown = (
    e: React.KeyboardEvent<HTMLElement>,
    rowIdx: number,
    colIdx: number,
    options?: { isBarcode?: boolean; isDesignNo?: boolean; isNumeric?: boolean; isButton?: boolean }
  ) => {
    const maxCol = GRID_COLUMNS.length - 1;

    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (rowIdx > 0) focusCell(rowIdx - 1, colIdx);
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (rowIdx < gridRows.length - 1) {
        focusCell(rowIdx + 1, colIdx);
      } else {
        handleAddRow(rowIdx);
      }
      return;
    }

    if (e.key === "ArrowLeft") {
      const target = e.target as HTMLInputElement;
      const atStart =
        options?.isButton ||
        options?.isNumeric ||
        e.altKey ||
        (target instanceof HTMLInputElement &&
          target.selectionStart === 0 &&
          target.selectionEnd === 0);
      if (atStart && colIdx > 0) {
        e.preventDefault();
        focusCell(rowIdx, colIdx - 1);
      }
      return;
    }

    if (e.key === "ArrowRight") {
      const target = e.target as HTMLInputElement;
      const atEnd =
        options?.isButton ||
        options?.isNumeric ||
        e.altKey ||
        (target instanceof HTMLInputElement &&
          target.selectionStart === target.value.length &&
          target.selectionEnd === target.value.length);
      if (atEnd && colIdx < maxCol) {
        e.preventDefault();
        focusCell(rowIdx, colIdx + 1);
      }
      return;
    }

    if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) {
      if (options?.isButton) return; // Let dropdown/datepicker button handle Enter to open
      e.preventDefault();
      if (options?.isBarcode) {
        const curBarcode = gridRows[rowIdx]?.barcode || "";
        const matched = tryDirectBarcodeMatch(rowIdx, curBarcode);
        if (matched) {
          focusCell(rowIdx, 11); // Jump straight to IN QTY on barcode scan match!
          return;
        }
      }
      if (colIdx < maxCol) {
        focusCell(rowIdx, colIdx + 1);
      } else if (rowIdx < gridRows.length - 1) {
        focusCell(rowIdx + 1, 0);
      } else {
        handleAddRow(rowIdx);
      }
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key === "Backspace") {
      e.preventDefault();
      handleDeleteRow(rowIdx);
    }
  };

  // Update a field on a specific grid row
  const updateGridRow = (rowIdx: number, patch: Partial<PurchaseGridRow>) => {
    setGridRows((prev) =>
      prev.map((row, idx) => (idx === rowIdx ? { ...row, ...patch } : row))
    );
  };

  // Grid Footer Live Summary Totals
  const gridTotals = useMemo(() => {
    let activeRows = 0;
    let totalIn = 0;
    let totalOut = 0;
    let totalCur = 0;
    let totalValue = 0;
    let totalCommission = 0;

    for (const r of gridRows) {
      if (!isRowNonEmpty(r)) continue;
      activeRows++;
      const m = computeGridRowMetrics(r);
      totalIn += m.inQty;
      totalOut += m.outQty;
      totalCur += m.currentQty;
      totalValue += m.purValue;
      totalCommission += m.commissionAmount;
    }

    return {
      activeRows,
      totalIn,
      totalOut,
      totalCur,
      totalValue: Number(totalValue.toFixed(2)),
      totalCommission: Number(totalCommission.toFixed(2)),
    };
  }, [gridRows]);

  // Ledger Delete Handler
  const handleConfirmDeletePurchase = async () => {
    if (!deletingPurchase || !isEditable) return;
    setDeleting(true);
    try {
      if (deletingPurchase.firestoreId && isOnline) {
        await deleteDoc(doc(db, "purchases", deletingPurchase.firestoreId));
      }
      const nextLocal = removeLocalPurchase(deletingPurchase.localId);
      setLocalPurchases(nextLocal);
      setFirestorePurchases((prev) =>
        prev.filter((p) => p.localId !== deletingPurchase.localId)
      );
      setToast({
        type: "success",
        message: `Purchase ${deletingPurchase.purchaseNo} deleted.`,
      });
      setDeletingPurchase(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to delete purchase";
      setToast({ type: "error", message: msg });
    } finally {
      setDeleting(false);
    }
  };

  // Ledger Filtered List & KPIs
  const filteredPurchases = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    return mergedPurchases.filter((p) => {
      if (syncFilter === "pending" && p.syncStatus === "synced") return false;
      if (syncFilter === "synced" && p.syncStatus !== "synced") return false;
      if (!q) return true;
      return (
        p.purchaseNo.toLowerCase().includes(q) ||
        p.invDate.toLowerCase().includes(q) ||
        p.locationName.toLowerCase().includes(q) ||
        p.rows.some(
          (r) =>
            r.supplierName.toLowerCase().includes(q) ||
            r.brandName.toLowerCase().includes(q) ||
            r.designNo.toLowerCase().includes(q) ||
            r.barcode.toLowerCase().includes(q) ||
            r.company.toLowerCase().includes(q)
        )
      );
    });
  }, [listSearch, mergedPurchases, syncFilter]);

  const currentMonthPrefix = todayYmd.slice(0, 7);
  const ledgerKpis = useMemo(() => {
    let monthSpend = 0;
    let totalCommission = 0;
    let totalUnits = 0;
    for (const p of mergedPurchases) {
      if (currentMonthPrefix && (p.invDate || "").startsWith(currentMonthPrefix)) {
        monthSpend += Number(p.totalPurValue || 0);
      }
      totalCommission += Number(p.totalCommission || 0);
      totalUnits += Number(p.totalNetQty || 0);
    }
    return {
      totalBills: mergedPurchases.length,
      monthSpend,
      totalCommission,
      totalUnits,
    };
  }, [currentMonthPrefix, mergedPurchases]);

  return (
    <div className="flex-1 flex flex-col h-[calc(100vh-3rem)] overflow-hidden bg-white select-none font-sans">
      {/* Top Header */}
      <div className="border-b border-zinc-200 bg-white px-5 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <div className="flex items-center gap-2 text-xs text-zinc-500 mb-0.5">
            <span>Purchase Manager</span>
            <span className="text-zinc-300">/</span>
            <span className="font-semibold text-zinc-800">
              {viewMode === "grid" ? "Add Purchase (Excel Sheet)" : "Purchases"}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                isOnline
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border-amber-200 bg-amber-50 text-amber-700"
              }`}
            >
              {isOnline ? <Wifi className="h-2.5 w-2.5" /> : <WifiOff className="h-2.5 w-2.5" />}
              <span>{isOnline ? "Online" : "Offline Local Mode"}</span>
            </span>
            {pendingSyncCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                <HardDrive className="h-2.5 w-2.5" />
                <span>{pendingSyncCount} Pending Sync</span>
              </span>
            )}
          </div>
          <h1 className="text-base font-bold text-zinc-900 tracking-tight">
            {viewMode === "grid" ? "Add Purchase — Fast Excel Entry" : "Purchases & Inward Register"}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {pendingSyncCount > 0 && (
            <button
              type="button"
              disabled={syncingAll}
              onClick={() => void handleSyncPending(false)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 px-3 py-1.5 text-xs font-semibold text-amber-800 transition-colors cursor-pointer disabled:opacity-50"
            >
              {syncingAll ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <UploadCloud className="h-3.5 w-3.5" />
              )}
              <span>{syncingAll ? "Syncing..." : `Sync Pending (${pendingSyncCount})`}</span>
            </button>
          )}

          <Link
            href="/purchases/analytics"
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 px-3 py-1.5 text-xs font-medium text-zinc-700 transition-colors"
          >
            <TrendingUp className="h-3.5 w-3.5 text-[#107548]" />
            <span>Purchase Analytics</span>
          </Link>

          {viewMode === "list" ? (
            <>
              <button
                type="button"
                onClick={() => void fetchMasterAndPurchases()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 px-3 py-1.5 text-xs font-medium text-zinc-700 transition-colors cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 text-zinc-500 ${loadingList ? "animate-spin" : ""}`} />
                <span className="hidden sm:inline">Refresh</span>
              </button>

              {showResumeDraft && isEditable && (
                <button
                  type="button"
                  onClick={() => openAddPurchaseGrid(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 px-3 py-1.5 text-xs font-semibold text-emerald-800 transition-colors cursor-pointer"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  <span>Resume Draft</span>
                </button>
              )}

              {isEditable && (
                <button
                  type="button"
                  onClick={() => openAddPurchaseGrid(false)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#107548] hover:bg-[#0e633d] px-3.5 py-1.5 text-xs font-medium text-white shadow-xs transition-colors cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Purchase (Excel)</span>
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={() => setViewMode("list")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 px-3 py-1.5 text-xs font-medium text-zinc-700 transition-colors cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to Register (Alt+L)</span>
            </button>
          )}
        </div>
      </div>

      {/* VIEW MODE 1: PURCHASES REGISTER LIST */}
      {viewMode === "list" ? (
        <div className="flex-1 flex flex-col overflow-hidden">
          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 border-b border-zinc-200 bg-zinc-50/60 px-5 py-3 shrink-0">
            <div className="rounded-xl border border-zinc-200 bg-white px-3.5 py-2.5">
              <div className="text-[11px] font-medium text-zinc-500">Total Purchase Bills</div>
              <div className="mt-0.5 text-lg font-bold text-zinc-900 font-mono">
                {ledgerKpis.totalBills}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-200 bg-white px-3.5 py-2.5">
              <div className="text-[11px] font-medium text-zinc-500">This Month Purchase</div>
              <div className="mt-0.5 text-lg font-bold text-[#107548] font-mono">
                {formatCurrency(ledgerKpis.monthSpend)}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-200 bg-white px-3.5 py-2.5">
              <div className="text-[11px] font-medium text-zinc-500">Net Stock Units Added</div>
              <div className="mt-0.5 text-lg font-bold text-zinc-900 font-mono">
                {ledgerKpis.totalUnits}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-200 bg-white px-3.5 py-2.5">
              <div className="text-[11px] font-medium text-zinc-500">Third-Party Commission</div>
              <div className="mt-0.5 text-lg font-bold text-amber-700 font-mono">
                {formatCurrency(ledgerKpis.totalCommission)}
              </div>
            </div>
          </div>

          {/* Search & Sync Filter Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 bg-white px-5 py-2.5 shrink-0">
            <div className="relative flex-1 min-w-[240px] max-w-md">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-400" />
              <input
                type="text"
                placeholder="Search by Purchase No, Supplier, Design No, Barcode, Brand..."
                value={listSearch}
                onChange={(e) => setListSearch(e.target.value)}
                className="w-full rounded-lg border border-zinc-200 bg-zinc-50/70 pl-8 pr-3 py-1.5 text-xs text-zinc-800 focus:border-emerald-500 focus:bg-white focus:outline-hidden"
              />
            </div>

            <div className="inline-flex rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 text-xs">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "synced", label: "Synced" },
                  { id: "pending", label: "Pending Local" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSyncFilter(tab.id)}
                  className={`rounded-md px-3 py-1 font-medium transition-colors cursor-pointer ${
                    syncFilter === tab.id
                      ? "bg-white text-zinc-900 shadow-2xs"
                      : "text-zinc-500 hover:text-zinc-800"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Ledger Table */}
          <div className="flex-1 overflow-auto bg-white">
            {loadingList && mergedPurchases.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-64 gap-3 text-zinc-400">
                <RefreshCw className="h-6 w-6 animate-spin text-emerald-600" />
                <span className="text-xs">Loading purchase register...</span>
              </div>
            ) : filteredPurchases.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-72 text-center p-6">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-[#107548] mb-3 border border-emerald-200">
                  <ShoppingBag className="h-6 w-6" />
                </div>
                <h3 className="text-sm font-semibold text-zinc-900">No purchase entries yet</h3>
                <p className="text-xs text-zinc-500 max-w-sm mt-1">
                  Click &quot;Add Purchase (Excel)&quot; or press <kbd className="rounded border border-zinc-300 bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px]">Alt+N</kbd> to record purchases rapidly with keyboard navigation and offline sync.
                </p>
                {isEditable && (
                  <button
                    type="button"
                    onClick={() => openAddPurchaseGrid(false)}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#107548] hover:bg-[#0e633d] px-4 py-2 text-xs font-medium text-white cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Open Add Purchase Grid</span>
                  </button>
                )}
              </div>
            ) : (
              <table className="w-full text-left text-xs border-collapse">
                <thead className="sticky top-0 bg-zinc-50 border-b border-zinc-200 text-zinc-500 font-mono text-[11px] uppercase z-10">
                  <tr>
                    <th className="px-4 py-2.5 border-r border-zinc-200/60">Purchase No</th>
                    <th className="px-4 py-2.5 border-r border-zinc-200/60">Inv Date</th>
                    <th className="px-4 py-2.5 border-r border-zinc-200/60">Location</th>
                    <th className="px-4 py-2.5 border-r border-zinc-200/60">Suppliers</th>
                    <th className="px-4 py-2.5 border-r border-zinc-200/60 text-center">Items</th>
                    <th className="px-4 py-2.5 border-r border-zinc-200/60 text-right">Net Qty</th>
                    <th className="px-4 py-2.5 border-r border-zinc-200/60 text-right">Pur Value</th>
                    <th className="px-4 py-2.5 border-r border-zinc-200/60 text-right">Commission</th>
                    <th className="px-4 py-2.5 border-r border-zinc-200/60 text-center">Sync Status</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 text-zinc-700">
                  {filteredPurchases.map((rec) => {
                    const supplierNames = Array.from(
                      new Set(rec.rows.map((r) => r.supplierName).filter(Boolean))
                    );
                    return (
                      <tr key={rec.localId} className="hover:bg-zinc-50/80 transition-colors">
                        <td className="px-4 py-2.5 border-r border-zinc-200/60 font-mono font-semibold text-zinc-900">
                          {rec.purchaseNo}
                        </td>
                        <td className="px-4 py-2.5 border-r border-zinc-200/60 font-mono">
                          {rec.invDate}
                        </td>
                        <td className="px-4 py-2.5 border-r border-zinc-200/60">
                          {rec.locationName}
                        </td>
                        <td className="px-4 py-2.5 border-r border-zinc-200/60 max-w-[200px] truncate">
                          {supplierNames.join(", ") || "—"}
                        </td>
                        <td className="px-4 py-2.5 border-r border-zinc-200/60 text-center font-mono">
                          {rec.rowCount}
                        </td>
                        <td className="px-4 py-2.5 border-r border-zinc-200/60 text-right font-mono font-medium">
                          {rec.totalNetQty}
                        </td>
                        <td className="px-4 py-2.5 border-r border-zinc-200/60 text-right font-mono font-semibold text-zinc-900">
                          {formatCurrency(rec.totalPurValue)}
                        </td>
                        <td className="px-4 py-2.5 border-r border-zinc-200/60 text-right font-mono text-amber-700">
                          {rec.totalCommission > 0 ? formatCurrency(rec.totalCommission) : "—"}
                        </td>
                        <td className="px-4 py-2.5 border-r border-zinc-200/60 text-center">
                          {rec.syncStatus === "synced" ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                              <Cloud className="h-3 w-3" />
                              Synced
                            </span>
                          ) : rec.syncStatus === "error" ? (
                            <span
                              title={rec.syncError || "Sync error"}
                              className="inline-flex items-center gap-1 rounded-full bg-rose-50 border border-rose-200 px-2 py-0.5 text-[10px] font-semibold text-rose-700"
                            >
                              <CloudOff className="h-3 w-3" />
                              Sync Error
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                              <HardDrive className="h-3 w-3" />
                              Saved Local
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => setViewingPurchase(rec)}
                              className="h-7 w-7 rounded-md flex items-center justify-center text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 cursor-pointer"
                              title="View purchase rows"
                              aria-label="View purchase rows"
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </button>
                            {isEditable && (
                              <button
                                type="button"
                                onClick={() => loadPurchaseIntoGrid(rec)}
                                className="h-7 w-7 rounded-md flex items-center justify-center text-zinc-500 hover:text-[#107548] hover:bg-emerald-50 cursor-pointer"
                                title="Edit in Excel grid"
                                aria-label="Edit in Excel grid"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {isEditable && (
                              <button
                                type="button"
                                onClick={() => setDeletingPurchase(rec)}
                                className="h-7 w-7 rounded-md flex items-center justify-center text-zinc-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                title="Delete purchase"
                                aria-label="Delete purchase"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      ) : (
        /* VIEW MODE 2: EXCEL-STYLE ADD PURCHASE GRID */
        <div className="flex-1 flex flex-col overflow-hidden bg-zinc-50/40">
          {/* Grid Top Control & Keyboard Bar */}
          <div className="border-b border-zinc-200 bg-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex flex-wrap items-center gap-3">
              <div className="w-52">
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-500 mb-1">
                  Target Stock Location
                </label>
                <SearchableDropdown
                  options={locationOptions}
                  value={selectedLocationId}
                  onChange={setSelectedLocationId}
                  placeholder="Select location..."
                  searchPlaceholder="Search warehouse/store..."
                  size="sm"
                />
              </div>

              <div className="w-40">
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-500 mb-1">
                  Default Inv Date
                </label>
                <CustomDateTimePicker
                  mode="date"
                  valueFormat="date"
                  value={defaultInvDate}
                  onChange={(d) => setDefaultInvDate(d)}
                  size="sm"
                />
              </div>

              <div className="pt-4 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => openProductLookup(activeCell.row)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 px-2.5 py-1.5 text-xs font-medium text-zinc-700 cursor-pointer"
                  title="Search existing product by Barcode, Shortcode or Name (F2)"
                >
                  <Search className="h-3.5 w-3.5 text-[#107548]" />
                  <span>Search Product (F2)</span>
                </button>

                <button
                  type="button"
                  onClick={() => openVariantMatrix(activeCell.row)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 px-2.5 py-1.5 text-xs font-medium text-zinc-700 cursor-pointer"
                  title="Generate Size & Color variants into rows (F4)"
                >
                  <Layers className="h-3.5 w-3.5 text-emerald-700" />
                  <span>+ Variants (F4)</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleAddRow(activeCell.row)}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 px-2.5 py-1.5 text-xs font-medium text-zinc-700 cursor-pointer"
                  title="Append new row (Alt+N)"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Row (Alt+N)</span>
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-3 sm:pt-0">
              <button
                type="button"
                disabled={savingPurchase}
                onClick={() => void handleSavePurchase(false)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white hover:bg-zinc-50 px-3 py-1.5 text-xs font-semibold text-zinc-800 cursor-pointer disabled:opacity-50"
                title="Save draft purchase locally in browser storage (Ctrl+S)"
              >
                <Save className="h-3.5 w-3.5 text-zinc-600" />
                <span>Save Local (Ctrl+S)</span>
              </button>

              <button
                type="button"
                disabled={savingPurchase}
                onClick={() => void handleSavePurchase(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#107548] hover:bg-[#0e633d] px-4 py-1.5 text-xs font-semibold text-white shadow-xs cursor-pointer disabled:opacity-50"
                title="Save locally first, then sync products, variants & stock to Firebase Firestore (F9 / Ctrl+Enter)"
              >
                {savingPurchase ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Check className="h-3.5 w-3.5" />
                )}
                <span>
                  {savingPurchase
                    ? "Saving..."
                    : isOnline
                    ? "Save & Sync Firebase (F9)"
                    : "Save Offline Queue (F9)"}
                </span>
              </button>
            </div>
          </div>

          {/* Compact Keyboard Hints Strip */}
          <div className="border-b border-zinc-200 bg-emerald-50/50 px-4 py-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-zinc-600 shrink-0">
            <span className="inline-flex items-center gap-1 font-semibold text-[#107548]">
              <Keyboard className="h-3.5 w-3.5" />
              Keyboard Controls:
            </span>
            <span><kbd className="font-mono bg-white border border-zinc-200 rounded px-1">Enter</kbd> Next cell / New row</span>
            <span><kbd className="font-mono bg-white border border-zinc-200 rounded px-1">Arrows</kbd> Navigate grid</span>
            <span><kbd className="font-mono bg-white border border-zinc-200 rounded px-1">F2</kbd> Search Product</span>
            <span><kbd className="font-mono bg-white border border-zinc-200 rounded px-1">F4</kbd> Sizes &amp; Colors</span>
            <span><kbd className="font-mono bg-white border border-zinc-200 rounded px-1">Ctrl+D</kbd> Duplicate row</span>
            <span><kbd className="font-mono bg-white border border-zinc-200 rounded px-1">Ctrl+Backspace</kbd> Remove row</span>
            <span><kbd className="font-mono bg-white border border-zinc-200 rounded px-1">F9</kbd> Save &amp; Sync</span>
          </div>

          {/* Excel Spreadsheet Table Container */}
          <div ref={gridContainerRef} className="flex-1 overflow-auto bg-white">
            <table className="min-w-[1640px] w-full text-left text-xs border-collapse">
              <thead className="sticky top-0 z-20 bg-zinc-100 border-b-2 border-zinc-300 text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-700">
                <tr>
                  <th className="w-20 px-2 py-2 border-r border-zinc-300 text-center bg-zinc-100">
                    SNO
                  </th>
                  <th className="w-32 px-2 py-2 border-r border-zinc-300">COMPANY</th>
                  <th className="w-36 px-2 py-2 border-r border-zinc-300">BARCODE</th>
                  <th className="w-40 px-2 py-2 border-r border-zinc-300">BRAND NAME</th>
                  <th className="w-40 px-2 py-2 border-r border-zinc-300">DESIGNNO</th>
                  <th className="w-24 px-2 py-2 border-r border-zinc-300">SIZE</th>
                  <th className="w-28 px-2 py-2 border-r border-zinc-300">COLOR</th>
                  <th className="w-34 px-2 py-2 border-r border-zinc-300">INVDATE</th>
                  <th className="w-44 px-2 py-2 border-r border-zinc-300">SUPPLIER NAME</th>
                  <th className="w-24 px-2 py-2 border-r border-zinc-300 text-right">ORG RATE</th>
                  <th className="w-24 px-2 py-2 border-r border-zinc-300 text-right">COST RATE</th>
                  <th className="w-24 px-2 py-2 border-r border-zinc-300 text-right">SALE RATE</th>
                  <th className="w-22 px-2 py-2 border-r border-zinc-300 text-right bg-emerald-50/70 text-emerald-900">
                    IN QTY
                  </th>
                  <th className="w-22 px-2 py-2 border-r border-zinc-300 text-right">OUT QTY</th>
                  <th className="w-28 px-2 py-2 border-r border-zinc-300 text-right bg-zinc-200/60">
                    CURRENT QTY
                  </th>
                  <th className="w-32 px-2 py-2 text-right bg-emerald-50/70 text-emerald-900">
                    PUR VALUE
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-zinc-200 text-xs">
                {gridRows.map((row, rIdx) => {
                  const metrics = computeGridRowMetrics(row);
                  const isActiveRow = activeCell.row === rIdx;
                  const cellRing = (cIdx: number) =>
                    isActiveRow && activeCell.col === cIdx
                      ? "ring-2 ring-inset ring-[#107548] bg-emerald-50/20"
                      : "";

                  return (
                    <tr
                      key={row.id}
                      className={`group transition-colors ${
                        isActiveRow ? "bg-emerald-50/15" : "hover:bg-zinc-50/70"
                      }`}
                    >
                      {/* 0: SNO + Row Status & Quick Actions */}
                      <td className="px-1.5 py-1 border-r border-zinc-200 bg-zinc-50/70 font-mono text-[11px]">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-semibold text-zinc-600 pl-1">{rIdx + 1}</span>
                          <span
                            title={
                              row.matchedProductId
                                ? `Matched existing product (${row.matchedProductTitle || row.designNo}) — will update stock`
                                : "New product will be created on sync"
                            }
                            className={`rounded px-1 py-0.2 text-[9px] font-bold uppercase ${
                              row.matchedProductId
                                ? "bg-emerald-100 text-emerald-800 border border-emerald-200"
                                : "bg-blue-50 text-blue-700 border border-blue-200"
                            }`}
                          >
                            {row.matchedProductId ? "UPD" : "NEW"}
                          </span>
                          <div className="flex items-center opacity-40 group-hover:opacity-100 transition-opacity">
                            <button
                              type="button"
                              onClick={() => handleDuplicateRow(rIdx)}
                              title="Duplicate row (Ctrl+D)"
                              className="p-0.5 text-zinc-500 hover:text-zinc-900 cursor-pointer"
                            >
                              <Copy className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteRow(rIdx)}
                              title="Delete row (Ctrl+Backspace)"
                              className="p-0.5 text-zinc-400 hover:text-rose-600 cursor-pointer"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      </td>

                      {/* 1 (col 0): COMPANY */}
                      <td
                        data-grid-row={rIdx}
                        data-grid-col={0}
                        className={`p-0 border-r border-zinc-200 ${cellRing(0)}`}
                      >
                        <input
                          type="text"
                          value={row.company}
                          placeholder="Company"
                          onFocus={() => setActiveCell({ row: rIdx, col: 0 })}
                          onChange={(e) => updateGridRow(rIdx, { company: e.target.value })}
                          onKeyDown={(e) => handleCellKeyDown(e, rIdx, 0)}
                          className="w-full h-8 px-2 text-xs bg-transparent text-zinc-900 focus:outline-hidden"
                        />
                      </td>

                      {/* 2 (col 1): BARCODE + Lookup Button */}
                      <td
                        data-grid-row={rIdx}
                        data-grid-col={1}
                        className={`p-0 border-r border-zinc-200 ${cellRing(1)}`}
                      >
                        <div className="flex items-center h-8">
                          <input
                            type="text"
                            value={row.barcode}
                            placeholder="Scan / Enter"
                            onFocus={() => setActiveCell({ row: rIdx, col: 1 })}
                            onChange={(e) => updateGridRow(rIdx, { barcode: e.target.value })}
                            onKeyDown={(e) =>
                              handleCellKeyDown(e, rIdx, 1, { isBarcode: true })
                            }
                            className="w-full h-full pl-2 pr-1 text-xs font-mono bg-transparent text-zinc-900 focus:outline-hidden"
                          />
                          <button
                            type="button"
                            onClick={() => openProductLookup(rIdx, row.barcode)}
                            title="Search product by barcode or shortcode (F2)"
                            className="h-full px-1.5 text-zinc-400 hover:text-[#107548] hover:bg-emerald-50 cursor-pointer shrink-0"
                            tabIndex={-1}
                          >
                            <Search className="h-3 w-3" />
                          </button>
                        </div>
                      </td>

                      {/* 3 (col 2): BRAND NAME (Custom SearchableDropdown) */}
                      <td
                        data-grid-row={rIdx}
                        data-grid-col={2}
                        className={`p-0.5 border-r border-zinc-200 ${cellRing(2)}`}
                        onFocusCapture={() => setActiveCell({ row: rIdx, col: 2 })}
                        onKeyDown={(e) =>
                          handleCellKeyDown(e, rIdx, 2, { isButton: true })
                        }
                      >
                        <SearchableDropdown
                          options={brandOptions}
                          value={row.brandName}
                          onChange={(val) => {
                            const found = brands.find(
                              (b) => b.name.toLowerCase() === val.toLowerCase()
                            );
                            updateGridRow(rIdx, {
                              brandName: val,
                              brandId: found?.id || "",
                            });
                          }}
                          placeholder="Brand..."
                          searchPlaceholder="Search or type brand..."
                          allowCustom
                          allowClear
                          size="sm"
                          triggerClassName="border-transparent bg-transparent rounded-none px-1.5 py-1"
                        />
                      </td>

                      {/* 4 (col 3): DESIGNNO + Search Button */}
                      <td
                        data-grid-row={rIdx}
                        data-grid-col={3}
                        className={`p-0 border-r border-zinc-200 ${cellRing(3)}`}
                      >
                        <div className="flex items-center h-8">
                          <input
                            type="text"
                            value={row.designNo}
                            placeholder="Design / Shortcode"
                            onFocus={() => setActiveCell({ row: rIdx, col: 3 })}
                            onChange={(e) => updateGridRow(rIdx, { designNo: e.target.value })}
                            onKeyDown={(e) =>
                              handleCellKeyDown(e, rIdx, 3, { isDesignNo: true })
                            }
                            className="w-full h-full pl-2 pr-1 text-xs font-medium bg-transparent text-zinc-900 focus:outline-hidden"
                          />
                          <button
                            type="button"
                            onClick={() => openProductLookup(rIdx, row.designNo)}
                            title="Search product by Design No / Shortcode (F2)"
                            className="h-full px-1.5 text-zinc-400 hover:text-[#107548] hover:bg-emerald-50 cursor-pointer shrink-0"
                            tabIndex={-1}
                          >
                            <Search className="h-3 w-3" />
                          </button>
                        </div>
                      </td>

                      {/* 5 (col 4): SIZE */}
                      <td
                        data-grid-row={rIdx}
                        data-grid-col={4}
                        className={`p-0 border-r border-zinc-200 ${cellRing(4)}`}
                      >
                        <div className="flex items-center h-8">
                          <input
                            type="text"
                            value={row.size}
                            placeholder="M, L..."
                            onFocus={() => setActiveCell({ row: rIdx, col: 4 })}
                            onChange={(e) => updateGridRow(rIdx, { size: e.target.value })}
                            onKeyDown={(e) => handleCellKeyDown(e, rIdx, 4)}
                            className="w-full h-full px-2 text-xs bg-transparent text-zinc-900 focus:outline-hidden"
                          />
                          <button
                            type="button"
                            onClick={() => openVariantMatrix(rIdx)}
                            title="Multi-size & color matrix (F4)"
                            className="h-full px-1 text-zinc-400 hover:text-[#107548] hover:bg-emerald-50 cursor-pointer shrink-0"
                            tabIndex={-1}
                          >
                            <Layers className="h-3 w-3" />
                          </button>
                        </div>
                      </td>

                      {/* 6 (col 5): COLOR */}
                      <td
                        data-grid-row={rIdx}
                        data-grid-col={5}
                        className={`p-0 border-r border-zinc-200 ${cellRing(5)}`}
                      >
                        <input
                          type="text"
                          value={row.color}
                          placeholder="Color"
                          onFocus={() => setActiveCell({ row: rIdx, col: 5 })}
                          onChange={(e) => updateGridRow(rIdx, { color: e.target.value })}
                          onKeyDown={(e) => handleCellKeyDown(e, rIdx, 5)}
                          className="w-full h-8 px-2 text-xs bg-transparent text-zinc-900 focus:outline-hidden"
                        />
                      </td>

                      {/* 7 (col 6): INVDATE (CustomDateTimePicker) */}
                      <td
                        data-grid-row={rIdx}
                        data-grid-col={6}
                        className={`p-0.5 border-r border-zinc-200 ${cellRing(6)}`}
                        onFocusCapture={() => setActiveCell({ row: rIdx, col: 6 })}
                        onKeyDown={(e) =>
                          handleCellKeyDown(e, rIdx, 6, { isButton: true })
                        }
                      >
                        <CustomDateTimePicker
                          mode="date"
                          valueFormat="date"
                          value={row.invDate}
                          onChange={(val) => updateGridRow(rIdx, { invDate: val })}
                          size="sm"
                          allowClear={false}
                          triggerClassName="border-transparent bg-transparent rounded-none px-1.5 py-1"
                        />
                      </td>

                      {/* 8 (col 7): SUPPLIER NAME (SearchableDropdown with auto Commission snapshot) */}
                      <td
                        data-grid-row={rIdx}
                        data-grid-col={7}
                        className={`p-0.5 border-r border-zinc-200 ${cellRing(7)}`}
                        onFocusCapture={() => setActiveCell({ row: rIdx, col: 7 })}
                        onKeyDown={(e) =>
                          handleCellKeyDown(e, rIdx, 7, { isButton: true })
                        }
                      >
                        <SearchableDropdown
                          options={supplierOptions}
                          value={row.supplierId || row.supplierName}
                          onChange={(val) => {
                            const found = suppliers.find(
                              (s) => s.id === val || s.name.toLowerCase() === val.toLowerCase()
                            );
                            if (found) {
                              updateGridRow(rIdx, {
                                supplierId: found.id,
                                supplierName: found.name,
                                isThirdParty: found.isThirdParty,
                                commissionPercentage: found.isThirdParty
                                  ? found.commissionPercentage
                                  : 0,
                              });
                            } else {
                              updateGridRow(rIdx, {
                                supplierId: "",
                                supplierName: val,
                                isThirdParty: false,
                                commissionPercentage: 0,
                              });
                            }
                          }}
                          placeholder="Supplier..."
                          searchPlaceholder="Search supplier..."
                          allowCustom
                          allowClear
                          size="sm"
                          minMenuWidth={240}
                          triggerClassName="border-transparent bg-transparent rounded-none px-1.5 py-1"
                        />
                      </td>

                      {/* 9 (col 8): ORG RATE */}
                      <td
                        data-grid-row={rIdx}
                        data-grid-col={8}
                        className={`p-0 border-r border-zinc-200 ${cellRing(8)}`}
                      >
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={row.orgRate}
                          placeholder="0"
                          onFocus={() => setActiveCell({ row: rIdx, col: 8 })}
                          onChange={(e) => updateGridRow(rIdx, { orgRate: e.target.value })}
                          onKeyDown={(e) =>
                            handleCellKeyDown(e, rIdx, 8, { isNumeric: true })
                          }
                          className="w-full h-8 px-2 text-right font-mono text-xs bg-transparent text-zinc-900 focus:outline-hidden"
                        />
                      </td>

                      {/* 10 (col 9): COST RATE */}
                      <td
                        data-grid-row={rIdx}
                        data-grid-col={9}
                        className={`p-0 border-r border-zinc-200 ${cellRing(9)}`}
                      >
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={row.costRate}
                          placeholder="0"
                          onFocus={() => setActiveCell({ row: rIdx, col: 9 })}
                          onChange={(e) => updateGridRow(rIdx, { costRate: e.target.value })}
                          onKeyDown={(e) =>
                            handleCellKeyDown(e, rIdx, 9, { isNumeric: true })
                          }
                          className="w-full h-8 px-2 text-right font-mono text-xs bg-transparent text-zinc-900 focus:outline-hidden"
                        />
                      </td>

                      {/* 11 (col 10): SALE RATE */}
                      <td
                        data-grid-row={rIdx}
                        data-grid-col={10}
                        className={`p-0 border-r border-zinc-200 ${cellRing(10)}`}
                      >
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={row.saleRate}
                          placeholder="0"
                          onFocus={() => setActiveCell({ row: rIdx, col: 10 })}
                          onChange={(e) => updateGridRow(rIdx, { saleRate: e.target.value })}
                          onKeyDown={(e) =>
                            handleCellKeyDown(e, rIdx, 10, { isNumeric: true })
                          }
                          className="w-full h-8 px-2 text-right font-mono text-xs bg-transparent text-zinc-900 focus:outline-hidden"
                        />
                      </td>

                      {/* 12 (col 11): IN QTY */}
                      <td
                        data-grid-row={rIdx}
                        data-grid-col={11}
                        className={`p-0 border-r border-zinc-200 bg-emerald-50/20 ${cellRing(11)}`}
                      >
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={row.inQty}
                          placeholder="0"
                          onFocus={() => setActiveCell({ row: rIdx, col: 11 })}
                          onChange={(e) => updateGridRow(rIdx, { inQty: e.target.value })}
                          onKeyDown={(e) =>
                            handleCellKeyDown(e, rIdx, 11, { isNumeric: true })
                          }
                          className="w-full h-8 px-2 text-right font-mono font-semibold text-xs bg-transparent text-emerald-900 focus:outline-hidden"
                        />
                      </td>

                      {/* 13 (col 12): OUT QTY */}
                      <td
                        data-grid-row={rIdx}
                        data-grid-col={12}
                        className={`p-0 border-r border-zinc-200 ${cellRing(12)}`}
                      >
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={row.outQty}
                          placeholder="0"
                          onFocus={() => setActiveCell({ row: rIdx, col: 12 })}
                          onChange={(e) => updateGridRow(rIdx, { outQty: e.target.value })}
                          onKeyDown={(e) =>
                            handleCellKeyDown(e, rIdx, 12, { isNumeric: true })
                          }
                          className="w-full h-8 px-2 text-right font-mono text-xs bg-transparent text-zinc-700 focus:outline-hidden"
                        />
                      </td>

                      {/* 14: CURRENT QTY (Auto-computed: Existing Stock + In Qty - Out Qty) */}
                      <td className="px-2 py-1 border-r border-zinc-200 bg-zinc-50/80 text-right font-mono text-xs">
                        <div className="flex items-center justify-end gap-1.5">
                          {row.existingStock > 0 && (
                            <span className="text-[10px] text-zinc-400">
                              ({row.existingStock})
                            </span>
                          )}
                          <span className="font-bold text-zinc-900">
                            {metrics.currentQty}
                          </span>
                        </div>
                      </td>

                      {/* 15: PUR VALUE + Optional Commission Sub-tag */}
                      <td className="px-2 py-1 bg-emerald-50/20 text-right font-mono text-xs">
                        <div className="font-bold text-zinc-900">
                          {formatCurrency(metrics.purValue)}
                        </div>
                        {row.isThirdParty && metrics.commissionAmount > 0 && (
                          <div className="text-[9px] text-amber-700 font-semibold">
                            Comm ({row.commissionPercentage}%): {formatCurrency(metrics.commissionAmount)}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Sticky Totals Footer */}
          <div className="border-t border-zinc-200 bg-zinc-50 px-5 py-2.5 flex flex-wrap items-center justify-between gap-4 text-xs font-mono shrink-0">
            <div className="flex flex-wrap items-center gap-4 text-zinc-600">
              <span>
                Filled Rows: <strong className="text-zinc-900">{gridTotals.activeRows}</strong>
              </span>
              <span>
                In Qty: <strong className="text-emerald-700">{gridTotals.totalIn}</strong>
              </span>
              <span>
                Out Qty: <strong className="text-zinc-800">{gridTotals.totalOut}</strong>
              </span>
              <span>
                Current Qty Sum: <strong className="text-zinc-900">{gridTotals.totalCur}</strong>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-5">
              {gridTotals.totalCommission > 0 && (
                <span className="text-amber-700">
                  Third-Party Commission:{" "}
                  <strong className="font-bold">{formatCurrency(gridTotals.totalCommission)}</strong>
                </span>
              )}
              <span className="text-sm text-zinc-900">
                Total Purchase Value:{" "}
                <strong className="font-bold text-[#107548]">
                  {formatCurrency(gridTotals.totalValue)}
                </strong>
              </span>
            </div>
          </div>
        </div>
      )}

      {/* F2: PRODUCT SEARCH LOOKUP MODAL */}
      {searchModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
          onClick={() => setSearchModalOpen(false)}
        >
          <div
            className="w-full max-w-3xl rounded-xl border border-zinc-200 bg-white shadow-2xl overflow-hidden flex flex-col max-h-[82vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-zinc-200 bg-zinc-50 px-5 py-3.5">
              <div>
                <h3 className="text-sm font-bold text-zinc-900">
                  Search Existing Product / Variant (Row {searchTargetRowIdx + 1})
                </h3>
                <p className="text-[11px] text-zinc-500">
                  Search by Barcode, Shortcode, Design No, Product Name, or Brand • Use ↑↓ and Enter to apply
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSearchModalOpen(false)}
                className="rounded-md p-1 text-zinc-400 hover:bg-zinc-200 hover:text-zinc-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-3 border-b border-zinc-200 bg-white">
              <div className="relative">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
                <input
                  ref={lookupInputRef}
                  type="text"
                  value={productLookupQuery}
                  onChange={(e) => {
                    setProductLookupQuery(e.target.value);
                    setLookupSelectedIdx(0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.preventDefault();
                      setSearchModalOpen(false);
                      focusCell(searchTargetRowIdx, 1);
                    } else if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setLookupSelectedIdx((prev) =>
                        Math.min(prev + 1, Math.max(0, filteredLookupEntries.length - 1))
                      );
                    } else if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setLookupSelectedIdx((prev) => Math.max(prev - 1, 0));
                    } else if (e.key === "Enter") {
                      e.preventDefault();
                      const chosen = filteredLookupEntries[lookupSelectedIdx];
                      if (chosen) {
                        applyCatalogEntryToRow(searchTargetRowIdx, chosen);
                        setSearchModalOpen(false);
                        focusCell(searchTargetRowIdx, 11); // Move to IN QTY
                      }
                    }
                  }}
                  placeholder="Type barcode, shortcode, design no, brand, or product name..."
                  className="w-full rounded-lg border border-zinc-300 pl-9 pr-3 py-2 text-xs text-zinc-900 focus:border-[#107548] focus:outline-hidden focus:ring-1 focus:ring-[#107548]"
                />
              </div>
            </div>

            <div className="flex-1 overflow-auto divide-y divide-zinc-100">
              {filteredLookupEntries.length === 0 ? (
                <div className="py-12 text-center text-xs text-zinc-500">
                  No existing product matches &quot;{productLookupQuery}&quot;. Close to create as a new product row.
                </div>
              ) : (
                filteredLookupEntries.map((entry, idx) => (
                  <button
                    key={entry.key}
                    type="button"
                    onClick={() => {
                      applyCatalogEntryToRow(searchTargetRowIdx, entry);
                      setSearchModalOpen(false);
                      focusCell(searchTargetRowIdx, 11);
                    }}
                    className={`w-full text-left px-4 py-2.5 flex items-center justify-between gap-4 transition-colors cursor-pointer ${
                      idx === lookupSelectedIdx
                        ? "bg-emerald-50 border-l-4 border-[#107548]"
                        : "hover:bg-zinc-50"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-zinc-900 truncate">
                          {entry.title}
                        </span>
                        {(entry.size || entry.color) && (
                          <span className="rounded bg-zinc-100 border border-zinc-200 px-1.5 py-0.2 text-[10px] font-medium text-zinc-700">
                            {[entry.color, entry.size].filter(Boolean).join(" / ")}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-3 text-[11px] font-mono text-zinc-500">
                        <span>Barcode: {entry.barcode || "—"}</span>
                        <span>Code/Design: {entry.shortcode || entry.designNo || "—"}</span>
                        {entry.brandName && <span>Brand: {entry.brandName}</span>}
                      </div>
                    </div>

                    <div className="text-right font-mono shrink-0">
                      <div className="text-xs font-bold text-[#107548]">
                        Sale: {formatCurrency(entry.saleRate)}
                      </div>
                      <div className="text-[11px] text-zinc-500">
                        Stock: <strong className="text-zinc-800">{entry.existingStock}</strong>
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* F4: QUICK MULTI-VARIANT BUILDER MODAL */}
      {variantModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
          onClick={() => setVariantModalOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-xl border border-zinc-200 bg-white shadow-2xl overflow-hidden text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-zinc-200 bg-zinc-50 px-5 py-3.5">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[#107548]" />
                <div>
                  <h3 className="text-sm font-bold text-zinc-900">
                    Add Size &amp; Color Variants (Row {variantTargetRowIdx + 1})
                  </h3>
                  <p className="text-[11px] text-zinc-500">
                    Expands selected Color × Size combinations into separate Excel purchase rows
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setVariantModalOpen(false)}
                className="rounded-md p-1 text-zinc-400 hover:bg-zinc-200 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* Colors */}
              <div>
                <label className="block text-xs font-semibold text-zinc-800 mb-2">
                  Select Colors ({selectedVarColors.length} selected)
                </label>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {Array.from(new Set([...STANDARD_COLORS, ...selectedVarColors])).map((c) => {
                    const active = selectedVarColors.includes(c);
                    return (
                      <button
                        key={c}
                        type="button"
                        onClick={() =>
                          setSelectedVarColors((prev) =>
                            prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]
                          )
                        }
                        className={`rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer transition-colors ${
                          active
                            ? "border-[#107548] bg-emerald-50 text-[#107548]"
                            : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
                        }`}
                      >
                        {c}
                      </button>
                    );
                  })}
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    placeholder="Custom color name..."
                    value={customColorInput}
                    onChange={(e) => setCustomColorInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && customColorInput.trim()) {
                        e.preventDefault();
                        const val = customColorInput.trim();
                        if (!selectedVarColors.includes(val)) {
                          setSelectedVarColors((prev) => [...prev, val]);
                        }
                        setCustomColorInput("");
                      }
                    }}
                    className="flex-1 rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs focus:border-[#107548] focus:outline-hidden"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const val = customColorInput.trim();
                      if (val && !selectedVarColors.includes(val)) {
                        setSelectedVarColors((prev) => [...prev, val]);
                      }
                      setCustomColorInput("");
                    }}
                    className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 cursor-pointer"
                  >
                    Add
                  </button>
                </div>
              </div>

              {/* Sizes */}
              <div>
                <label className="block text-xs font-semibold text-zinc-800 mb-2">
                  Select Sizes ({selectedVarSizes.length} selected)
                </label>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {Array.from(new Set([...STANDARD_SIZES, ...selectedVarSizes])).map((s) => {
                    const active = selectedVarSizes.includes(s);
                    return (
                      <button
                        key={s}
                        type="button"
                        onClick={() =>
                          setSelectedVarSizes((prev) =>
                            prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]
                          )
                        }
                        className={`rounded-md border px-2.5 py-1 text-xs font-mono font-medium cursor-pointer transition-colors ${
                          active
                            ? "border-[#107548] bg-emerald-50 text-[#107548]"
                            : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
                        }`}
                      >
                        {s}
                      </button>
                    );
                  })}
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    placeholder="Custom size (e.g. 38, 40, 42)..."
                    value={customSizeInput}
                    onChange={(e) => setCustomSizeInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && customSizeInput.trim()) {
                        e.preventDefault();
                        const val = customSizeInput.trim();
                        if (!selectedVarSizes.includes(val)) {
                          setSelectedVarSizes((prev) => [...prev, val]);
                        }
                        setCustomSizeInput("");
                      }
                    }}
                    className="flex-1 rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs focus:border-[#107548] focus:outline-hidden"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const val = customSizeInput.trim();
                      if (val && !selectedVarSizes.includes(val)) {
                        setSelectedVarSizes((prev) => [...prev, val]);
                      }
                      setCustomSizeInput("");
                    }}
                    className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 cursor-pointer"
                  >
                    Add
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-zinc-100">
                <span className="text-[11px] text-zinc-500">
                  Will create{" "}
                  <strong className="text-zinc-900">
                    {Math.max(1, selectedVarColors.length) *
                      Math.max(1, selectedVarSizes.length)}
                  </strong>{" "}
                  Excel rows
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setVariantModalOpen(false)}
                    className="rounded-lg border border-zinc-200 bg-white px-3.5 py-1.5 text-xs font-medium text-zinc-600 hover:bg-zinc-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleApplyVariantMatrix}
                    className="rounded-lg bg-[#107548] hover:bg-[#0e633d] px-4 py-1.5 text-xs font-semibold text-white cursor-pointer"
                  >
                    Generate Variant Rows
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* VIEW PURCHASE DETAILS MODAL */}
      {viewingPurchase && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
          onClick={() => setViewingPurchase(null)}
        >
          <div
            className="w-full max-w-5xl rounded-xl border border-zinc-200 bg-white shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-zinc-200 bg-zinc-50 px-5 py-3.5">
              <div>
                <h3 className="text-sm font-bold text-zinc-900">
                  Purchase {viewingPurchase.purchaseNo} — {viewingPurchase.locationName}
                </h3>
                <p className="text-xs text-zinc-500 font-mono">
                  Inv Date: {viewingPurchase.invDate} • {viewingPurchase.rowCount} items • Total:{" "}
                  {formatCurrency(viewingPurchase.totalPurValue)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewingPurchase(null)}
                className="rounded-md p-1 text-zinc-400 hover:bg-zinc-200 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-zinc-50 border-b border-zinc-200 font-mono text-[10px] uppercase text-zinc-600">
                  <tr>
                    <th className="px-3 py-2 border-r border-zinc-200">SNO</th>
                    <th className="px-3 py-2 border-r border-zinc-200">Company</th>
                    <th className="px-3 py-2 border-r border-zinc-200">Barcode</th>
                    <th className="px-3 py-2 border-r border-zinc-200">Brand</th>
                    <th className="px-3 py-2 border-r border-zinc-200">Design No</th>
                    <th className="px-3 py-2 border-r border-zinc-200">Size / Color</th>
                    <th className="px-3 py-2 border-r border-zinc-200">Supplier</th>
                    <th className="px-3 py-2 border-r border-zinc-200 text-right">Cost</th>
                    <th className="px-3 py-2 border-r border-zinc-200 text-right">Sale</th>
                    <th className="px-3 py-2 border-r border-zinc-200 text-right">In/Out</th>
                    <th className="px-3 py-2 border-r border-zinc-200 text-right">Cur Qty</th>
                    <th className="px-3 py-2 text-right">Pur Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {viewingPurchase.rows.map((r) => (
                    <tr key={r.rowId} className="hover:bg-zinc-50">
                      <td className="px-3 py-2 border-r border-zinc-100 font-mono">{r.sno}</td>
                      <td className="px-3 py-2 border-r border-zinc-100">{r.company}</td>
                      <td className="px-3 py-2 border-r border-zinc-100 font-mono">{r.barcode}</td>
                      <td className="px-3 py-2 border-r border-zinc-100">{r.brandName || "—"}</td>
                      <td className="px-3 py-2 border-r border-zinc-100 font-medium">{r.designNo}</td>
                      <td className="px-3 py-2 border-r border-zinc-100">
                        {[r.size, r.color].filter(Boolean).join(" / ") || "—"}
                      </td>
                      <td className="px-3 py-2 border-r border-zinc-100">
                        {r.supplierName}
                        {r.isThirdParty && (
                          <span className="ml-1 text-[10px] text-amber-700 font-mono">
                            ({r.commissionPercentage}%)
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 border-r border-zinc-100 text-right font-mono">
                        {formatCurrency(r.costRate)}
                      </td>
                      <td className="px-3 py-2 border-r border-zinc-100 text-right font-mono">
                        {formatCurrency(r.saleRate)}
                      </td>
                      <td className="px-3 py-2 border-r border-zinc-100 text-right font-mono">
                        +{r.inQty} / -{r.outQty}
                      </td>
                      <td className="px-3 py-2 border-r border-zinc-100 text-right font-mono font-bold">
                        {r.currentQty}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-semibold text-[#107548]">
                        {formatCurrency(r.purValue)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* DELETE PURCHASE CONFIRMATION MODAL */}
      {deletingPurchase && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
          onClick={() => !deleting && setDeletingPurchase(null)}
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
                  <h3 className="text-sm font-bold text-zinc-900">Delete Purchase Record?</h3>
                  <p className="text-[11px] text-zinc-500">{deletingPurchase.purchaseNo}</p>
                </div>
              </div>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeletingPurchase(null)}
                className="rounded-md p-1 text-zinc-400 hover:bg-zinc-200 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-zinc-600 leading-relaxed">
                Are you sure you want to remove purchase{" "}
                <strong className="text-zinc-900">{deletingPurchase.purchaseNo}</strong> from local &amp; Firestore purchase logs?
              </p>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-100">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setDeletingPurchase(null)}
                  className="rounded-lg border border-zinc-200 bg-white px-4 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => void handleConfirmDeletePurchase()}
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
