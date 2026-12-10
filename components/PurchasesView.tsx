"use client";

import {
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
} from "react";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  startAfter,
  updateDoc,
  where,
  type DocumentSnapshot,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/components/AuthContext";
import Toast, { type ToastMessage } from "@/components/Toast";
import SearchableDropdown, { type DropdownOption } from "@/components/SearchableDropdown";
import BarcodePrinterModal from "@/components/BarcodePrinterModal";
import { allocateDailySerials, allocateSingleDailyId } from "@/lib/dailySequence";
import {
  deleteBarcodeIndexEntries,
  writeBarcodeIndexEntries,
} from "@/lib/barcodeIndex";
import {
  calibrateBarcodePrinterSensor,
  getBarcodePrinterState,
  isBarcodePrinterConnected,
  sendBarcodePrinterBytes,
  setBarcodeLabelDimensions,
  subscribeBarcodePrinterState,
  tryAutoReconnectBarcodePrinter,
  type BarcodePrinterState,
} from "@/lib/barcodePrinter";
import {
  buildBatchUniqueBarcodePrinterPayload,
  openBrowserStickerBatchPrintWindow,
} from "@/lib/barcodePrint";
import BarcodeStickerPreview from "./BarcodeStickerPreview";
import {
  buildStickerConfigFromLayout,
  DEFAULT_BARCODE_LAYOUT,
  loadAllBarcodeLayouts,
  STATIC_DEFAULT_LAYOUTS,
  type BarcodeLayoutConfig,
} from "@/lib/barcodeLayouts";
import { DEFAULT_STORE_SETTINGS, getStoreSettings } from "@/lib/storeSettings";
import {
  Barcode,
  Check,
  ChevronLeft,
  ChevronRight,
  Eraser,
  Keyboard,
  Layers,
  Package,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShoppingBag,
  Trash2,
  X,
} from "lucide-react";

export interface PurchaseEntryRecord {
  id: string;
  purchaseNo: string;
  hasVariant: boolean;
  shortcode?: string;
  productId: string;
  productSku: string;
  productName: string;
  categoryId?: string;
  categoryName?: string;
  brand: string;
  size: string;
  color: string;
  design: string;
  listPrice: number;
  discountRupees: number;
  salePrice: number;
  layoutId: string;
  layoutName: string;
  stockCount: number;
  barcodes: string[];
  usedBarcodes?: string[];
  createdAt: string;
  updatedAt?: string;
  timestamp?: number;
}

interface ProductDropdownItem {
  id: string;
  sku: string;
  shortcode?: string;
  name: string;
  categoryId: string;
  categoryName: string;
}

const PAGE_SIZE = 24;

const NON_VARIANT_CELL_IDS = [
  "cell-product",
  "cell-listprice",
  "cell-discount",
  "cell-saleprice",
  "cell-layout",
  "cell-stockcount",
  "cell-savebtn",
] as const;

const VARIANT_ROW_0_IDS = [
  "cell-shortcode",
  "cell-product",
  "cell-brand",
  "cell-size",
  "cell-color",
  "cell-design",
] as const;

const VARIANT_ROW_1_IDS = [
  "cell-listprice",
  "cell-discount",
  "cell-saleprice",
  "cell-layout",
  "cell-stockcount",
  "cell-savebtn",
] as const;

const ALL_VARIANT_CELL_IDS = [...VARIANT_ROW_0_IDS, ...VARIANT_ROW_1_IDS];

function mapPurchaseDoc(docSnap: DocumentSnapshot): PurchaseEntryRecord {
  const d = docSnap.data() || {};
  const hasVarAttr = Boolean(d.brand || d.size || d.color || d.design);
  return {
    id: docSnap.id,
    purchaseNo: String(d.purchaseNo || d.shortcode || docSnap.id.slice(0, 8)),
    hasVariant: d.hasVariant !== undefined ? Boolean(d.hasVariant) : hasVarAttr,
    shortcode: typeof d.shortcode === "string" ? d.shortcode : "",
    productId: String(d.productId || ""),
    productSku: String(d.productSku || ""),
    productName: String(d.productName || d.title || "Untitled Product"),
    categoryId: String(d.categoryId || ""),
    categoryName: String(d.categoryName || ""),
    brand: String(d.brand || ""),
    size: String(d.size || ""),
    color: String(d.color || ""),
    design: String(d.design || ""),
    listPrice: Number(d.listPrice) || 0,
    discountRupees: Number(d.discountRupees) || 0,
    salePrice: Number(d.salePrice) || 0,
    layoutId: String(d.layoutId || DEFAULT_BARCODE_LAYOUT.id),
    layoutName: String(d.layoutName || DEFAULT_BARCODE_LAYOUT.name),
    stockCount: Number(d.stockCount) || 0,
    barcodes: Array.isArray(d.barcodes) ? d.barcodes.map(String) : [],
    usedBarcodes: Array.isArray(d.usedBarcodes) ? d.usedBarcodes.map(String) : [],
    createdAt: String(d.createdAt || ""),
    updatedAt: String(d.updatedAt || ""),
    timestamp: typeof d.timestamp === "number" ? d.timestamp : undefined,
  };
}

async function queryPurchasesCount(): Promise<number> {
  const coll = collection(db, "purchases");
  try {
    const snap = await getCountFromServer(coll);
    return snap.data().count;
  } catch {
    const all = await getDocs(coll);
    return all.size;
  }
}

async function queryPurchasesPage(prevCursor?: DocumentSnapshot) {
  const coll = collection(db, "purchases");
  const q = prevCursor
    ? query(coll, orderBy("createdAt", "desc"), startAfter(prevCursor), limit(PAGE_SIZE))
    : query(coll, orderBy("createdAt", "desc"), limit(PAGE_SIZE));

  let snap;
  try {
    snap = await getDocs(q);
  } catch {
    const fallbackQ = prevCursor
      ? query(coll, startAfter(prevCursor), limit(PAGE_SIZE))
      : query(coll, limit(PAGE_SIZE));
    snap = await getDocs(fallbackQ);
  }

  return {
    items: snap.docs.map(mapPurchaseDoc),
    lastDoc: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : undefined,
    hasMore: snap.docs.length === PAGE_SIZE,
  };
}

export default function PurchasesView() {
  const { canEdit } = useAuth();
  const isEditable = canEdit("/purchases");

  // Master Data
  const [products, setProducts] = useState<ProductDropdownItem[]>([]);
  const [brands, setBrands] = useState<Array<{ id: string; name: string }>>([]);
  const [layouts, setLayouts] = useState<BarcodeLayoutConfig[]>(STATIC_DEFAULT_LAYOUTS);
  const [businessName, setBusinessName] = useState(
    DEFAULT_STORE_SETTINGS.profile.businessName
  );

  // Add Purchase Form State: Variant vs Not Variant
  const [isVariant, setIsVariant] = useState<boolean>(false);
  const [shortcode, setShortcode] = useState("");
  const [shortcodeStatus, setShortcodeStatus] = useState<
    "idle" | "searching" | "existing" | "new"
  >("idle");
  const [productId, setProductId] = useState("");
  const [brand, setBrand] = useState("");
  const [size, setSize] = useState("");
  const [color, setColor] = useState("");
  const [design, setDesign] = useState("");
  const [listPrice, setListPrice] = useState("");
  const [discountRupees, setDiscountRupees] = useState("");
  const [salePrice, setSalePrice] = useState("");
  const [layoutId, setLayoutId] = useState(
    STATIC_DEFAULT_LAYOUTS[0]?.id || DEFAULT_BARCODE_LAYOUT.id
  );
  const [stockCount, setStockCount] = useState("1");

  // Post-Save Print Prompt Modal State
  const [saving, setSaving] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [pendingPrintPurchase, setPendingPrintPurchase] =
    useState<PurchaseEntryRecord | null>(null);
  const [pendingPrintIsPostSave, setPendingPrintIsPostSave] = useState(true);
  const [printModalLayoutId, setPrintModalLayoutId] = useState("");
  const [openedPrinterFromPrintPrompt, setOpenedPrinterFromPrintPrompt] =
    useState(false);

  // Barcode Printer State
  const [printerState, setPrinterState] = useState<BarcodePrinterState>(() =>
    getBarcodePrinterState()
  );
  const [isPrinterModalOpen, setIsPrinterModalOpen] = useState(false);

  // Paginated Purchases List State (Limit 24)
  const [purchases, setPurchases] = useState<PurchaseEntryRecord[]>([]);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [hasNextPage, setHasNextPage] = useState<boolean>(false);
  const [loadingList, setLoadingList] = useState<boolean>(true);
  const [listSearch, setListSearch] = useState<string>("");
  const pageSnapshotsRef = useRef<{ [page: number]: DocumentSnapshot }>({});

  const [toast, setToast] = useState<ToastMessage | null>(null);

  const focusCell = useCallback((cellId: string) => {
    const el = document.getElementById(cellId);
    if (el) {
      el.focus();
      if (el instanceof HTMLInputElement) {
        el.select();
      }
    }
  }, []);

  // Load Master Data + Initial Purchases Page (limit 24)
  useEffect(() => {
    let cancelled = false;
    const settings = getStoreSettings();
    if (settings.profile.businessName?.trim()) {
      queueMicrotask(() => setBusinessName(settings.profile.businessName.trim()));
    }

    const unsubPrinter = subscribeBarcodePrinterState((next) => setPrinterState(next));
    void tryAutoReconnectBarcodePrinter();

    async function initData() {
      try {
        const [prodSnap, brandSnap, layoutBundle, countVal, pageRes] = await Promise.all([
          getDocs(query(collection(db, "products"), limit(1000))),
          getDocs(collection(db, "brands")),
          loadAllBarcodeLayouts(),
          queryPurchasesCount(),
          queryPurchasesPage(),
        ]);

        if (cancelled) return;

        const prodList: ProductDropdownItem[] = prodSnap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              sku: String(data.sku || ""),
              shortcode: String(data.shortcode || ""),
              name: String(data.name || data.title || "Untitled Product"),
              categoryId: String(data.categoryId || ""),
              categoryName: String(data.categoryName || "General"),
            };
          })
          .sort((a, b) => a.name.localeCompare(b.name));

        const brandList = brandSnap.docs
          .map((d) => ({ id: d.id, name: String(d.data().name || "") }))
          .filter((b) => b.name)
          .sort((a, b) => a.name.localeCompare(b.name));

        const finalLayouts =
          layoutBundle.allLayouts.length > 0 ? layoutBundle.allLayouts : [DEFAULT_BARCODE_LAYOUT];

        setProducts(prodList);
        setBrands(brandList);
        setLayouts(finalLayouts);
        setLayoutId(layoutBundle.defaultLayoutId || finalLayouts[0].id);
        setTotalCount(countVal);
        setPurchases(pageRes.items);
        setHasNextPage(pageRes.hasMore);
        if (pageRes.lastDoc) {
          pageSnapshotsRef.current[1] = pageRes.lastDoc;
        }
      } catch (err) {
        if (!cancelled) {
          console.error("Failed loading purchases workspace:", err);
          setToast({ type: "error", message: "Failed to load purchases data." });
        }
      } finally {
        if (!cancelled) setLoadingList(false);
      }
    }

    void initData();
    return () => {
      cancelled = true;
      unsubPrinter();
    };
  }, []);

  const fetchPage = useCallback(async (pageToFetch: number) => {
    setLoadingList(true);
    try {
      const prevCursor =
        pageToFetch > 1 ? pageSnapshotsRef.current[pageToFetch - 1] : undefined;
      const { items, lastDoc, hasMore } = await queryPurchasesPage(prevCursor);
      setPurchases(items);
      setHasNextPage(hasMore);
      if (lastDoc) {
        pageSnapshotsRef.current[pageToFetch] = lastDoc;
      }
    } catch (err) {
      console.error("Failed fetching purchases page:", err);
      setToast({ type: "error", message: "Failed to load purchases list." });
    } finally {
      setLoadingList(false);
    }
  }, []);

  const handleRefreshList = useCallback(async () => {
    pageSnapshotsRef.current = {};
    setCurrentPage(1);
    const [countVal] = await Promise.all([queryPurchasesCount(), fetchPage(1)]);
    setTotalCount(countVal);
    setToast({ type: "info", message: "Refreshed latest 24 purchases." });
  }, [fetchPage]);

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  const handlePageChange = useCallback(
    (nextPage: number) => {
      if (nextPage < 1 || nextPage > totalPages || nextPage === currentPage || loadingList) {
        return;
      }
      setCurrentPage(nextPage);
      void fetchPage(nextPage);
    },
    [currentPage, fetchPage, loadingList, totalPages]
  );

  // Clear form helper
  const handleClearForm = useCallback(() => {
    setShortcode("");
    setShortcodeStatus("idle");
    setProductId("");
    setBrand("");
    setSize("");
    setColor("");
    setDesign("");
    setListPrice("");
    setDiscountRupees("");
    setSalePrice("");
    setStockCount("1");
    queueMicrotask(() => focusCell(isVariant ? "cell-shortcode" : "cell-product"));
  }, [focusCell, isVariant]);

  const handleModeSwitch = useCallback(
    (nextVariant: boolean) => {
      setIsVariant(nextVariant);
      if (!nextVariant) {
        setShortcode("");
        setShortcodeStatus("idle");
        setBrand("");
        setSize("");
        setColor("");
        setDesign("");
      }
      queueMicrotask(() => focusCell(nextVariant ? "cell-shortcode" : "cell-product"));
    },
    [focusCell]
  );

  // Lookup existing Variant Shortcode
  const handleLookupShortcode = useCallback(
    async (rawCode?: string, advanceOnComplete = false) => {
      const code = (rawCode ?? shortcode).trim().toUpperCase();
      if (!code) {
        setShortcodeStatus("idle");
        return;
      }
      setShortcode(code);
      setShortcodeStatus("searching");
      try {
        let data: Record<string, unknown> | null = null;
        const scSnap = await getDoc(doc(db, "shortcodes", code));
        if (scSnap.exists()) {
          data = scSnap.data() as Record<string, unknown>;
        } else {
          const fallbackSnap = await getDocs(
            query(collection(db, "purchases"), where("shortcode", "==", code), limit(1))
          );
          if (!fallbackSnap.empty) {
            data = fallbackSnap.docs[0].data() as Record<string, unknown>;
          }
        }

        if (data) {
          if (typeof data.productId === "string" && data.productId) {
            setProductId(data.productId);
          }
          setBrand(String(data.brand || ""));
          setSize(String(data.size || ""));
          setColor(String(data.color || ""));
          setDesign(String(data.design || ""));
          if (data.listPrice !== undefined) setListPrice(String(data.listPrice));
          if (data.discountRupees !== undefined) {
            setDiscountRupees(String(data.discountRupees));
          }
          if (data.salePrice !== undefined) setSalePrice(String(data.salePrice));
          if (typeof data.layoutId === "string" && data.layoutId) {
            setLayoutId(data.layoutId);
          }
          setShortcodeStatus("existing");
          setToast({
            type: "info",
            message: `Loaded Short Code ${code} details.`,
          });
          if (advanceOnComplete) {
            queueMicrotask(() => focusCell("cell-stockcount"));
          }
        } else {
          setShortcodeStatus("new");
          if (advanceOnComplete) {
            queueMicrotask(() => focusCell("cell-product"));
          }
        }
      } catch {
        setShortcodeStatus("idle");
        if (advanceOnComplete) {
          queueMicrotask(() => focusCell("cell-product"));
        }
      }
    },
    [focusCell, shortcode]
  );

  // Price calculation handlers
  const handleListPriceChange = (val: string) => {
    setListPrice(val);
    const lp = parseFloat(val);
    const disc = parseFloat(discountRupees) || 0;
    if (!Number.isNaN(lp)) {
      setSalePrice(String(Math.max(0, lp - disc)));
    } else if (val === "") {
      setSalePrice("");
    }
  };

  const handleDiscountChange = (val: string) => {
    setDiscountRupees(val);
    const lp = parseFloat(listPrice);
    const disc = parseFloat(val) || 0;
    if (!Number.isNaN(lp)) {
      setSalePrice(String(Math.max(0, lp - disc)));
    }
  };

  const handleSalePriceChange = (val: string) => {
    setSalePrice(val);
    const lp = parseFloat(listPrice);
    const sp = parseFloat(val);
    if (!Number.isNaN(lp) && !Number.isNaN(sp)) {
      setDiscountRupees(String(Math.max(0, lp - sp)));
    }
  };

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === productId) || null,
    [products, productId]
  );

  const selectedLayout = useMemo(
    () => layouts.find((l) => l.id === layoutId) || layouts[0] || DEFAULT_BARCODE_LAYOUT,
    [layoutId, layouts]
  );

  // Save Purchase immediately to Firestore with daily sequential Purchase ID & Barcodes
  const handleSavePurchase = useCallback(async () => {
    if (!isEditable) {
      setToast({ type: "error", message: "You have view-only permission on Purchases." });
      return;
    }
    if (saving) return;

    const cleanShortcode = isVariant ? shortcode.trim().toUpperCase() : "";
    if (isVariant && !cleanShortcode) {
      setToast({
        type: "error",
        message: "Please enter a Short Code for this Variant purchase.",
      });
      focusCell("cell-shortcode");
      return;
    }

    if (!selectedProduct) {
      setToast({ type: "error", message: "Please select a Product (SKU, Name)." });
      focusCell("cell-product");
      return;
    }
    const countNum = parseInt(stockCount, 10);
    if (!countNum || countNum < 1) {
      setToast({
        type: "error",
        message: `${isVariant ? "Count" : "Quantity"} must be at least 1.`,
      });
      focusCell("cell-stockcount");
      return;
    }

    const cleanBrand = isVariant ? brand.trim() : "";
    const cleanSize = isVariant ? size.trim() : "";
    const cleanColor = isVariant ? color.trim() : "";
    const cleanDesign = isVariant ? design.trim() : "";
    const lpNum = parseFloat(listPrice) || 0;
    const discNum = parseFloat(discountRupees) || 0;
    const spNum =
      salePrice !== "" ? parseFloat(salePrice) || 0 : Math.max(0, lpNum - discNum);

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const nowTs = Date.now();

      if (
        isVariant &&
        cleanBrand &&
        !brands.some((b) => b.name.toLowerCase() === cleanBrand.toLowerCase())
      ) {
        try {
          const bRef = await addDoc(collection(db, "brands"), {
            name: cleanBrand,
            status: "Active",
            createdAt: nowIso,
          });
          setBrands((prev) =>
            [...prev, { id: bRef.id, name: cleanBrand }].sort((a, b) =>
              a.name.localeCompare(b.name)
            )
          );
        } catch {
          // Non-blocking
        }
      }

      const [purchaseNo, barcodeAlloc] = await Promise.all([
        allocateSingleDailyId("purchases"),
        allocateDailySerials("barcodes", countNum),
      ]);
      const uniqueBarcodes = barcodeAlloc.values;

      const purchasePayload = {
        purchaseNo,
        hasVariant: isVariant,
        shortcode: cleanShortcode,
        productId: selectedProduct.id,
        productSku: selectedProduct.sku,
        productName: selectedProduct.name,
        categoryId: selectedProduct.categoryId,
        categoryName: selectedProduct.categoryName,
        brand: cleanBrand,
        size: cleanSize,
        color: cleanColor,
        design: cleanDesign,
        listPrice: lpNum,
        discountRupees: discNum,
        salePrice: spNum,
        layoutId: selectedLayout.id,
        layoutName: selectedLayout.name,
        stockCount: countNum,
        barcodes: uniqueBarcodes,
        usedBarcodes: [] as string[],
        createdAt: nowIso,
        updatedAt: nowIso,
        timestamp: nowTs,
      };

      const purRef = await addDoc(collection(db, "purchases"), purchasePayload);

      // Write lightweight O(1) barcode_index/{barcode} docs for instant POS & return lookups
      try {
        await writeBarcodeIndexEntries(db, uniqueBarcodes, {
          purchaseId: purRef.id,
          purchaseNo,
          hasVariant: isVariant,
          shortcode: cleanShortcode,
          productId: selectedProduct.id,
          productSku: selectedProduct.sku,
          productName: selectedProduct.name,
          categoryId: selectedProduct.categoryId,
          categoryName: selectedProduct.categoryName,
          brand: cleanBrand,
          size: cleanSize,
          color: cleanColor,
          design: cleanDesign,
          listPrice: lpNum,
          discountRupees: discNum,
          salePrice: spNum,
          createdAt: nowIso,
        });
      } catch {
        // Non-blocking; array-contains fallback remains available
      }

      // Persist/update variant shortcode template
      if (isVariant && cleanShortcode) {
        try {
          await setDoc(
            doc(db, "shortcodes", cleanShortcode),
            {
              shortcode: cleanShortcode,
              productId: selectedProduct.id,
              productSku: selectedProduct.sku,
              productName: selectedProduct.name,
              categoryId: selectedProduct.categoryId,
              categoryName: selectedProduct.categoryName,
              brand: cleanBrand,
              size: cleanSize,
              color: cleanColor,
              design: cleanDesign,
              listPrice: lpNum,
              discountRupees: discNum,
              salePrice: spNum,
              layoutId: selectedLayout.id,
              layoutName: selectedLayout.name,
              updatedAt: nowIso,
            },
            { merge: true }
          );
        } catch {
          // Non-blocking
        }
      }

      // Update product totalStock snapshot on product doc (non-blocking)
      try {
        const prodRef = doc(db, "products", selectedProduct.id);
        const prodSnap = await getDoc(prodRef);
        if (prodSnap.exists()) {
          const prevStock = Number(prodSnap.data()?.totalStock) || 0;
          await updateDoc(prodRef, {
            totalStock: prevStock + countNum,
            updatedAt: nowIso,
          });
        }
      } catch {
        // Non-blocking; ProductDetailView derives exact stock from barcodes
      }

      const savedRecord: PurchaseEntryRecord = {
        id: purRef.id,
        ...purchasePayload,
      };

      handleClearForm();
      pageSnapshotsRef.current = {};
      setCurrentPage(1);
      const newCount = await queryPurchasesCount();
      setTotalCount(newCount);
      await fetchPage(1);

      setToast({
        type: "success",
        message: `Purchase #${purchaseNo} saved (${countNum} barcodes generated)!`,
      });
      setPendingPrintIsPostSave(true);
      setPrintModalLayoutId(savedRecord.layoutId || selectedLayout.id);
      setPendingPrintPurchase(savedRecord);
    } catch (err) {
      console.error("Failed saving purchase:", err);
      setToast({
        type: "error",
        message: err instanceof Error ? err.message : "Failed to save purchase.",
      });
    } finally {
      setSaving(false);
    }
  }, [
    brand,
    brands,
    color,
    design,
    discountRupees,
    fetchPage,
    focusCell,
    handleClearForm,
    isEditable,
    isVariant,
    listPrice,
    salePrice,
    saving,
    selectedLayout.id,
    selectedLayout.name,
    selectedProduct,
    shortcode,
    size,
    stockCount,
  ]);

  const buildConfigsForPurchase = useCallback(
    (rec: PurchaseEntryRecord, overrideLayoutId?: string) => {
      const wantedId = overrideLayoutId || rec.layoutId || layoutId;
      const targetLayout =
        layouts.find((l) => l.id === wantedId) ||
        layouts.find((l) => l.isDefault) ||
        layouts[0] ||
        DEFAULT_BARCODE_LAYOUT;
      const codes = rec.barcodes.length > 0 ? rec.barcodes : [rec.purchaseNo || "000000001"];

      const resolvedWidthMm = targetLayout.isStatic
        ? printerState.stickerWidthMm || targetLayout.stickerWidthMm
        : targetLayout.stickerWidthMm;
      const resolvedHeightMm = targetLayout.isStatic
        ? printerState.stickerHeightMm || targetLayout.stickerHeightMm
        : targetLayout.stickerHeightMm;

      const stickerConfigs = codes.map((bc) =>
        buildStickerConfigFromLayout({
          layout: targetLayout,
          barcode: bc,
          businessName,
          productName: rec.productName,
          shortcode: rec.shortcode || "",
          brand: rec.brand,
          size: rec.size,
          color: rec.color,
          design: rec.design,
          categoryName: rec.categoryName,
          listPrice: rec.listPrice,
          discountRupees: rec.discountRupees,
          salePrice: rec.salePrice,
          stickerWidthMm: resolvedWidthMm,
          stickerHeightMm: resolvedHeightMm,
          gapMm: printerState.gapMm,
          xOffsetMm: printerState.xOffsetMm,
          yOffsetMm: printerState.yOffsetMm,
        })
      );

      return { targetLayout, codes, stickerConfigs };
    },
    [
      businessName,
      layoutId,
      layouts,
      printerState.gapMm,
      printerState.stickerHeightMm,
      printerState.stickerWidthMm,
      printerState.xOffsetMm,
      printerState.yOffsetMm,
    ]
  );

  // Print unique barcodes to connected hardware printer
  const printPurchaseStickers = useCallback(
    async (rec: PurchaseEntryRecord, closePromptAfter = false, overrideLayoutId?: string) => {
      if (!isBarcodePrinterConnected()) {
        await tryAutoReconnectBarcodePrinter();
      }
      if (!isBarcodePrinterConnected()) {
        setOpenedPrinterFromPrintPrompt(closePromptAfter);
        setIsPrinterModalOpen(true);
        setToast({ type: "info", message: "Connect your Barcode Sticker Printer first." });
        return;
      }
      const { targetLayout, codes, stickerConfigs } = buildConfigsForPurchase(
        rec,
        overrideLayoutId
      );

      setPrinting(true);
      try {
        const bytes = buildBatchUniqueBarcodePrinterPayload(
          stickerConfigs,
          printerState.commandLanguage
        );
        await sendBarcodePrinterBytes(bytes);
        setToast({
          type: "success",
          message: `Printed ${codes.length} unique stickers for #${rec.purchaseNo} (${targetLayout.name}).`,
        });
        if (closePromptAfter) {
          setPendingPrintPurchase(null);
          queueMicrotask(() => focusCell("cell-product"));
        }
      } catch (err) {
        setToast({
          type: "error",
          message: err instanceof Error ? err.message : "Failed to print barcodes.",
        });
      } finally {
        setPrinting(false);
      }
    },
    [buildConfigsForPurchase, focusCell, printerState.commandLanguage]
  );

  const handleBrowserPrintPurchase = useCallback(
    (rec: PurchaseEntryRecord, closePromptAfter = false, overrideLayoutId?: string) => {
      const { targetLayout, codes, stickerConfigs } = buildConfigsForPurchase(
        rec,
        overrideLayoutId
      );
      const ok = openBrowserStickerBatchPrintWindow(
        stickerConfigs,
        `Purchase #${rec.purchaseNo} - ${targetLayout.name}`
      );
      if (!ok) {
        setToast({
          type: "error",
          message: "Pop-up blocked. Please allow pop-ups to print barcode stickers.",
        });
        return;
      }
      setToast({
        type: "success",
        message: `Opened print view for ${codes.length} stickers (${targetLayout.name}).`,
      });
      if (closePromptAfter) {
        setPendingPrintPurchase(null);
        queueMicrotask(() => focusCell("cell-product"));
      }
    },
    [buildConfigsForPurchase, focusCell]
  );

  useEffect(() => {
    if (
      openedPrinterFromPrintPrompt &&
      isPrinterModalOpen &&
      printerState.isConnected &&
      pendingPrintPurchase
    ) {
      const timer = window.setTimeout(() => {
        setIsPrinterModalOpen(false);
        setOpenedPrinterFromPrintPrompt(false);
        setToast({
          type: "success",
          message: `Printer "${printerState.deviceName}" connected! Ready to print.`,
        });
      }, 350);
      return () => window.clearTimeout(timer);
    }
  }, [
    isPrinterModalOpen,
    openedPrinterFromPrintPrompt,
    pendingPrintPurchase,
    printerState.deviceName,
    printerState.isConnected,
  ]);

  const handleDeletePurchase = async (rec: PurchaseEntryRecord) => {
    if (!confirm(`Delete purchase #${rec.purchaseNo} (${rec.productName})?`)) {
      return;
    }
    try {
      await deleteDoc(doc(db, "purchases", rec.id));
      if (Array.isArray(rec.barcodes) && rec.barcodes.length > 0) {
        try {
          await deleteBarcodeIndexEntries(db, rec.barcodes);
        } catch {
          // Non-blocking
        }
      }
      if (rec.productId && rec.stockCount > 0) {
        try {
          const prodRef = doc(db, "products", rec.productId);
          const prodSnap = await getDoc(prodRef);
          if (prodSnap.exists()) {
            const cur = Number(prodSnap.data()?.totalStock) || 0;
            const unusedInRec = Math.max(
              0,
              (rec.barcodes?.length || rec.stockCount) - (rec.usedBarcodes?.length || 0)
            );
            await updateDoc(prodRef, {
              totalStock: Math.max(0, cur - unusedInRec),
              updatedAt: new Date().toISOString(),
            });
          }
        } catch {
          // Non-blocking
        }
      }
      const remaining = purchases.filter((p) => p.id !== rec.id);
      setTotalCount((c) => Math.max(0, c - 1));
      if (remaining.length === 0 && currentPage > 1) {
        const prev = currentPage - 1;
        setCurrentPage(prev);
        await fetchPage(prev);
      } else {
        setPurchases(remaining);
      }
      setToast({ type: "success", message: `Deleted purchase #${rec.purchaseNo}.` });
    } catch {
      setToast({ type: "error", message: "Failed to delete purchase." });
    }
  };

  // Excel-like keyboard navigation handler across active cells
  const handleCellKeyDown = (cellId: string, e: React.KeyboardEvent<HTMLElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;

    const activeOrder: readonly string[] = isVariant
      ? ALL_VARIANT_CELL_IDS
      : NON_VARIANT_CELL_IDS;
    const flatIdx = activeOrder.indexOf(cellId);

    if (e.key === "Enter") {
      if (cellId === "cell-shortcode") {
        e.preventDefault();
        void handleLookupShortcode(undefined, true);
        return;
      }
      if (cellId === "cell-savebtn") {
        e.preventDefault();
        void handleSavePurchase();
        return;
      }
      e.preventDefault();
      const nextId = activeOrder[flatIdx + 1];
      if (nextId) focusCell(nextId);
      return;
    }

    if (isVariant) {
      const row0Idx = VARIANT_ROW_0_IDS.indexOf(cellId as (typeof VARIANT_ROW_0_IDS)[number]);
      const row1Idx = VARIANT_ROW_1_IDS.indexOf(cellId as (typeof VARIANT_ROW_1_IDS)[number]);

      if (e.key === "ArrowDown" && row0Idx !== -1 && VARIANT_ROW_1_IDS[row0Idx]) {
        e.preventDefault();
        focusCell(VARIANT_ROW_1_IDS[row0Idx]);
        return;
      }
      if (e.key === "ArrowUp" && row1Idx !== -1 && VARIANT_ROW_0_IDS[row1Idx]) {
        e.preventDefault();
        focusCell(VARIANT_ROW_0_IDS[row1Idx]);
        return;
      }
    }

    if (e.key === "ArrowRight") {
      const target = e.currentTarget;
      const atEnd =
        !(target instanceof HTMLInputElement) ||
        target.type === "number" ||
        target.selectionStart === target.value.length;
      if (atEnd && flatIdx >= 0 && flatIdx < activeOrder.length - 1) {
        e.preventDefault();
        focusCell(activeOrder[flatIdx + 1]);
      }
      return;
    }

    if (e.key === "ArrowLeft") {
      const target = e.currentTarget;
      const atStart =
        !(target instanceof HTMLInputElement) ||
        target.type === "number" ||
        target.selectionStart === 0;
      if (atStart && flatIdx > 0) {
        e.preventDefault();
        focusCell(activeOrder[flatIdx - 1]);
      }
    }
  };

  // Page-level keyboard shortcuts
  useEffect(() => {
    const handleShortcut = (e: KeyboardEvent) => {
      if (isPrinterModalOpen) return;

      if (pendingPrintPurchase) {
        const activeTag = document.activeElement?.tagName;
        const isTyping = activeTag === "INPUT" || activeTag === "TEXTAREA";
        if (isTyping && e.key !== "Escape") return;

        const connected = isBarcodePrinterConnected();
        if (e.key === "Escape" || e.key.toLowerCase() === "n") {
          e.preventDefault();
          setPendingPrintPurchase(null);
          queueMicrotask(() => focusCell("cell-product"));
          return;
        }
        if (connected) {
          if (e.key === "Enter" || e.key.toLowerCase() === "y") {
            e.preventDefault();
            void printPurchaseStickers(pendingPrintPurchase, true, printModalLayoutId);
            return;
          }
        } else {
          if (e.key === "Enter" || e.key.toLowerCase() === "c") {
            e.preventDefault();
            setOpenedPrinterFromPrintPrompt(true);
            setIsPrinterModalOpen(true);
            return;
          }
        }
        return;
      }

      if (e.key === "F2") {
        e.preventDefault();
        focusCell("cell-product");
      } else if (e.key === "F3") {
        e.preventDefault();
        handleModeSwitch(!isVariant);
      } else if (e.key === "F4") {
        e.preventDefault();
        handleClearForm();
      } else if (e.key === "F7") {
        e.preventDefault();
        void handleRefreshList();
      } else if (e.key === "F8") {
        e.preventDefault();
        setOpenedPrinterFromPrintPrompt(false);
        setIsPrinterModalOpen(true);
      } else if (e.key === "F9") {
        e.preventDefault();
        void handleSavePurchase();
      } else if (e.altKey && e.key === "ArrowLeft") {
        e.preventDefault();
        handlePageChange(currentPage - 1);
      } else if (e.altKey && e.key === "ArrowRight") {
        e.preventDefault();
        handlePageChange(currentPage + 1);
      }
    };

    window.addEventListener("keydown", handleShortcut);
    return () => {
      window.removeEventListener("keydown", handleShortcut);
    };
  }, [
    currentPage,
    focusCell,
    handleClearForm,
    handleModeSwitch,
    handlePageChange,
    handleRefreshList,
    handleSavePurchase,
    isPrinterModalOpen,
    isVariant,
    pendingPrintPurchase,
    printModalLayoutId,
    printPurchaseStickers,
  ]);

  const modalPreviewConfig = useMemo(() => {
    if (!pendingPrintPurchase) return null;
    const { stickerConfigs } = buildConfigsForPurchase(
      pendingPrintPurchase,
      printModalLayoutId || pendingPrintPurchase.layoutId
    );
    return stickerConfigs[0] || null;
  }, [buildConfigsForPurchase, pendingPrintPurchase, printModalLayoutId]);

  const productOptions: DropdownOption[] = useMemo(
    () =>
      products.map((p) => {
        const codePart = [p.shortcode, p.sku].filter(Boolean).join(" / ");
        return {
          value: p.id,
          label: codePart ? `${codePart} — ${p.name}` : p.name,
          sublabel: p.categoryName,
        };
      }),
    [products]
  );

  const brandOptions: DropdownOption[] = useMemo(
    () => brands.map((b) => ({ value: b.name, label: b.name })),
    [brands]
  );

  const layoutOptions: DropdownOption[] = useMemo(
    () =>
      layouts.map((l) => ({
        value: l.id,
        label: l.name,
        sublabel: `${l.stickerWidthMm}×${l.stickerHeightMm}mm • ${l.symbology.toUpperCase()}`,
      })),
    [layouts]
  );

  const qLower = listSearch.trim().toLowerCase();
  const displayedPurchases = purchases.filter((p) => {
    if (!qLower) return true;
    return (
      p.purchaseNo.toLowerCase().includes(qLower) ||
      p.productName.toLowerCase().includes(qLower) ||
      p.productSku.toLowerCase().includes(qLower) ||
      p.brand.toLowerCase().includes(qLower) ||
      p.design.toLowerCase().includes(qLower) ||
      p.barcodes.some((bc) => bc.toLowerCase().includes(qLower))
    );
  });

  const startItem = totalCount === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1;
  const endItem =
    totalCount === 0 ? 0 : Math.min((currentPage - 1) * PAGE_SIZE + purchases.length, totalCount);

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-y-auto bg-zinc-50/40 font-sans select-none">
      <Toast toast={toast} onClose={() => setToast(null)} />

      <BarcodePrinterModal
        isOpen={isPrinterModalOpen}
        onClose={() => {
          setIsPrinterModalOpen(false);
          setOpenedPrinterFromPrintPrompt(false);
        }}
        businessName={businessName}
      />

      {/* Post-Save Print / Connect Barcode Printer Prompt */}
      {pendingPrintPurchase && !isPrinterModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
          onClick={() => {
            if (!printing) {
              setPendingPrintPurchase(null);
              queueMicrotask(() => focusCell("cell-product"));
            }
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white shadow-2xl overflow-hidden text-zinc-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="border-b border-zinc-100 bg-zinc-50 px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div
                  className={`flex h-9 w-9 items-center justify-center rounded-lg border ${
                    printerState.isConnected
                      ? "bg-emerald-50 text-[#107548] border-emerald-200"
                      : "bg-amber-50 text-amber-700 border-amber-200"
                  }`}
                >
                  <Printer className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-zinc-900">
                    {pendingPrintIsPostSave
                      ? printerState.isConnected
                        ? "Purchase Saved! Print Barcode Stickers?"
                        : "Purchase Saved! Print or Connect Printer"
                      : `Print Barcodes — #${pendingPrintPurchase.purchaseNo}`}
                  </h3>
                  <p className="text-[11px] text-zinc-500">
                    {pendingPrintPurchase.stockCount} unique barcodes • Choose layout &amp; print
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPendingPrintPurchase(null);
                  queueMicrotask(() => focusCell("cell-product"));
                }}
                disabled={printing}
                className="rounded-md p-1 text-zinc-400 hover:bg-zinc-200 hover:text-zinc-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs">
              <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 space-y-1">
                <div className="flex justify-between gap-3">
                  <span className="text-zinc-500">Purchase ID:</span>
                  <span className="font-mono font-bold text-emerald-700">
                    #{pendingPrintPurchase.purchaseNo}
                  </span>
                </div>
                {pendingPrintPurchase.shortcode && (
                  <div className="flex justify-between gap-3">
                    <span className="text-zinc-500">Short Code:</span>
                    <span className="font-mono font-bold text-blue-700">
                      {pendingPrintPurchase.shortcode}
                    </span>
                  </div>
                )}
                <div className="flex justify-between gap-3">
                  <span className="text-zinc-500">Product:</span>
                  <span className="font-semibold text-zinc-900 text-right truncate">
                    {pendingPrintPurchase.productSku
                      ? `${pendingPrintPurchase.productSku} — `
                      : ""}
                    {pendingPrintPurchase.productName}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-500">MRP / Sale / Qty:</span>
                  <span className="font-mono font-semibold text-zinc-900">
                    ₹{pendingPrintPurchase.listPrice.toFixed(0)} → ₹
                    {pendingPrintPurchase.salePrice.toFixed(0)} •{" "}
                    {pendingPrintPurchase.stockCount} stickers
                  </span>
                </div>
              </div>

              {/* Select Layout to Print */}
              <div className="space-y-1">
                <label className="block text-[11px] font-semibold text-zinc-700">
                  Selected Barcode Layout
                </label>
                <SearchableDropdown
                  size="sm"
                  options={layoutOptions}
                  value={printModalLayoutId || pendingPrintPurchase.layoutId}
                  onChange={(val) => setPrintModalLayoutId(val)}
                  searchPlaceholder="Search layouts (Default, Size, Offer)..."
                />
              </div>

              {/* Live Visual Preview in Selected Layout */}
              {modalPreviewConfig && (
                <div className="rounded-xl border border-zinc-200 bg-zinc-50/80 p-3 flex flex-col items-center">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400 mb-1.5">
                    Sticker Preview ({modalPreviewConfig.stickerWidthMm}×
                    {modalPreviewConfig.stickerHeightMm}mm)
                  </span>
                  <div className="w-full max-w-[290px]">
                    <BarcodeStickerPreview config={modalPreviewConfig} compact />
                  </div>
                </div>
              )}

              {printerState.isConnected ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-emerald-800 font-medium">
                    <span className="truncate">Connected: {printerState.deviceName}</span>
                    <button
                      type="button"
                      disabled={printing}
                      onClick={() => {
                        void calibrateBarcodePrinterSensor()
                          .then(() =>
                            setToast({
                              type: "success",
                              message: "Sent gap sensor calibration to GoDEX printer.",
                            })
                          )
                          .catch((err) =>
                            setToast({
                              type: "error",
                              message:
                                err instanceof Error ? err.message : "Calibration failed.",
                            })
                          );
                      }}
                      className="shrink-0 rounded border border-emerald-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-[#107548] hover:bg-emerald-100 cursor-pointer"
                    >
                      Calibrate Gap
                    </button>
                  </div>
                  <div className="space-y-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-2 text-[10px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-zinc-600">Roll Size Presets:</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setBarcodeLabelDimensions({
                              stickerWidthMm: 50,
                              stickerHeightMm: 25,
                              gapMm: 2,
                            })
                          }
                          className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold cursor-pointer ${
                            printerState.stickerWidthMm === 50 &&
                            printerState.stickerHeightMm === 25
                              ? "border-[#107548] bg-emerald-50 text-[#107548]"
                              : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-100"
                          }`}
                        >
                          50×25mm
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setBarcodeLabelDimensions({
                              stickerWidthMm: 50,
                              stickerHeightMm: 30,
                              gapMm: 2,
                            })
                          }
                          className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold cursor-pointer ${
                            printerState.stickerWidthMm === 50 &&
                            printerState.stickerHeightMm === 30
                              ? "border-[#107548] bg-emerald-50 text-[#107548]"
                              : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-100"
                          }`}
                        >
                          50×30mm
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-5 gap-1.5">
                      <label className="block">
                        <span className="font-semibold text-zinc-600">W (mm)</span>
                        <input
                          key={`w-${printerState.stickerWidthMm}`}
                          type="number"
                          min={20}
                          max={120}
                          defaultValue={printerState.stickerWidthMm}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") e.currentTarget.blur();
                          }}
                          onBlur={(e) =>
                            setBarcodeLabelDimensions({
                              stickerWidthMm: Math.max(
                                20,
                                Math.min(120, parseInt(e.target.value, 10) || 50)
                              ),
                            })
                          }
                          className="mt-0.5 w-full rounded border border-zinc-200 bg-white px-1.5 py-1 font-mono text-xs text-zinc-900"
                        />
                      </label>
                      <label className="block">
                        <span className="font-semibold text-zinc-600">H (mm)</span>
                        <input
                          key={`h-${printerState.stickerHeightMm}`}
                          type="number"
                          min={15}
                          max={100}
                          defaultValue={printerState.stickerHeightMm}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") e.currentTarget.blur();
                          }}
                          onBlur={(e) =>
                            setBarcodeLabelDimensions({
                              stickerHeightMm: Math.max(
                                15,
                                Math.min(100, parseInt(e.target.value, 10) || 25)
                              ),
                            })
                          }
                          className="mt-0.5 w-full rounded border border-zinc-200 bg-white px-1.5 py-1 font-mono text-xs text-zinc-900"
                        />
                      </label>
                      <label className="block">
                        <span className="font-semibold text-zinc-600">Gap (mm)</span>
                        <input
                          key={`g-${printerState.gapMm}`}
                          type="number"
                          min={1}
                          max={10}
                          defaultValue={printerState.gapMm}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") e.currentTarget.blur();
                          }}
                          onBlur={(e) =>
                            setBarcodeLabelDimensions({
                              gapMm: Math.max(1, Math.min(10, parseInt(e.target.value, 10) || 2)),
                            })
                          }
                          className="mt-0.5 w-full rounded border border-zinc-200 bg-white px-1.5 py-1 font-mono text-xs text-zinc-900"
                        />
                      </label>
                      <label className="block">
                        <span className="font-semibold text-zinc-600">X Shift (mm)</span>
                        <input
                          key={`x-${printerState.xOffsetMm}`}
                          type="number"
                          step={0.5}
                          min={-15}
                          max={15}
                          defaultValue={printerState.xOffsetMm}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") e.currentTarget.blur();
                          }}
                          onBlur={(e) =>
                            setBarcodeLabelDimensions({
                              xOffsetMm: Math.max(
                                -15,
                                Math.min(15, parseFloat(e.target.value) || 0)
                              ),
                            })
                          }
                          className="mt-0.5 w-full rounded border border-zinc-200 bg-white px-1.5 py-1 font-mono text-xs text-zinc-900"
                        />
                      </label>
                      <label className="block">
                        <span className="font-semibold text-zinc-600">Y Shift (mm)</span>
                        <input
                          key={`y-${printerState.yOffsetMm}`}
                          type="number"
                          step={0.5}
                          min={-15}
                          max={15}
                          defaultValue={printerState.yOffsetMm}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") e.currentTarget.blur();
                          }}
                          onBlur={(e) =>
                            setBarcodeLabelDimensions({
                              yOffsetMm: Math.max(
                                -15,
                                Math.min(15, parseFloat(e.target.value) || 0)
                              ),
                            })
                          }
                          className="mt-0.5 w-full rounded border border-zinc-200 bg-white px-1.5 py-1 font-mono text-xs text-zinc-900"
                        />
                      </label>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-amber-800 font-medium">
                  Connect barcode printer for direct thermal print, or use Browser Print for system printer drivers.
                </div>
              )}
            </div>

            <div className="border-t border-zinc-100 bg-zinc-50 px-5 py-3.5 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={printing}
                onClick={() => {
                  setPendingPrintPurchase(null);
                  queueMicrotask(() => focusCell("cell-product"));
                }}
                className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 cursor-pointer"
              >
                {pendingPrintIsPostSave ? "Skip" : "Close"}{" "}
                <kbd className="ml-1 text-[10px] text-zinc-400 font-mono">[N / Esc]</kbd>
              </button>

              <button
                type="button"
                disabled={printing}
                onClick={() =>
                  handleBrowserPrintPurchase(
                    pendingPrintPurchase,
                    true,
                    printModalLayoutId || pendingPrintPurchase.layoutId
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 px-3 py-2 text-xs font-semibold text-[#107548] cursor-pointer disabled:opacity-50"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>Browser Print</span>
              </button>

              {printerState.isConnected ? (
                <button
                  type="button"
                  disabled={printing}
                  onClick={() =>
                    void printPurchaseStickers(
                      pendingPrintPurchase,
                      true,
                      printModalLayoutId || pendingPrintPurchase.layoutId
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#107548] hover:bg-[#0d603a] px-4 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
                >
                  {printing ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Printer className="h-3.5 w-3.5" />
                  )}
                  <span>Print Stickers</span>
                  <kbd className="ml-1 rounded bg-white/20 px-1 text-[10px] font-mono">
                    [Enter / Y]
                  </kbd>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setOpenedPrinterFromPrintPrompt(true);
                    setIsPrinterModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#107548] hover:bg-[#0d603a] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Connect Printer</span>
                  <kbd className="ml-1 rounded bg-white/20 px-1 text-[10px] font-mono">
                    [Enter / C]
                  </kbd>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Page Header */}
      <div className="border-b border-zinc-200 bg-white px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <div className="flex items-center gap-2 text-xs text-zinc-500 mb-0.5">
            <span>Purchase Manager</span>
            <span className="text-zinc-300">/</span>
            <span className="font-semibold text-zinc-800">Purchases</span>
            <span className="rounded border border-emerald-500/30 bg-emerald-50 px-1.5 py-0.2 text-[10px] font-mono font-medium text-emerald-700">
              {totalCount} Total
            </span>
          </div>
          <h1 className="text-base font-bold text-zinc-900 tracking-tight">
            Add Purchase &amp; Purchase History
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => focusCell("cell-product")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5 text-[#107548]" />
            <span>New Entry</span>
            <kbd className="rounded bg-zinc-100 border border-zinc-200 px-1 text-[10px] font-mono text-zinc-500">
              F2
            </kbd>
          </button>

          <button
            type="button"
            onClick={() => void handleRefreshList()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-zinc-500 ${loadingList ? "animate-spin" : ""}`} />
            <span>Refresh</span>
            <kbd className="rounded bg-zinc-100 border border-zinc-200 px-1 text-[10px] font-mono text-zinc-500">
              F7
            </kbd>
          </button>

          <button
            type="button"
            onClick={() => setIsPrinterModalOpen(true)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
              printerState.isConnected
                ? "border-emerald-200 bg-emerald-50 text-[#107548]"
                : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
            }`}
          >
            <Printer className="h-3.5 w-3.5" />
            <span>
              {printerState.isConnected ? printerState.deviceName : "Connect Printer"}
            </span>
            <kbd className="rounded bg-white/80 border border-zinc-200 px-1 text-[10px] font-mono text-zinc-500">
              F8
            </kbd>
          </button>
        </div>
      </div>

      <div className="p-4 sm:p-6 space-y-5 w-full">
        {/* SECTION 1: ADD PURCHASE */}
        {isEditable && (
          <div className="rounded-xl border border-zinc-200 bg-white shadow-2xs overflow-hidden">
            <div className="border-b border-zinc-200 bg-zinc-50/80 px-5 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#107548] text-white">
                  <ShoppingBag className="h-3.5 w-3.5" />
                </div>
                <div>
                  <h2 className="text-xs font-bold text-zinc-900 uppercase tracking-wider">
                    Add Purchase
                  </h2>
                  <p className="text-[11px] text-zinc-500 flex items-center gap-1.5">
                    <Keyboard className="h-3 w-3 text-zinc-400" />
                    <span>
                      Choose Not Variant or Variant first, then navigate cells with Enter / Arrows
                    </span>
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Variant / Not Variant Selection */}
                <div className="inline-flex rounded-lg border border-zinc-200 bg-white p-0.5 shadow-2xs">
                  <button
                    type="button"
                    onClick={() => handleModeSwitch(false)}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      !isVariant
                        ? "bg-[#107548] text-white shadow-2xs"
                        : "text-zinc-600 hover:bg-zinc-50"
                    }`}
                  >
                    <Package className="h-3.5 w-3.5" />
                    <span>Not Variant</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleModeSwitch(true)}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      isVariant
                        ? "bg-[#107548] text-white shadow-2xs"
                        : "text-zinc-600 hover:bg-zinc-50"
                    }`}
                  >
                    <Layers className="h-3.5 w-3.5" />
                    <span>Variant</span>
                  </button>
                </div>

                <span className="hidden sm:inline-flex items-center rounded bg-zinc-100 border border-zinc-200 px-1.5 py-1 text-[10px] font-mono text-zinc-500">
                  Toggle: F3
                </span>

                <button
                  type="button"
                  onClick={handleClearForm}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                >
                  <Eraser className="h-3 w-3" />
                  <span>Clear</span>
                  <kbd className="rounded bg-zinc-100 border border-zinc-200 px-1 text-[10px] font-mono text-zinc-500">
                    F4
                  </kbd>
                </button>
              </div>
            </div>

            <div className="p-4 space-y-3 bg-white">
              {!isVariant ? (
                /* NOT VARIANT FORM: Product, List Price, Discount, Sale Price, Layout, Quantity, Save */
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
                  <div className="lg:col-span-3 space-y-1">
                    <label className="block text-xs font-semibold text-zinc-700">
                      Product (SKU, Name) <span className="text-rose-500">*</span>
                    </label>
                    <SearchableDropdown
                      triggerId="cell-product"
                      options={productOptions}
                      value={productId}
                      onChange={(val) => setProductId(val)}
                      onSelectComplete={() => focusCell("cell-listprice")}
                      onTriggerKeyDown={(e) => handleCellKeyDown("cell-product", e)}
                      placeholder="Select product..."
                      searchPlaceholder="Type SKU or product name..."
                      triggerClassName="h-9 text-sm border-zinc-300"
                      minMenuWidth={320}
                    />
                  </div>

                  <div className="lg:col-span-2 space-y-1">
                    <label className="block text-xs font-semibold text-zinc-700">
                      List Price (₹)
                    </label>
                    <input
                      id="cell-listprice"
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="599"
                      value={listPrice}
                      onChange={(e) => handleListPriceChange(e.target.value)}
                      onKeyDown={(e) => handleCellKeyDown("cell-listprice", e)}
                      className="h-9 w-full rounded-lg border border-zinc-300 bg-white px-3 text-sm font-mono text-zinc-900 focus:border-[#107548] focus:bg-emerald-50/20 focus:outline-hidden focus:ring-2 focus:ring-[#107548]/20"
                    />
                  </div>

                  <div className="lg:col-span-1 space-y-1">
                    <label className="block text-xs font-semibold text-zinc-700">
                      Discount (₹)
                    </label>
                    <input
                      id="cell-discount"
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="100"
                      value={discountRupees}
                      onChange={(e) => handleDiscountChange(e.target.value)}
                      onKeyDown={(e) => handleCellKeyDown("cell-discount", e)}
                      className="h-9 w-full rounded-lg border border-zinc-300 bg-white px-2.5 text-sm font-mono text-zinc-900 focus:border-[#107548] focus:bg-emerald-50/20 focus:outline-hidden focus:ring-2 focus:ring-[#107548]/20"
                    />
                  </div>

                  <div className="lg:col-span-2 space-y-1">
                    <label className="block text-xs font-semibold text-zinc-700">
                      Sale Price (₹)
                    </label>
                    <input
                      id="cell-saleprice"
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="499"
                      value={salePrice}
                      onChange={(e) => handleSalePriceChange(e.target.value)}
                      onKeyDown={(e) => handleCellKeyDown("cell-saleprice", e)}
                      className="h-9 w-full rounded-lg border border-zinc-300 bg-emerald-50/30 px-3 text-sm font-mono font-bold text-emerald-800 focus:border-[#107548] focus:bg-emerald-50/40 focus:outline-hidden focus:ring-2 focus:ring-[#107548]/20"
                    />
                  </div>

                  <div className="lg:col-span-2 space-y-1">
                    <label className="block text-xs font-semibold text-zinc-700">
                      Layout
                    </label>
                    <SearchableDropdown
                      triggerId="cell-layout"
                      options={layoutOptions}
                      value={layoutId}
                      onChange={(val) => setLayoutId(val)}
                      onSelectComplete={() => focusCell("cell-stockcount")}
                      onTriggerKeyDown={(e) => handleCellKeyDown("cell-layout", e)}
                      placeholder="Select layout..."
                      searchPlaceholder="Search layouts..."
                      triggerClassName="h-9 text-sm border-zinc-300"
                      minMenuWidth={280}
                    />
                  </div>

                  <div className="lg:col-span-1 space-y-1">
                    <label className="block text-xs font-semibold text-zinc-700">
                      Quantity <span className="text-rose-500">*</span>
                    </label>
                    <input
                      id="cell-stockcount"
                      type="number"
                      min="1"
                      max="2000"
                      placeholder="10"
                      value={stockCount}
                      onChange={(e) => setStockCount(e.target.value)}
                      onKeyDown={(e) => handleCellKeyDown("cell-stockcount", e)}
                      className="h-9 w-full rounded-lg border border-zinc-300 bg-white px-2.5 text-sm font-mono font-bold text-zinc-900 focus:border-[#107548] focus:bg-emerald-50/20 focus:outline-hidden focus:ring-2 focus:ring-[#107548]/20"
                    />
                  </div>

                  <div className="lg:col-span-1">
                    <button
                      id="cell-savebtn"
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSavePurchase()}
                      onKeyDown={(e) => handleCellKeyDown("cell-savebtn", e)}
                      className="h-9 w-full inline-flex items-center justify-center gap-1 rounded-lg bg-[#107548] hover:bg-[#0d603a] px-3 text-xs font-bold text-white shadow-xs transition-colors cursor-pointer disabled:opacity-50 focus:outline-hidden focus:ring-2 focus:ring-[#107548]/40"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>{saving ? "..." : "Save"}</span>
                    </button>
                  </div>
                </div>
              ) : (
                /* VARIANT FORM: Row 1 (Short Code, Product, Brand, Size, Color, Design) + Row 2 (List Price, Discount, Sale Price, Format, Count, Save) */
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
                    <div className="lg:col-span-2 space-y-1">
                      <div className="flex items-center justify-between gap-1">
                        <label className="block text-xs font-semibold text-zinc-700">
                          Short Code <span className="text-rose-500">*</span>
                        </label>
                        {shortcodeStatus === "existing" && (
                          <span className="rounded bg-emerald-50 border border-emerald-200 px-1 text-[9.5px] font-semibold text-emerald-700">
                            Matched
                          </span>
                        )}
                        {shortcodeStatus === "new" && (
                          <span className="rounded bg-blue-50 border border-blue-200 px-1 text-[9.5px] font-semibold text-blue-700">
                            New
                          </span>
                        )}
                      </div>
                      <input
                        id="cell-shortcode"
                        type="text"
                        placeholder="e.g. KS101"
                        value={shortcode}
                        onChange={(e) => {
                          setShortcode(e.target.value.toUpperCase());
                          if (shortcodeStatus !== "idle") setShortcodeStatus("idle");
                        }}
                        onBlur={() => {
                          if (shortcode.trim()) void handleLookupShortcode();
                        }}
                        onKeyDown={(e) => handleCellKeyDown("cell-shortcode", e)}
                        className="h-9 w-full rounded-lg border border-zinc-300 bg-white px-2.5 text-sm font-mono font-bold uppercase text-zinc-900 focus:border-[#107548] focus:bg-emerald-50/20 focus:outline-hidden focus:ring-2 focus:ring-[#107548]/20"
                      />
                    </div>

                    <div className="lg:col-span-3 space-y-1">
                      <label className="block text-xs font-semibold text-zinc-700">
                        Product (SKU, Name) <span className="text-rose-500">*</span>
                      </label>
                      <SearchableDropdown
                        triggerId="cell-product"
                        options={productOptions}
                        value={productId}
                        onChange={(val) => setProductId(val)}
                        onSelectComplete={() => focusCell("cell-brand")}
                        onTriggerKeyDown={(e) => handleCellKeyDown("cell-product", e)}
                        placeholder="Select product..."
                        searchPlaceholder="Type SKU or product name..."
                        triggerClassName="h-9 text-sm border-zinc-300"
                        minMenuWidth={320}
                      />
                    </div>

                    <div className="lg:col-span-2 space-y-1">
                      <label className="block text-xs font-semibold text-zinc-700">Brand</label>
                      <SearchableDropdown
                        triggerId="cell-brand"
                        allowCustom
                        allowClear
                        options={brandOptions}
                        value={brand}
                        onChange={(val) => setBrand(val)}
                        onSelectComplete={() => focusCell("cell-size")}
                        onTriggerKeyDown={(e) => handleCellKeyDown("cell-brand", e)}
                        placeholder="Select or type brand..."
                        searchPlaceholder="Search or type brand..."
                        triggerClassName="h-9 text-sm border-zinc-300"
                      />
                    </div>

                    <div className="lg:col-span-1 space-y-1">
                      <label className="block text-xs font-semibold text-zinc-700">Size</label>
                      <input
                        id="cell-size"
                        type="text"
                        placeholder="M, L"
                        value={size}
                        onChange={(e) => setSize(e.target.value)}
                        onKeyDown={(e) => handleCellKeyDown("cell-size", e)}
                        className="h-9 w-full rounded-lg border border-zinc-300 bg-white px-2 text-sm text-zinc-900 focus:border-[#107548] focus:bg-emerald-50/20 focus:outline-hidden focus:ring-2 focus:ring-[#107548]/20"
                      />
                    </div>

                    <div className="lg:col-span-2 space-y-1">
                      <label className="block text-xs font-semibold text-zinc-700">Color</label>
                      <input
                        id="cell-color"
                        type="text"
                        placeholder="Black"
                        value={color}
                        onChange={(e) => setColor(e.target.value)}
                        onKeyDown={(e) => handleCellKeyDown("cell-color", e)}
                        className="h-9 w-full rounded-lg border border-zinc-300 bg-white px-2.5 text-sm text-zinc-900 focus:border-[#107548] focus:bg-emerald-50/20 focus:outline-hidden focus:ring-2 focus:ring-[#107548]/20"
                      />
                    </div>

                    <div className="lg:col-span-2 space-y-1">
                      <label className="block text-xs font-semibold text-zinc-700">Design</label>
                      <input
                        id="cell-design"
                        type="text"
                        placeholder="e.g. Floral, Plain"
                        value={design}
                        onChange={(e) => setDesign(e.target.value)}
                        onKeyDown={(e) => handleCellKeyDown("cell-design", e)}
                        className="h-9 w-full rounded-lg border border-zinc-300 bg-white px-3 text-sm text-zinc-900 focus:border-[#107548] focus:bg-emerald-50/20 focus:outline-hidden focus:ring-2 focus:ring-[#107548]/20"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
                    <div className="lg:col-span-2 space-y-1">
                      <label className="block text-xs font-semibold text-zinc-700">
                        List Price (₹)
                      </label>
                      <input
                        id="cell-listprice"
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="599"
                        value={listPrice}
                        onChange={(e) => handleListPriceChange(e.target.value)}
                        onKeyDown={(e) => handleCellKeyDown("cell-listprice", e)}
                        className="h-9 w-full rounded-lg border border-zinc-300 bg-white px-3 text-sm font-mono text-zinc-900 focus:border-[#107548] focus:bg-emerald-50/20 focus:outline-hidden focus:ring-2 focus:ring-[#107548]/20"
                      />
                    </div>

                    <div className="lg:col-span-2 space-y-1">
                      <label className="block text-xs font-semibold text-zinc-700">
                        Discount (₹)
                      </label>
                      <input
                        id="cell-discount"
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="100"
                        value={discountRupees}
                        onChange={(e) => handleDiscountChange(e.target.value)}
                        onKeyDown={(e) => handleCellKeyDown("cell-discount", e)}
                        className="h-9 w-full rounded-lg border border-zinc-300 bg-white px-3 text-sm font-mono text-zinc-900 focus:border-[#107548] focus:bg-emerald-50/20 focus:outline-hidden focus:ring-2 focus:ring-[#107548]/20"
                      />
                    </div>

                    <div className="lg:col-span-2 space-y-1">
                      <label className="block text-xs font-semibold text-zinc-700">
                        Sale Price (₹)
                      </label>
                      <input
                        id="cell-saleprice"
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="499"
                        value={salePrice}
                        onChange={(e) => handleSalePriceChange(e.target.value)}
                        onKeyDown={(e) => handleCellKeyDown("cell-saleprice", e)}
                        className="h-9 w-full rounded-lg border border-zinc-300 bg-emerald-50/30 px-3 text-sm font-mono font-bold text-emerald-800 focus:border-[#107548] focus:bg-emerald-50/40 focus:outline-hidden focus:ring-2 focus:ring-[#107548]/20"
                      />
                    </div>

                    <div className="lg:col-span-3 space-y-1">
                      <label className="block text-xs font-semibold text-zinc-700">
                        Format
                      </label>
                      <SearchableDropdown
                        triggerId="cell-layout"
                        options={layoutOptions}
                        value={layoutId}
                        onChange={(val) => setLayoutId(val)}
                        onSelectComplete={() => focusCell("cell-stockcount")}
                        onTriggerKeyDown={(e) => handleCellKeyDown("cell-layout", e)}
                        placeholder="Select format..."
                        searchPlaceholder="Search layouts..."
                        triggerClassName="h-9 text-sm border-zinc-300"
                        minMenuWidth={280}
                      />
                    </div>

                    <div className="lg:col-span-1 space-y-1">
                      <label className="block text-xs font-semibold text-zinc-700">
                        Count <span className="text-rose-500">*</span>
                      </label>
                      <input
                        id="cell-stockcount"
                        type="number"
                        min="1"
                        max="2000"
                        placeholder="100"
                        value={stockCount}
                        onChange={(e) => setStockCount(e.target.value)}
                        onKeyDown={(e) => handleCellKeyDown("cell-stockcount", e)}
                        className="h-9 w-full rounded-lg border border-zinc-300 bg-white px-2.5 text-sm font-mono font-bold text-zinc-900 focus:border-[#107548] focus:bg-emerald-50/20 focus:outline-hidden focus:ring-2 focus:ring-[#107548]/20"
                      />
                    </div>

                    <div className="lg:col-span-2">
                      <button
                        id="cell-savebtn"
                        type="button"
                        disabled={saving}
                        onClick={() => void handleSavePurchase()}
                        onKeyDown={(e) => handleCellKeyDown("cell-savebtn", e)}
                        className="h-9 w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#107548] hover:bg-[#0d603a] px-3 text-xs font-bold text-white shadow-xs transition-colors cursor-pointer disabled:opacity-50 focus:outline-hidden focus:ring-2 focus:ring-[#107548]/40"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>{saving ? "Saving..." : "Save Purchase"}</span>
                        <kbd className="rounded bg-white/20 px-1 text-[10px] font-mono">F9</kbd>
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* SECTION 2: LIST OF PURCHASES (Limit 24 + Pagination + Count) */}
        <div className="rounded-xl border border-zinc-200 bg-white shadow-2xs overflow-hidden">
          <div className="border-b border-zinc-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 bg-white text-xs">
            <div className="flex items-center gap-2 flex-1 max-w-sm">
              <div className="relative w-full">
                <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-400" />
                <input
                  type="text"
                  placeholder="Filter by Purchase ID, SKU, product, brand, barcode..."
                  value={listSearch}
                  onChange={(e) => setListSearch(e.target.value)}
                  className="w-full rounded-md border border-zinc-200 bg-zinc-50/70 pl-8 pr-3 py-1.5 text-xs text-zinc-800 focus:border-emerald-500 focus:bg-white focus:outline-hidden"
                />
              </div>
            </div>

            <div className="flex items-center gap-3 text-xs text-zinc-500 font-mono">
              <span>
                Limit: <strong className="text-zinc-800">{PAGE_SIZE} / page</strong>
              </span>
              <span className="text-zinc-300">|</span>
              <span>
                Total Count: <strong className="text-emerald-700">{totalCount}</strong>
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            {loadingList ? (
              <div className="flex items-center justify-center py-14 gap-2 text-xs text-zinc-500">
                <RefreshCw className="h-4 w-4 animate-spin text-[#107548]" />
                <span>Loading latest {PAGE_SIZE} purchases...</span>
              </div>
            ) : displayedPurchases.length === 0 ? (
              <div className="py-14 text-center text-xs text-zinc-500">
                No purchase records found.
              </div>
            ) : (
              <>
                {/* Mobile Card-Based Purchase List */}
                <div className="md:hidden p-3 space-y-3 bg-zinc-50/50">
                  {displayedPurchases.map((rec, idx) => {
                    const rowNum = (currentPage - 1) * PAGE_SIZE + idx + 1;
                    const attrs = [rec.size, rec.color, rec.design].filter(Boolean).join(" · ");
                    return (
                      <div
                        key={rec.id}
                        className="rounded-2xl border border-zinc-200 bg-white p-3.5 shadow-2xs space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[10px] font-mono text-zinc-400">#{rowNum}</span>
                              <span className="font-mono font-bold text-xs text-emerald-700">
                                ID: {rec.purchaseNo}
                              </span>
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[9px] font-semibold ${
                                  rec.hasVariant
                                    ? "bg-blue-50 border-blue-200 text-blue-700"
                                    : "bg-zinc-100 border-zinc-200 text-zinc-600"
                                }`}
                              >
                                {rec.hasVariant ? "VARIANT" : "NOT VARIANT"}
                              </span>
                              {rec.hasVariant && rec.shortcode && (
                                <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-emerald-800">
                                  {rec.shortcode}
                                </span>
                              )}
                            </div>
                            <div className="text-sm font-bold text-zinc-900 mt-0.5 truncate">
                              {rec.productName}
                            </div>
                            {rec.productSku && (
                              <div className="text-[10.5px] font-mono text-zinc-500">
                                SKU: {rec.productSku}
                              </div>
                            )}
                          </div>
                          <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200 px-2 py-1 font-mono text-[11px] font-bold text-emerald-800 shrink-0">
                            <Barcode className="h-3 w-3" />
                            <span>{rec.stockCount}</span>
                          </span>
                        </div>

                        {(rec.brand || attrs || rec.layoutName) && (
                          <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-zinc-600">
                            {rec.brand && (
                              <span className="rounded-md bg-zinc-100 border border-zinc-200 px-2 py-0.5 font-medium">
                                {rec.brand}
                              </span>
                            )}
                            {attrs && (
                              <span className="rounded-md bg-zinc-50 border border-zinc-200 px-2 py-0.5">
                                {attrs}
                              </span>
                            )}
                            <span className="rounded-md bg-emerald-50/70 border border-emerald-200/70 px-2 py-0.5 text-emerald-800 font-medium">
                              {rec.layoutName}
                            </span>
                          </div>
                        )}

                        <div className="grid grid-cols-3 gap-2 rounded-xl bg-zinc-50 border border-zinc-100 p-2 text-center font-mono">
                          <div>
                            <div className="text-[9px] uppercase text-zinc-400">List</div>
                            <div className="text-xs font-semibold text-zinc-600">
                              ₹{rec.listPrice.toFixed(0)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[9px] uppercase text-zinc-400">Disc</div>
                            <div className="text-xs font-semibold text-amber-700">
                              -₹{rec.discountRupees.toFixed(0)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[9px] uppercase text-zinc-400">Sale</div>
                            <div className="text-xs font-extrabold text-emerald-700">
                              ₹{rec.salePrice.toFixed(2)}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-1 border-t border-zinc-100">
                          <button
                            type="button"
                            onClick={() => {
                              setPendingPrintIsPostSave(false);
                              setPrintModalLayoutId(rec.layoutId || layoutId);
                              setPendingPrintPurchase(rec);
                            }}
                            disabled={printing}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] font-semibold text-[#107548] hover:bg-emerald-100 cursor-pointer"
                          >
                            <Printer className="h-3.5 w-3.5" />
                            <span>Print Barcodes</span>
                          </button>
                          {isEditable && (
                            <button
                              type="button"
                              onClick={() => void handleDeletePurchase(rec)}
                              className="rounded-lg border border-zinc-200 bg-white p-1.5 text-zinc-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                              title="Delete purchase"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <table className="hidden md:table w-full min-w-[980px] text-left text-xs border-collapse">
                  <thead className="bg-zinc-50 border-b border-zinc-200 text-zinc-500 font-mono text-[11px] uppercase tracking-wider">
                    <tr>
                      <th className="px-3 py-2.5 border-r border-zinc-200/60 w-10 text-center">#</th>
                      <th className="px-3.5 py-2.5 border-r border-zinc-200/60">Purchase ID</th>
                      <th className="px-3.5 py-2.5 border-r border-zinc-200/60">Product (SKU &amp; Name)</th>
                      <th className="px-3.5 py-2.5 border-r border-zinc-200/60">Type / Variant</th>
                      <th className="px-3.5 py-2.5 border-r border-zinc-200/60 text-right">List</th>
                      <th className="px-3.5 py-2.5 border-r border-zinc-200/60 text-right">Disc</th>
                      <th className="px-3.5 py-2.5 border-r border-zinc-200/60 text-right">Sale</th>
                      <th className="px-3.5 py-2.5 border-r border-zinc-200/60 text-center">Qty / Count</th>
                      <th className="px-3.5 py-2.5 border-r border-zinc-200/60">Layout</th>
                      <th className="px-3.5 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 text-[11px]">
                    {displayedPurchases.map((rec, idx) => {
                      const rowNum = (currentPage - 1) * PAGE_SIZE + idx + 1;
                      const attrs = [rec.size, rec.color, rec.design].filter(Boolean).join(" · ");
                      return (
                        <tr key={rec.id} className="hover:bg-zinc-50/80 transition-colors">
                          <td className="px-3 py-2.5 text-center border-r border-zinc-200/60 font-mono text-zinc-400">
                            {rowNum}
                          </td>
                          <td className="px-3.5 py-2.5 border-r border-zinc-200/60 font-mono">
                            <span className="font-bold text-emerald-700">#{rec.purchaseNo}</span>
                          </td>
                          <td className="px-3.5 py-2.5 border-r border-zinc-200/60">
                            <div className="font-semibold text-zinc-900">{rec.productName}</div>
                            {rec.productSku && (
                              <div className="text-[10px] font-mono text-zinc-500">
                                SKU: {rec.productSku}
                              </div>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 border-r border-zinc-200/60 text-zinc-700">
                            {rec.hasVariant ? (
                              <>
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="rounded bg-blue-50 border border-blue-200 px-1 py-0.2 text-[9px] font-semibold text-blue-700">
                                    VARIANT
                                  </span>
                                  {rec.shortcode && (
                                    <span className="rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.2 font-mono text-[9.5px] font-bold text-emerald-800">
                                      {rec.shortcode}
                                    </span>
                                  )}
                                  <span className="font-medium">{rec.brand || "—"}</span>
                                </div>
                                {attrs && <div className="text-[10px] text-zinc-500 mt-0.5">{attrs}</div>}
                              </>
                            ) : (
                              <span className="rounded bg-zinc-100 border border-zinc-200 px-1.5 py-0.5 text-[9.5px] font-semibold text-zinc-600">
                                Not Variant
                              </span>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 border-r border-zinc-200/60 text-right font-mono text-zinc-500">
                            ₹{rec.listPrice.toFixed(0)}
                          </td>
                          <td className="px-3.5 py-2.5 border-r border-zinc-200/60 text-right font-mono text-amber-700">
                            -₹{rec.discountRupees.toFixed(0)}
                          </td>
                          <td className="px-3.5 py-2.5 border-r border-zinc-200/60 text-right font-mono font-bold text-emerald-700">
                            ₹{rec.salePrice.toFixed(2)}
                          </td>
                          <td className="px-3.5 py-2.5 border-r border-zinc-200/60 text-center font-mono">
                            <span className="inline-flex items-center gap-1 rounded bg-emerald-50 border border-emerald-200 px-2 py-0.5 font-semibold text-emerald-800">
                              <Barcode className="h-3 w-3" />
                              <span>{rec.stockCount}</span>
                            </span>
                          </td>
                          <td className="px-3.5 py-2.5 border-r border-zinc-200/60 text-zinc-600">
                            {rec.layoutName}
                          </td>
                          <td className="px-3.5 py-2.5 text-right">
                            <div className="flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setPendingPrintIsPostSave(false);
                                  setPrintModalLayoutId(rec.layoutId || layoutId);
                                  setPendingPrintPurchase(rec);
                                }}
                                disabled={printing}
                                className="rounded p-1 text-zinc-500 hover:text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                                title="Print unique barcodes in selected layout"
                              >
                                <Printer className="h-3.5 w-3.5" />
                              </button>
                              {isEditable && (
                                <button
                                  type="button"
                                  onClick={() => void handleDeletePurchase(rec)}
                                  className="rounded p-1 text-zinc-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                  title="Delete purchase"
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
              </>
            )}
          </div>

          {/* Pagination Footer */}
          <div className="border-t border-zinc-200 px-4 py-2.5 bg-zinc-50 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 font-mono">
            <div className="flex flex-wrap items-center gap-3">
              <span>
                Showing <strong className="text-zinc-800">{startItem}–{endItem}</strong> of{" "}
                <strong className="text-emerald-700">{totalCount}</strong> purchases
              </span>
              <span className="text-zinc-300">|</span>
              <span>
                Page {currentPage} of {totalPages}
              </span>
            </div>

            <div className="flex items-center gap-1 font-sans">
              <button
                type="button"
                onClick={() => handlePageChange(currentPage - 1)}
                disabled={currentPage <= 1 || loadingList}
                className="flex items-center gap-1 rounded border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>Prev</span>
                <kbd className="ml-0.5 rounded bg-zinc-100 border border-zinc-200 px-1 text-[9px] font-mono text-zinc-500">
                  Alt+←
                </kbd>
              </button>

              <span className="px-2 py-1 text-xs font-mono font-medium text-zinc-800">
                {currentPage} / {totalPages}
              </span>

              <button
                type="button"
                onClick={() => handlePageChange(currentPage + 1)}
                disabled={currentPage >= totalPages || loadingList || !hasNextPage}
                className="flex items-center gap-1 rounded border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <span>Next</span>
                <kbd className="ml-0.5 rounded bg-zinc-100 border border-zinc-200 px-1 text-[9px] font-mono text-zinc-500">
                  Alt+→
                </kbd>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
