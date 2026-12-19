"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import Link from "next/link";
import { collection, getDocs, limit, orderBy, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import {
  BarcodeSymbology,
  buildBarcodeSvgMarkup,
  encodeBarcode,
} from "@/lib/barcodeEncoder";
import {
  DEFAULT_STORE_SETTINGS,
  getStoreSettings,
  loadStoreSettingsFromFirestore,
  subscribeStoreSettings,
} from "@/lib/storeSettings";
import type { ProductItem } from "@/components/ProductsView";
import SearchableDropdown from "@/components/SearchableDropdown";
import Toast, { type ToastMessage } from "@/components/Toast";
import BarcodePrinterModal from "@/components/BarcodePrinterModal";
import {
  getBarcodePrinterState,
  isBarcodePrinterConnected,
  sendBarcodePrinterBytes,
  setBarcodeCommandLanguage,
  setBarcodeLabelDimensions,
  subscribeBarcodePrinterState,
  tryAutoReconnectBarcodePrinter,
  type BarcodeCommandLanguage,
  type BarcodePrinterState,
} from "@/lib/barcodePrinter";
import {
  buildBarcodePrinterPayload,
  openBrowserStickerBatchPrintWindow,
  type BarcodePrintDriverMode,
  type StickerPrintConfig,
} from "@/lib/barcodePrint";
import {
  Barcode,
  Bluetooth,
  Check,
  Columns3,
  Package,
  Printer,
  RefreshCw,
  Search,
  Settings2,
  Terminal,
  Usb,
  X,
} from "lucide-react";

interface SelectableCatalogItem {
  key: string;
  productId: string;
  variantId?: string;
  productTitle: string;
  variantName?: string;
  categoryName: string;
  barcode: string;
  shortcode: string;
  sku: string;
  salePrice: number;
  listPrice: number;
  totalStock: number;
}

type PaperPresetId =
  | "a4-portrait"
  | "a4-landscape"
  | "letter"
  | "roll-100x50"
  | "roll-50x25"
  | "roll-50x30"
  | "roll-40x30"
  | "roll-38x25";

interface PaperConfig {
  id: PaperPresetId;
  label: string;
  cssPageSize: string;
  isRoll: boolean;
  widthMm?: number;
  heightMm?: number;
}

const PAPER_CONFIGS: Record<PaperPresetId, PaperConfig> = {
  "roll-50x25": {
    id: "roll-50x25",
    label: "Thermal Sticker Roll (50 × 25 mm)",
    cssPageSize: "50mm 25mm",
    isRoll: true,
    widthMm: 50,
    heightMm: 25,
  },
  "roll-50x30": {
    id: "roll-50x30",
    label: "Thermal Sticker Roll (50 × 30 mm)",
    cssPageSize: "50mm 30mm",
    isRoll: true,
    widthMm: 50,
    heightMm: 30,
  },
  "roll-40x30": {
    id: "roll-40x30",
    label: "Thermal Sticker Roll (40 × 30 mm)",
    cssPageSize: "40mm 30mm",
    isRoll: true,
    widthMm: 40,
    heightMm: 30,
  },
  "roll-38x25": {
    id: "roll-38x25",
    label: "Thermal Sticker Roll (38 × 25 mm)",
    cssPageSize: "38mm 25mm",
    isRoll: true,
    widthMm: 38,
    heightMm: 25,
  },
  "roll-100x50": {
    id: "roll-100x50",
    label: "Thermal Roll Wide (100 × 50 mm)",
    cssPageSize: "100mm 50mm",
    isRoll: true,
    widthMm: 100,
    heightMm: 50,
  },
  "a4-portrait": {
    id: "a4-portrait",
    label: "A4 Sheet Portrait (210 × 297 mm)",
    cssPageSize: "A4 portrait",
    isRoll: false,
  },
  "a4-landscape": {
    id: "a4-landscape",
    label: "A4 Sheet Landscape (297 × 210 mm)",
    cssPageSize: "A4 landscape",
    isRoll: false,
  },
  letter: {
    id: "letter",
    label: "US Letter (216 × 279 mm)",
    cssPageSize: "letter portrait",
    isRoll: false,
  },
};

const PRINT_DRIVER_STORAGE_KEY = "srk_barcode_print_driver_v1";

function flattenProducts(docs: ProductItem[]): SelectableCatalogItem[] {
  const list: SelectableCatalogItem[] = [];
  for (const prod of docs) {
    if (prod.hasVariants && Array.isArray(prod.variants) && prod.variants.length > 0) {
      for (const v of prod.variants) {
        list.push({
          key: `${prod.id}__${v.id}`,
          productId: prod.id,
          variantId: v.id,
          productTitle: prod.title || "Untitled Product",
          variantName: v.name || [v.size, v.color].filter(Boolean).join(" / "),
          categoryName: prod.categoryName || "General",
          barcode: String(v.barcode || prod.barcode || ""),
          shortcode: String(v.shortcode || prod.shortcode || ""),
          sku: String(prod.sku || ""),
          salePrice: Number(v.salePrice ?? prod.salePrice ?? 0),
          listPrice: Number(v.listPrice ?? prod.listPrice ?? 0),
          totalStock: Number(v.totalStock ?? 0),
        });
      }
    } else {
      list.push({
        key: prod.id,
        productId: prod.id,
        productTitle: prod.title || "Untitled Product",
        categoryName: prod.categoryName || "General",
        barcode: String(prod.barcode || ""),
        shortcode: String(prod.shortcode || ""),
        sku: String(prod.sku || ""),
        salePrice: Number(prod.salePrice ?? 0),
        listPrice: Number(prod.listPrice ?? 0),
        totalStock: Number(prod.totalStock ?? 0),
      });
    }
  }
  return list;
}

function matchesItem(item: SelectableCatalogItem, q: string): boolean {
  return (
    item.productTitle.toLowerCase().includes(q) ||
    (item.variantName ? item.variantName.toLowerCase().includes(q) : false) ||
    item.barcode.toLowerCase().includes(q) ||
    item.shortcode.toLowerCase().includes(q) ||
    item.sku.toLowerCase().includes(q)
  );
}

function BarcodeVectorPreview({
  value,
  symbology,
  height,
}: {
  value: string;
  symbology: BarcodeSymbology;
  height: number;
}) {
  const encoded = useMemo(() => encodeBarcode(value, symbology), [value, symbology]);
  return (
    <svg
      viewBox={`0 0 ${encoded.totalWidth} ${height}`}
      preserveAspectRatio="none"
      style={{
        width: "100%",
        height: `${height}px`,
        display: "block",
        shapeRendering: "crispEdges",
      }}
    >
      {encoded.bars.map((bar, idx) => (
        <rect key={idx} x={bar.x} y={0} width={bar.w} height={height} fill="#09090b" />
      ))}
    </svg>
  );
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export default function BarcodeGeneratorView() {
  const [businessName, setBusinessName] = useState(DEFAULT_STORE_SETTINGS.profile.businessName);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Lazy Search State (ZERO products fetched by default on page load)
  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [searchResults, setSearchResults] = useState<SelectableCatalogItem[]>([]);
  const [selectedItem, setSelectedItem] = useState<SelectableCatalogItem | null>(null);

  // In-session cache populated ONLY after first explicit user search
  const sessionCatalogRef = useRef<SelectableCatalogItem[] | null>(null);

  // Sticker Options
  const [showBusinessName, setShowBusinessName] = useState(true);
  const [showProductName, setShowProductName] = useState(true);
  const [showVariant, setShowVariant] = useState(true);
  const [showSalePrice, setShowSalePrice] = useState(true);
  const [showMrp, setShowMrp] = useState(true);
  const [showShortCode, setShowShortCode] = useState(true);
  const [showCategory, setShowCategory] = useState(false);
  const [showBarcodeDigits, setShowBarcodeDigits] = useState(true);
  const [showCutBorder, setShowCutBorder] = useState(true);
  const [symbology, setSymbology] = useState<BarcodeSymbology>("code128");

  // Grid & Copy Layout (Default 1 Column for 1-Column Barcode Sticker Printer)
  const [paperPreset, setPaperPreset] = useState<PaperPresetId>("roll-50x25");
  const [stickerWidthMm, setStickerWidthMm] = useState<number>(50);
  const [stickerHeightMm, setStickerHeightMm] = useState<number>(25);
  const [columns, setColumns] = useState<number>(1);
  const [copiesCount, setCopiesCount] = useState<number>(10);
  const [barcodeHeightPx, setBarcodeHeightPx] = useState<number>(40);
  const [gapMm, setGapMm] = useState<number>(2);

  // Isolated Barcode Sticker Printer State (Separate from Thermal Bill Printer)
  const [printerState, setPrinterState] = useState<BarcodePrinterState>(() =>
    getBarcodePrinterState()
  );
  const [isPrinterModalOpen, setIsPrinterModalOpen] = useState<boolean>(false);
  const [printDriverMode, setPrintDriverMode] = useState<BarcodePrintDriverMode>("auto");
  const [printingUsb, setPrintingUsb] = useState<boolean>(false);

  // Subscribe to business settings, isolated barcode printer state & persisted print driver (NO product reads!)
  useEffect(() => {
    const currentSettings = getStoreSettings();
    if (currentSettings.profile.businessName) {
      queueMicrotask(() => setBusinessName(currentSettings.profile.businessName));
    }

    const bcState = getBarcodePrinterState();
    queueMicrotask(() => {
      setStickerWidthMm(bcState.stickerWidthMm || 50);
      setStickerHeightMm(bcState.stickerHeightMm || 25);
      setGapMm(bcState.gapMm || 2);
    });

    try {
      const savedDriver = localStorage.getItem(PRINT_DRIVER_STORAGE_KEY);
      if (savedDriver === "auto" || savedDriver === "hardware" || savedDriver === "browser") {
        queueMicrotask(() => setPrintDriverMode(savedDriver));
      }
    } catch {
      // Ignore storage errors
    }

    const unsubSettings = subscribeStoreSettings((s) => {
      if (s.profile.businessName?.trim()) {
        setBusinessName(s.profile.businessName.trim());
      }
    });
    const unsubPrinter = subscribeBarcodePrinterState((next) => {
      setPrinterState(next);
      setStickerWidthMm(next.stickerWidthMm);
      setStickerHeightMm(next.stickerHeightMm);
      setGapMm(next.gapMm);
    });
    void tryAutoReconnectBarcodePrinter();
    void loadStoreSettingsFromFirestore();
    return () => {
      unsubSettings();
      unsubPrinter();
    };
  }, []);

  // Run search against Firestore only when user actually searches
  const executeSearch = async (rawTerm: string, autoSelectExact = false) => {
    const trimmed = rawTerm.trim();
    if (!trimmed) {
      setHasSearched(false);
      setSearchResults([]);
      return;
    }

    const qLower = trimmed.toLowerCase();
    setHasSearched(true);

    // Filter already-loaded session catalog if user already searched earlier in this session
    if (sessionCatalogRef.current) {
      const localMatches = sessionCatalogRef.current.filter((item) => matchesItem(item, qLower));
      setSearchResults(localMatches);
      if (autoSelectExact && localMatches.length > 0) {
        const exact =
          localMatches.find(
            (i) => i.barcode.toLowerCase() === qLower || i.shortcode.toLowerCase() === qLower
          ) || localMatches[0];
        setSelectedItem(exact);
      }
      return;
    }

    setSearching(true);
    try {
      // First try exact barcode / shortcode match queries
      const [bcSnap, scSnap, scUpperSnap] = await Promise.all([
        getDocs(query(collection(db, "products"), where("barcode", "==", trimmed), limit(10))),
        getDocs(query(collection(db, "products"), where("shortcode", "==", trimmed), limit(10))),
        getDocs(
          query(
            collection(db, "products"),
            where("shortcode", "==", trimmed.toUpperCase()),
            limit(10)
          )
        ),
      ]);

      const exactDocsMap = new Map<string, ProductItem>();
      for (const s of [bcSnap, scSnap, scUpperSnap]) {
        for (const d of s.docs) {
          exactDocsMap.set(d.id, { ...(d.data() as ProductItem), id: d.id });
        }
      }

      if (exactDocsMap.size > 0 && autoSelectExact) {
        const exactItems = flattenProducts(Array.from(exactDocsMap.values())).filter((i) =>
          matchesItem(i, qLower)
        );
        if (exactItems.length > 0) {
          setSearchResults(exactItems);
          setSelectedItem(exactItems[0]);
          setSearching(false);
          return;
        }
      }

      // Otherwise load searchable product index on demand & cache for this session
      const allSnap = await getDocs(
        query(collection(db, "products"), orderBy("createdAt", "desc"), limit(500))
      );
      const products: ProductItem[] = allSnap.docs.map((d) => ({
        ...(d.data() as ProductItem),
        id: d.id,
      }));
      const flattened = flattenProducts(products);
      sessionCatalogRef.current = flattened;

      const filtered = flattened.filter((item) => matchesItem(item, qLower));
      setSearchResults(filtered);

      if (autoSelectExact && filtered.length > 0) {
        const exact =
          filtered.find(
            (i) => i.barcode.toLowerCase() === qLower || i.shortcode.toLowerCase() === qLower
          ) || filtered[0];
        setSelectedItem(exact);
      }
    } catch (err) {
      console.error("Product search error:", err);
      setToast({ type: "error", message: "Failed to search products." });
    } finally {
      setSearching(false);
    }
  };

  // Debounced search as user types (triggers only when query is non-empty)
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      queueMicrotask(() => {
        setHasSearched(false);
        setSearchResults([]);
      });
      return;
    }

    if (sessionCatalogRef.current) {
      const qLower = trimmed.toLowerCase();
      const matches = sessionCatalogRef.current.filter((item) => matchesItem(item, qLower));
      queueMicrotask(() => {
        setHasSearched(true);
        setSearchResults(matches);
      });
      return;
    }

    const timer = window.setTimeout(() => {
      void executeSearch(trimmed, false);
    }, 320);

    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const safeCols = Math.max(1, Math.min(10, Number(columns) || 1));
  const safeCopies = Math.max(1, Math.min(1000, Number(copiesCount) || 1));
  const autoRows = Math.ceil(safeCopies / safeCols);
  const paperConfig = PAPER_CONFIGS[paperPreset];

  const activeBarcodeValue = selectedItem?.barcode?.trim() || "";
  const salePriceNum = selectedItem?.salePrice || 0;
  const mrpPriceNum = selectedItem?.listPrice || 0;
  const showMrpLine = showMrp && mrpPriceNum > 0 && mrpPriceNum >= salePriceNum;

  const handleTargetSelectorChange = (val: string) => {
    if (val === "browser") {
      setPrintDriverMode("browser");
      try {
        localStorage.setItem(PRINT_DRIVER_STORAGE_KEY, "browser");
      } catch {
        // Ignore
      }
      return;
    }

    setPrintDriverMode("auto");
    try {
      localStorage.setItem(PRINT_DRIVER_STORAGE_KEY, "auto");
    } catch {
      // Ignore
    }

    if (
      val === "ezpl-bitmap" ||
      val === "ezpl" ||
      val === "tspl-native" ||
      val === "tspl-bitmap" ||
      val === "escpos" ||
      val === "zpl" ||
      val === "cpcl"
    ) {
      setBarcodeCommandLanguage(val);
    }
  };

  const handlePaperPresetChange = (nextPreset: PaperPresetId) => {
    setPaperPreset(nextPreset);
    const cfg = PAPER_CONFIGS[nextPreset];
    if (cfg?.widthMm && cfg?.heightMm) {
      setStickerWidthMm(cfg.widthMm);
      setStickerHeightMm(cfg.heightMm);
      setBarcodeLabelDimensions({
        stickerWidthMm: cfg.widthMm,
        stickerHeightMm: cfg.heightMm,
      });
    }
  };

  const buildCurrentStickerConfig = (
    overrideCopies?: number,
    overrideBarcode?: string
  ): StickerPrintConfig => ({
    barcode: overrideBarcode || activeBarcodeValue,
    symbology,
    businessName: businessName || "Madhu Creations",
    productTitle: selectedItem ? selectedItem.productTitle : "Test Label Sticker",
    variantName: selectedItem ? selectedItem.variantName || "" : "M / Black",
    categoryName: selectedItem ? selectedItem.categoryName || "" : "General",
    shortcode: selectedItem ? selectedItem.shortcode || "" : "MC-TEST",
    salePrice: selectedItem ? salePriceNum : 499,
    mrpPrice: selectedItem ? mrpPriceNum : 599,
    showBusinessName,
    showProductName,
    showVariant,
    showCategory,
    showBarcodeDigits,
    showShortCode,
    showSalePrice,
    showMrp,
    showCutBorder,
    stickerWidthMm: Math.max(20, Number(stickerWidthMm) || 50),
    stickerHeightMm: Math.max(15, Number(stickerHeightMm) || 25),
    gapMm: Math.max(1, Number(gapMm) || 3),
    xOffsetMm: printerState.xOffsetMm || 0,
    yOffsetMm: printerState.yOffsetMm || 0,
    columns: safeCols,
    copies: overrideCopies ?? safeCopies,
    barcodeHeightPx,
  });

  const sendStickersToHardware = async (
    cfg: StickerPrintConfig,
    lang: BarcodeCommandLanguage
  ) => {
    setPrintingUsb(true);
    try {
      const payload = buildBarcodePrinterPayload(cfg, lang);
      const bytesWritten = await sendBarcodePrinterBytes(payload);
      setToast({
        type: "success",
        message: `Printed ${cfg.copies} sticker${cfg.copies > 1 ? "s" : ""} (${bytesWritten} bytes via ${lang.toUpperCase()}) on ${printerState.deviceName || "Barcode Printer"}.`,
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Barcode sticker print failed. Check printer connection or try another Printer Language.";
      setToast({ type: "error", message: msg });
    } finally {
      setPrintingUsb(false);
    }
  };

  const handleTestUsbLabel = async () => {
    if (!isBarcodePrinterConnected()) {
      setIsPrinterModalOpen(true);
      setToast({
        type: "info",
        message: "Connect your Barcode Sticker Printer first.",
      });
      return;
    }
    const cfg = buildCurrentStickerConfig(1, activeBarcodeValue || "12345678");
    cfg.columns = 1;
    await sendStickersToHardware(cfg, printerState.commandLanguage);
  };

  const openBrowserStickerPrintWindow = () => {
    if (!selectedItem || !activeBarcodeValue) {
      setToast({
        type: "error",
        message: "Search and select a product with a barcode before printing.",
      });
      return;
    }

    if (paperConfig.isRoll && safeCols === 1) {
      const batchCfgs = Array.from({ length: safeCopies }, () =>
        buildCurrentStickerConfig(1, activeBarcodeValue)
      );
      const ok = openBrowserStickerBatchPrintWindow(
        batchCfgs,
        `Barcode Stickers - ${selectedItem.productTitle}`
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
        message: `Prepared ${safeCopies} roll sticker${safeCopies > 1 ? "s" : ""} (${stickerWidthMm}×${stickerHeightMm}mm).`,
      });
      return;
    }

    const printWindow = window.open("", "_blank", "width=960,height=780");
    if (!printWindow) {
      setToast({
        type: "error",
        message: "Pop-up blocked. Please allow pop-ups to print barcode stickers.",
      });
      return;
    }

    const effectiveSvgHeight = paperConfig.isRoll
      ? Math.min(barcodeHeightPx, Math.max(22, Math.round(stickerHeightMm * 1.15)))
      : barcodeHeightPx;

    const svgMarkup = buildBarcodeSvgMarkup(activeBarcodeValue, {
      symbology,
      height: effectiveSvgHeight,
      color: "#09090b",
    });

    const singleStickerHtml = `
      <div class="sticker ${showCutBorder ? "with-border" : ""}">
        ${showBusinessName ? `<div class="biz">${escapeHtml(businessName || "Madhu Creations")}</div>` : ""}
        ${showProductName && selectedItem.productTitle ? `<div class="title">${escapeHtml(selectedItem.productTitle)}</div>` : ""}
        ${showVariant && selectedItem.variantName ? `<div class="variant">${escapeHtml(selectedItem.variantName)}</div>` : ""}
        ${showCategory && selectedItem.categoryName ? `<div class="cat">${escapeHtml(selectedItem.categoryName)}</div>` : ""}
        <div class="bars-wrap">${svgMarkup}</div>
        ${showBarcodeDigits ? `<div class="bc-num">${escapeHtml(activeBarcodeValue)}</div>` : ""}
        ${
          (showShortCode && selectedItem.shortcode) || showSalePrice || showMrpLine
            ? `<div class="meta-row">
                ${showShortCode && selectedItem.shortcode ? `<span class="sc">SC: ${escapeHtml(selectedItem.shortcode)}</span>` : ""}
                ${showMrpLine ? `<span class="mrp">MRP ₹${mrpPriceNum.toFixed(2)}</span>` : ""}
                ${showSalePrice ? `<span class="sale">₹${salePriceNum.toFixed(2)}</span>` : ""}
              </div>`
            : ""
        }
      </div>
    `;

    const stickersHtml = Array.from({ length: safeCopies })
      .map(() => singleStickerHtml)
      .join("");

    const pageMarginMm = paperConfig.isRoll ? 0 : 6;
    const isDenseGrid = safeCols >= 5 || (paperConfig.isRoll && stickerHeightMm <= 26);

    const fullHtml = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Barcode Stickers - ${escapeHtml(selectedItem.productTitle)}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    @page {
      size: ${paperConfig.isRoll ? `${stickerWidthMm * safeCols + gapMm * Math.max(0, safeCols - 1)}mm ${stickerHeightMm}mm` : paperConfig.cssPageSize};
      margin: ${pageMarginMm}mm;
    }
    html, body {
      font-family: ui-sans-serif, system-ui, -apple-system, sans-serif;
      color: #09090b;
      background: #ffffff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .grid {
      width: 100%;
      display: grid;
      grid-template-columns: repeat(${safeCols}, minmax(0, 1fr));
      ${paperConfig.isRoll ? `column-gap: ${gapMm}mm; row-gap: 0;` : `gap: ${gapMm}mm;`}
      align-items: stretch;
    }
    .sticker {
      ${paperConfig.isRoll ? `height: ${stickerHeightMm}mm;` : ""}
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      padding: ${paperConfig.isRoll ? "1.2mm 2mm" : isDenseGrid ? "2mm 2mm" : "2.5mm 3mm"};
      overflow: hidden;
      background: #ffffff;
      border-radius: 3px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .sticker.with-border {
      border: 1px dashed #18181b;
    }
    .biz {
      font-size: ${isDenseGrid ? "6pt" : "7.5pt"};
      font-weight: 800;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: #107548;
      line-height: 1.15;
      max-width: 100%;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .title {
      font-size: ${isDenseGrid ? "6.8pt" : "8pt"};
      font-weight: 700;
      color: #09090b;
      line-height: 1.15;
      margin-top: 1px;
      max-width: 100%;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .variant {
      font-size: ${isDenseGrid ? "5.8pt" : "6.8pt"};
      font-weight: 600;
      color: #52525b;
      line-height: 1.15;
      max-width: 100%;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .cat {
      font-size: 5.5pt;
      color: #71717a;
      line-height: 1.1;
      max-width: 100%;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .bars-wrap {
      width: 88%;
      margin: 2px auto 1px;
    }
    .bc-num {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: ${isDenseGrid ? "6.5pt" : "7.5pt"};
      font-weight: 700;
      letter-spacing: 0.12em;
      color: #18181b;
      line-height: 1.1;
    }
    .meta-row {
      display: flex;
      align-items: baseline;
      justify-content: center;
      gap: 5px;
      margin-top: 2px;
      max-width: 100%;
      white-space: nowrap;
      overflow: hidden;
      font-size: ${isDenseGrid ? "6pt" : "7.5pt"};
      line-height: 1.1;
    }
    .sc {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      color: #52525b;
      font-weight: 600;
      font-size: ${isDenseGrid ? "5.8pt" : "6.5pt"};
    }
    .mrp {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      text-decoration: line-through;
      color: #71717a;
      font-size: ${isDenseGrid ? "5.8pt" : "6.5pt"};
    }
    .sale {
      font-weight: 800;
      color: #09090b;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    }
  </style>
</head>
<body>
  <div class="grid">${stickersHtml}</div>
  <script>
    window.onload = function () {
      setTimeout(function () {
        window.focus();
        window.print();
      }, 220);
    };
  </script>
</body>
</html>`;

    printWindow.document.open();
    printWindow.document.write(fullHtml);
    printWindow.document.close();

    setToast({
      type: "success",
      message: `Prepared ${safeCopies} sticker${safeCopies > 1 ? "s" : ""} across ${safeCols} column${safeCols > 1 ? "s" : ""} (${autoRows} auto row${autoRows > 1 ? "s" : ""}).`,
    });
  };

  const handlePrintStickers = async () => {
    if (!selectedItem || !activeBarcodeValue) {
      setToast({
        type: "error",
        message: "Search and select a product with a barcode before printing.",
      });
      return;
    }

    if (printDriverMode === "browser") {
      openBrowserStickerPrintWindow();
      return;
    }

    const hardwareConnected = isBarcodePrinterConnected();
    if (!hardwareConnected) {
      if (printDriverMode === "hardware") {
        setToast({
          type: "error",
          message: "No Barcode Sticker Printer is connected. Click 'Connect Barcode Printer' above.",
        });
        setIsPrinterModalOpen(true);
        return;
      }
      // Auto fallback when no dedicated Barcode Sticker Printer is connected
      openBrowserStickerPrintWindow();
      return;
    }

    const cfg = buildCurrentStickerConfig();
    await sendStickersToHardware(cfg, printerState.commandLanguage);
  };

  const isDirectHardwareActive =
    printDriverMode !== "browser" && printerState.isConnected;
  const activeSelectorValue =
    printDriverMode === "browser" ? "browser" : printerState.commandLanguage;

  return (
    <div className="flex flex-col min-h-0 md:h-full bg-[#f3f5f8] text-[#0f172a] font-sans">
      <Toast toast={toast} onClose={() => setToast(null)} />

      {/* Page Header */}
      <div className="border-b border-[#96410f] bg-[#b85418] text-white px-4 sm:px-6 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-[3px] bg-white/85 border border-[#cbd5e1] text-[#b85418]">
              <Barcode className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-medium text-white tracking-tight">
                Barcode Sticker Generator
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/products"
              className="rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs font-medium text-[#0f172a] hover:bg-[#f1f5f9] transition-colors cursor-pointer"
            >
              Back to Products
            </Link>
            <button
              type="button"
              disabled={!selectedItem || !activeBarcodeValue || printingUsb}
              onClick={() => void handlePrintStickers()}
              className="inline-flex items-center gap-1.5 rounded-[3px] border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-4 py-1.5 text-xs font-medium text-white shadow-xs transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {printingUsb ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Printer className="h-3.5 w-3.5" />
              )}
              <span>
                {printingUsb
                  ? "Sending to Printer..."
                  : isDirectHardwareActive
                  ? `Print USB (${safeCopies})`
                  : `Print ${safeCopies} ${safeCopies === 1 ? "Sticker" : "Stickers"}`}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Dedicated Barcode Sticker Printer Bar (Completely Separate from POS Bill Printer) */}
      <div className="border-b border-[#cbd5e1] bg-[#f4f5f7] px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {printerState.isConnected ? (
            <div className="inline-flex items-center gap-2 rounded-[3px] border border-[#99d8b5] bg-[#ddf7ec] px-3 py-1.5 text-xs">
              {printerState.method === "bluetooth" ? (
                <Bluetooth className="h-3.5 w-3.5 text-[#0e6b4c]" />
              ) : printerState.method === "webserial" ? (
                <Terminal className="h-3.5 w-3.5 text-[#0e6b4c]" />
              ) : (
                <Usb className="h-3.5 w-3.5 text-[#0e6b4c]" />
              )}
              <span className="font-medium text-[#0e6b4c]">
                {printerState.deviceName}
              </span>
              <span className="rounded bg-[#15803d] px-2 py-0.2 text-[10px] font-medium text-white">
                Barcode Printer Connected
              </span>
            </div>
          ) : (
            <div className="inline-flex items-center gap-2 rounded-[3px] border border-[#e7ce7e] bg-[#fcf3cf] px-3 py-1.5 text-xs text-[#78350f]">
              <span className="h-2 w-2 rounded-full bg-[#b4832c]" />
              <span>Barcode Sticker Printer Not Connected (Independent from POS Bill Printer)</span>
            </div>
          )}

          <button
            type="button"
            onClick={() => setIsPrinterModalOpen(true)}
            className={`inline-flex items-center gap-1.5 rounded-[3px] border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              printerState.isConnected
                ? "border-[#cbd5e1] bg-white hover:bg-[#eef7fc] text-[#334155]"
                : "border-[#cbd5e1] bg-[#eef7fc] hover:bg-[#eef7fc] text-[#b85418]"
            }`}
          >
            <Settings2 className="h-3.5 w-3.5" />
            <span>
              {printerState.isConnected
                ? "Configure / Switch"
                : "Connect Barcode Printer"}
            </span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="w-72">
            <SearchableDropdown
              size="sm"
              value={activeSelectorValue}
              onChange={handleTargetSelectorChange}
              searchPlaceholder="Select barcode command set..."
              options={[
                {
                  value: "ezpl-bitmap",
                  label: "GoDEX EZPL Graphic (Exact Preview Match)",
                  sublabel: "Default for GoDEX G500 — prints exact 1:1 preview layout",
                },
                {
                  value: "ezpl",
                  label: "GoDEX EZPL Native Text (G500 / G530 / EZ-120)",
                  sublabel: "Printer resident fonts for 203 DPI 1-col printer",
                },
                {
                  value: "zpl",
                  label: "ZPL II / GZPL Label (GoDEX GZPL / Zebra)",
                  sublabel: "^XA / ^BCN barcode command language",
                },
                {
                  value: "tspl-native",
                  label: "TSPL Native (TSC / TVS / Xprinter XP)",
                  sublabel: "Standard 1-col TSPL barcode label command set",
                },
                {
                  value: "tspl-bitmap",
                  label: "TSPL Bitmap Graphic (Universal Raster)",
                  sublabel: "Exact ₹ & layout via TSPL BITMAP",
                },
                {
                  value: "escpos",
                  label: "ESC/POS Thermal Bitmap",
                  sublabel: "ESC/POS sticker & mini USB printers",
                },
                {
                  value: "cpcl",
                  label: "CPCL Label (Portable Printers)",
                  sublabel: "CPCL command set",
                },
                {
                  value: "browser",
                  label: "Browser Print Dialog (A4 / PDF / OS)",
                  sublabel: "Always open browser print preview",
                },
              ]}
            />
          </div>

          {printerState.isConnected && (
            <button
              type="button"
              disabled={printingUsb}
              onClick={() => void handleTestUsbLabel()}
              className="inline-flex items-center gap-1.5 rounded-[3px] border border-[#c4b5eb] bg-[#e6e8fa] hover:bg-[#e1d7fa] px-3 py-1.5 text-xs font-medium text-[#422b7d] cursor-pointer disabled:opacity-50"
              title="Send 1 test sticker directly to Barcode Printer"
            >
              <Printer className="h-3.5 w-3.5 text-[#422b7d]" />
              <span>Test 1 Sticker</span>
            </button>
          )}
        </div>
      </div>

      <BarcodePrinterModal
        isOpen={isPrinterModalOpen}
        onClose={() => setIsPrinterModalOpen(false)}
        businessName={businessName}
      />

      {/* Main Content */}
      <div className="flex-1 md:overflow-y-auto p-3 sm:p-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Panel: Search Product, Sticker Fields, Columns & Stickers Count */}
          <div className="lg:col-span-6 space-y-5">
            {/* Step 1: Search Product */}
            <div className="rounded-[3px] border border-[#cbd5e1] bg-white shadow-xs overflow-hidden">
              <div className="border-b border-[#cbd5e1] bg-[#83c7ed] text-[#0f172a] px-4 py-2.5 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#15803d] text-[10px] font-medium text-white">
                    1
                  </span>
                  <h2 className="text-xs font-medium text-[#0f172a]">
                    Search &amp; Select Product
                  </h2>
                </div>
                {hasSearched && (
                  <span className="text-[11px] font-mono text-[#475569]">
                    {searchResults.length} match{searchResults.length === 1 ? "" : "es"}
                  </span>
                )}
              </div>

              <div className="p-4 space-y-3">
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#5b7798]" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void executeSearch(searchQuery, true);
                        }
                      }}
                      placeholder="Type product name, barcode ID, or short code..."
                      className="w-full rounded border border-[#cbd5e1] bg-white pl-8 pr-8 py-2 text-xs text-[#0f172a] placeholder:text-[#7c94b0] focus:border-[#0284c7] focus:outline-hidden"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery("");
                          setHasSearched(false);
                          setSearchResults([]);
                        }}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5b7798] hover:text-[#0f172a] cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={!searchQuery.trim() || searching}
                    onClick={() => void executeSearch(searchQuery, true)}
                    className="inline-flex items-center gap-1.5 rounded-[3px] border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-3.5 py-2 text-xs font-medium text-white transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
                  >
                    {searching ? (
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Search className="h-3.5 w-3.5" />
                    )}
                    <span>Search</span>
                  </button>
                </div>

                {/* Search Results (only shown after user searches) */}
                {hasSearched && (
                  <div className="max-h-52 overflow-y-auto rounded border border-[#cbd5e1] divide-y divide-[#dbe6f0] bg-white">
                    {searching ? (
                      <div className="py-5 text-center text-xs text-[#475569]">
                        Searching products...
                      </div>
                    ) : searchResults.length === 0 ? (
                      <div className="py-5 text-center text-xs text-[#475569]">
                        No product found matching &ldquo;{searchQuery.trim()}&rdquo;
                      </div>
                    ) : (
                      searchResults.slice(0, 40).map((item) => {
                        const active = selectedItem?.key === item.key;
                        return (
                          <button
                            key={item.key}
                            type="button"
                            onClick={() => setSelectedItem(item)}
                            className={`w-full px-3 py-2 text-left transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                              active
                                ? "bg-[#ddf7ec] text-[#0f172a]"
                                : "hover:bg-[#eef7fc] text-[#334155]"
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <Package
                                  className={`h-3.5 w-3.5 shrink-0 ${
                                    active ? "text-[#0e6b4c]" : "text-[#5b7798]"
                                  }`}
                                />
                                <span className="text-xs font-medium truncate">
                                  {item.productTitle}
                                </span>
                                {item.variantName && (
                                  <span className="rounded bg-[#eef7fc] border border-[#cbd5e1] px-1.5 py-0.2 text-[10px] font-medium text-[#b85418] shrink-0">
                                    {item.variantName}
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[10px] font-mono text-[#475569]">
                                <span>BC: {item.barcode || "—"}</span>
                                {item.shortcode && <span>• SC: {item.shortcode}</span>}
                                <span>• ₹{item.salePrice.toFixed(2)}</span>
                              </div>
                            </div>
                            {active && (
                              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#15803d] text-white shrink-0">
                                <Check className="h-3 w-3" />
                              </span>
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>
                )}

                {/* Compact Selected Product Pill */}
                {selectedItem && (
                  <div className="flex items-center justify-between gap-2 rounded border border-[#99d8b5] bg-[#ddf7ec] px-3 py-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-medium text-[#0f172a] truncate">
                        {selectedItem.productTitle}
                        {selectedItem.variantName ? ` (${selectedItem.variantName})` : ""}
                      </div>
                      <div className="text-[11px] font-mono text-[#0e6b4c]">
                        BC: {selectedItem.barcode || "N/A"}
                        {selectedItem.shortcode ? ` • SC: ${selectedItem.shortcode}` : ""} • ₹
                        {selectedItem.salePrice.toFixed(2)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedItem(null)}
                      title="Clear selection"
                      className="rounded p-1 text-[#475569] hover:bg-white hover:text-[#0f172a] cursor-pointer shrink-0"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Step 2: Sticker Fields */}
            <div className="rounded-[3px] border border-[#cbd5e1] bg-white shadow-xs overflow-hidden">
              <div className="border-b border-[#cbd5e1] bg-[#83c7ed] text-[#0f172a] px-4 py-2.5 flex items-center gap-2">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#15803d] text-[10px] font-medium text-white">
                  2
                </span>
                <h2 className="text-xs font-medium text-[#0f172a]">
                  Sticker Options &amp; Barcode Format
                </h2>
              </div>

              <div className="p-4 space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  {[
                    {
                      label: "Business Name",
                      sub: businessName || "Madhu Creations",
                      checked: showBusinessName,
                      toggle: () => setShowBusinessName((v) => !v),
                    },
                    {
                      label: "Product Name",
                      sub: "Item title",
                      checked: showProductName,
                      toggle: () => setShowProductName((v) => !v),
                    },
                    {
                      label: "Selling Price (₹)",
                      sub: selectedItem ? `₹${salePriceNum.toFixed(2)}` : "Sale price",
                      checked: showSalePrice,
                      toggle: () => setShowSalePrice((v) => !v),
                    },
                    {
                      label: "MRP / Strike Price",
                      sub: "Higher MRP",
                      checked: showMrp,
                      toggle: () => setShowMrp((v) => !v),
                    },
                    {
                      label: "Short Code",
                      sub: selectedItem?.shortcode ? `SC: ${selectedItem.shortcode}` : "Item short code",
                      checked: showShortCode,
                      toggle: () => setShowShortCode((v) => !v),
                    },
                    {
                      label: "Variant / Size",
                      sub: selectedItem?.variantName || "Size / Color",
                      checked: showVariant,
                      toggle: () => setShowVariant((v) => !v),
                    },
                    {
                      label: "Barcode Digits",
                      sub: "Number below bars",
                      checked: showBarcodeDigits,
                      toggle: () => setShowBarcodeDigits((v) => !v),
                    },
                    {
                      label: "Category Label",
                      sub: selectedItem?.categoryName || "Product category",
                      checked: showCategory,
                      toggle: () => setShowCategory((v) => !v),
                    },
                  ].map((opt) => (
                    <label
                      key={opt.label}
                      className={`flex items-start gap-2 rounded border px-2.5 py-2 cursor-pointer transition-colors ${
                        opt.checked
                          ? "border-[#99d8b5] bg-[#ddf7ec]"
                          : "border-[#cbd5e1] bg-[#f4f5f7] hover:bg-[#eef7fc]"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={opt.checked}
                        onChange={opt.toggle}
                        className="mt-0.5 h-3.5 w-3.5 rounded border-[#9fb9d4] accent-[#2e6f52] cursor-pointer"
                      />
                      <div className="min-w-0">
                        <div className="font-medium text-[#0f172a] truncate">{opt.label}</div>
                        <div className="text-[10px] text-[#475569] truncate">{opt.sub}</div>
                      </div>
                    </label>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-[11px] font-medium text-[#991b1b] mb-1">
                      Barcode Type
                    </label>
                    <SearchableDropdown
                      size="sm"
                      value={symbology}
                      onChange={(val) => setSymbology(val as BarcodeSymbology)}
                      searchPlaceholder="Search format..."
                      options={[
                        { value: "code128", label: "Code 128 (Recommended)" },
                        { value: "code39", label: "Code 39 (Classic)" },
                      ]}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#991b1b] mb-1">
                      Bar Height (px)
                    </label>
                    <input
                      type="number"
                      min={20}
                      max={80}
                      value={barcodeHeightPx}
                      onChange={(e) =>
                        setBarcodeHeightPx(
                          Math.max(20, Math.min(80, parseInt(e.target.value, 10) || 40))
                        )
                      }
                      className="w-full rounded border border-[#cbd5e1] bg-white px-2.5 py-1.5 text-xs font-mono text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Step 3: Columns & Number of Stickers (Auto Rows) */}
            <div className="rounded-[3px] border border-[#cbd5e1] bg-white shadow-xs overflow-hidden">
              <div className="border-b border-[#cbd5e1] bg-[#83c7ed] text-[#0f172a] px-4 py-2.5 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#15803d] text-[10px] font-medium text-white">
                    3
                  </span>
                  <h2 className="text-xs font-medium text-[#0f172a]">
                    Columns &amp; No. of Stickers
                  </h2>
                </div>
                <div className="flex items-center gap-1 rounded border border-[#cbd5e1] bg-white/85 px-2 py-0.5 text-[11px] font-mono text-[#b85418] font-medium">
                  <Columns3 className="h-3.5 w-3.5" />
                  <span>{autoRows} Auto Rows</span>
                </div>
              </div>

              <div className="p-4 space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-[#991b1b] mb-1">
                      Number of Columns
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={columns}
                      onChange={(e) =>
                        setColumns(Math.max(1, Math.min(10, parseInt(e.target.value, 10) || 1)))
                      }
                      className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-2 text-xs font-mono font-medium text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-[#991b1b] mb-1">
                      No. of Stickers (Copies)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={1000}
                      value={copiesCount}
                      onChange={(e) =>
                        setCopiesCount(
                          Math.max(1, Math.min(1000, parseInt(e.target.value, 10) || 1))
                        )
                      }
                      className="w-full rounded border border-[#99d8b5] bg-[#ddf7ec] px-3 py-2 text-xs font-mono font-medium text-[#0e6b4c] focus:border-[#0284c7] focus:outline-hidden"
                    />
                  </div>
                </div>

                {/* Quick Sticker Count Chips */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10px] font-medium text-[#475569] uppercase">
                    Quick Count:
                  </span>
                  {[1, 5, 10, 20, 40, 80].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setCopiesCount(n)}
                      className={`rounded border px-2 py-0.5 text-[11px] font-mono font-medium transition-colors cursor-pointer ${
                        safeCopies === n
                          ? "border-[#14532d] bg-[#15803d] text-white"
                          : "border-[#cbd5e1] bg-[#f4f5f7] text-[#334155] hover:bg-[#eef7fc]"
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-[#991b1b] mb-1">
                      Paper / Label Size
                    </label>
                    <SearchableDropdown
                      size="sm"
                      value={paperPreset}
                      onChange={(val) => handlePaperPresetChange(val as PaperPresetId)}
                      searchPlaceholder="Search paper size..."
                      options={Object.values(PAPER_CONFIGS).map((p) => ({
                        value: p.id,
                        label: p.label,
                      }))}
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-[#991b1b] mb-1">
                      Gap (mm)
                    </label>
                    <input
                      key={`gen-g-${gapMm}`}
                      type="number"
                      min={1}
                      max={15}
                      defaultValue={gapMm}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") e.currentTarget.blur();
                      }}
                      onBlur={(e) => {
                        const val = Math.max(1, Math.min(15, parseInt(e.target.value, 10) || 2));
                        setGapMm(val);
                        setBarcodeLabelDimensions({ gapMm: val });
                      }}
                      className="w-full rounded border border-[#cbd5e1] bg-white px-2.5 py-1.5 text-xs font-mono text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                    />
                  </div>
                </div>

                {/* Single Sticker Dimensions in mm (used for USB TSPL / ZPL / CPCL / ESC-POS printing) */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-[#991b1b] mb-1">
                      Sticker Width (mm)
                    </label>
                    <input
                      key={`gen-w-${stickerWidthMm}`}
                      type="number"
                      min={20}
                      max={120}
                      defaultValue={stickerWidthMm}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") e.currentTarget.blur();
                      }}
                      onBlur={(e) => {
                        const val = Math.max(20, Math.min(120, parseInt(e.target.value, 10) || 50));
                        setStickerWidthMm(val);
                        setBarcodeLabelDimensions({ stickerWidthMm: val });
                      }}
                      className="w-full rounded border border-[#cbd5e1] bg-white px-2.5 py-1.5 text-xs font-mono text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#991b1b] mb-1">
                      Sticker Height (mm)
                    </label>
                    <input
                      key={`gen-h-${stickerHeightMm}`}
                      type="number"
                      min={15}
                      max={100}
                      defaultValue={stickerHeightMm}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") e.currentTarget.blur();
                      }}
                      onBlur={(e) => {
                        const val = Math.max(15, Math.min(100, parseInt(e.target.value, 10) || 25));
                        setStickerHeightMm(val);
                        setBarcodeLabelDimensions({ stickerHeightMm: val });
                      }}
                      className="w-full rounded border border-[#cbd5e1] bg-white px-2.5 py-1.5 text-xs font-mono text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs text-[#991b1b] cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={showCutBorder}
                    onChange={() => setShowCutBorder((v) => !v)}
                    className="h-3.5 w-3.5 rounded border-[#9fb9d4] accent-[#2e6f52] cursor-pointer"
                  />
                  <span>Show dashed cut guide borders around stickers</span>
                </label>

                <button
                  type="button"
                  disabled={!selectedItem || !activeBarcodeValue || printingUsb}
                  onClick={() => void handlePrintStickers()}
                  className="w-full flex items-center justify-center gap-2 rounded-[3px] border border-[#14532d] bg-[#15803d] hover:bg-[#166534] py-2.5 text-xs font-medium text-white shadow-xs transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  {printingUsb ? (
                    <RefreshCw className="h-4 w-4 animate-spin" />
                  ) : (
                    <Printer className="h-4 w-4" />
                  )}
                  <span>
                    {printingUsb
                      ? "Sending Stickers to USB Printer..."
                      : isDirectHardwareActive
                      ? `Direct Print ${safeCopies} ${safeCopies === 1 ? "Sticker" : "Stickers"} to USB (${safeCols} Cols × ${autoRows} Rows)`
                      : `Print ${safeCopies} ${safeCopies === 1 ? "Sticker" : "Stickers"} (${safeCols} Cols × ${autoRows} Auto Rows)`}
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* Right Panel: Single Sticker Preview Only */}
          <div className="lg:col-span-6">
            <div className="rounded-[3px] border border-[#cbd5e1] bg-white shadow-xs overflow-hidden sticky top-6">
              <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-b border-[#cbd5e1] bg-[#83c7ed] text-[#0f172a]">
                <div>
                  <h3 className="text-xs font-medium text-[#0f172a]">Single Sticker Preview</h3>
                  <p className="text-[11px] text-[#475569]">
                    Vector {symbology.toUpperCase()} preview • Prints {safeCopies} sticker
                    {safeCopies > 1 ? "s" : ""} across {safeCols} column{safeCols > 1 ? "s" : ""} (
                    {autoRows} auto row{autoRows > 1 ? "s" : ""})
                  </p>
                </div>
                <span className="rounded bg-white/85 border border-[#cbd5e1] px-2.5 py-1 text-[11px] font-mono font-medium text-[#b85418]">
                  {safeCols} × {autoRows}
                </span>
              </div>

              <div className="p-5">
                {selectedItem && activeBarcodeValue ? (
                  <div className="flex flex-col items-center justify-center py-8 px-4 bg-[#f4f5f7] rounded-[3px] border border-[#cbd5e1]">
                    <div
                      className={`w-72 rounded-[3px] bg-white px-5 py-4 flex flex-col items-center justify-center text-center shadow-sm ${
                        showCutBorder
                          ? "border border-dashed border-zinc-400"
                          : "border border-zinc-300"
                      }`}
                    >
                      {showBusinessName && (
                        <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-900 truncate max-w-full">
                          {businessName || "Madhu Creations"}
                        </div>
                      )}
                      {showProductName && selectedItem.productTitle && (
                        <div className="text-xs font-medium text-zinc-900 truncate max-w-full mt-0.5">
                          {selectedItem.productTitle}
                        </div>
                      )}
                      {showVariant && selectedItem.variantName && (
                        <div className="text-[11px] font-medium text-zinc-700 truncate max-w-full">
                          {selectedItem.variantName}
                        </div>
                      )}
                      {showCategory && selectedItem.categoryName && (
                        <div className="text-[10px] text-zinc-600 truncate max-w-full">
                          {selectedItem.categoryName}
                        </div>
                      )}

                      <div className="w-full my-2 px-1">
                        <BarcodeVectorPreview
                          value={activeBarcodeValue}
                          symbology={symbology}
                          height={barcodeHeightPx}
                        />
                      </div>

                      {showBarcodeDigits && (
                        <div className="text-xs font-mono font-medium tracking-[0.14em] text-zinc-900">
                          {activeBarcodeValue}
                        </div>
                      )}

                      {(showShortCode || showSalePrice || showMrpLine) && (
                        <div className="mt-1.5 flex flex-wrap items-center justify-center gap-2 text-xs">
                          {showShortCode && selectedItem.shortcode && (
                            <span className="font-mono text-[11px] font-medium text-zinc-700">
                              SC: {selectedItem.shortcode}
                            </span>
                          )}
                          {showMrpLine && (
                            <span className="font-mono text-[11px] line-through text-zinc-500">
                              MRP ₹{mrpPriceNum.toFixed(2)}
                            </span>
                          )}
                          {showSalePrice && (
                            <span className="font-mono font-medium text-zinc-900">
                              ₹{salePriceNum.toFixed(2)}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center py-14 px-6 bg-[#f4f5f7] rounded-[3px] border border-dashed border-[#cbd5e1] text-center">
                    <div className="flex h-11 w-11 items-center justify-center rounded-[3px] bg-[#eef7fc] border border-[#cbd5e1] text-[#b85418] mb-3 shadow-2xs">
                      <Barcode className="h-5 w-5" />
                    </div>
                    <div className="text-xs font-medium text-[#0f172a]">
                      No Product Selected
                    </div>
                    <p className="text-[11px] text-[#4c6988] mt-1 max-w-xs">
                      Search by product name, barcode ID, or short code on the left and select a product to preview its sticker.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
