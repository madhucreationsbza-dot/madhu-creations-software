import { collection, doc, getDoc, getDocs, orderBy, query, setDoc } from "firebase/firestore";
import { db } from "./firebase";
import type { BarcodeSymbology } from "./barcodeEncoder";
import type { BarcodeTemplateStyle, StickerPrintConfig } from "./barcodePrint";

export interface BarcodeLayoutConfig {
  id: string;
  name: string;
  showBusinessName: boolean;
  showProductName: boolean;
  showShortCode: boolean;
  showBrand: boolean;
  showSize: boolean;
  showColor: boolean;
  showDesign: boolean;
  showCategory: boolean;
  showMrp: boolean;
  showDiscount: boolean;
  showSalePrice: boolean;
  showBarcodeDigits: boolean;
  symbology: BarcodeSymbology;
  stickerWidthMm: number;
  stickerHeightMm: number;
  barcodeHeightPx: number;
  templateStyle?: BarcodeTemplateStyle;
  isStatic?: boolean;
  isDefault?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export const DEFAULT_TAG_BARCODE_LAYOUT: BarcodeLayoutConfig = {
  id: "static_default_layout",
  name: "Default Layout",
  showBusinessName: true,
  showProductName: true,
  showShortCode: false,
  showBrand: false,
  showSize: true,
  showColor: true,
  showDesign: true,
  showCategory: false,
  showMrp: true,
  showDiscount: false,
  showSalePrice: false,
  showBarcodeDigits: true,
  symbology: "code128",
  stickerWidthMm: 50,
  stickerHeightMm: 25,
  barcodeHeightPx: 42,
  templateStyle: "default",
  isStatic: true,
  isDefault: true,
};

export const SIZE_BARCODE_LAYOUT: BarcodeLayoutConfig = {
  id: "static_size_layout",
  name: "Size Layout",
  showBusinessName: true,
  showProductName: true,
  showShortCode: false,
  showBrand: false,
  showSize: true,
  showColor: true,
  showDesign: true,
  showCategory: false,
  showMrp: true,
  showDiscount: false,
  showSalePrice: true,
  showBarcodeDigits: true,
  symbology: "code128",
  stickerWidthMm: 50,
  stickerHeightMm: 25,
  barcodeHeightPx: 42,
  templateStyle: "size",
  isStatic: true,
  isDefault: false,
};

export const OFFER_BARCODE_LAYOUT: BarcodeLayoutConfig = {
  id: "static_offer_layout",
  name: "Offer Layout",
  showBusinessName: true,
  showProductName: true,
  showShortCode: false,
  showBrand: false,
  showSize: false,
  showColor: false,
  showDesign: false,
  showCategory: false,
  showMrp: true,
  showDiscount: false,
  showSalePrice: true,
  showBarcodeDigits: true,
  symbology: "code128",
  stickerWidthMm: 50,
  stickerHeightMm: 25,
  barcodeHeightPx: 46,
  templateStyle: "offer",
  isStatic: true,
  isDefault: false,
};

export const STATIC_DEFAULT_LAYOUTS: BarcodeLayoutConfig[] = [
  DEFAULT_TAG_BARCODE_LAYOUT,
  SIZE_BARCODE_LAYOUT,
  OFFER_BARCODE_LAYOUT,
];

export const DEFAULT_BARCODE_LAYOUT: BarcodeLayoutConfig = {
  id: "default_standard",
  name: "Standard Retail Sticker (50x25mm)",
  showBusinessName: true,
  showProductName: true,
  showShortCode: true,
  showBrand: true,
  showSize: true,
  showColor: true,
  showDesign: false,
  showCategory: false,
  showMrp: true,
  showDiscount: false,
  showSalePrice: true,
  showBarcodeDigits: true,
  symbology: "code128",
  stickerWidthMm: 50,
  stickerHeightMm: 25,
  barcodeHeightPx: 40,
  templateStyle: "standard",
  isDefault: false,
};

const DEFAULT_LAYOUT_STORAGE_KEY = "srk_default_barcode_layout_id_v1";

export function mapBarcodeLayoutDoc(
  id: string,
  data: Record<string, unknown>
): BarcodeLayoutConfig {
  return {
    id,
    name: typeof data.name === "string" && data.name.trim() ? data.name : "Untitled Layout",
    showBusinessName: data.showBusinessName !== false,
    showProductName: data.showProductName !== false,
    showShortCode: data.showShortCode !== false,
    showBrand: Boolean(data.showBrand),
    showSize: data.showSize !== false,
    showColor: data.showColor !== false,
    showDesign: Boolean(data.showDesign),
    showCategory: Boolean(data.showCategory),
    showMrp: data.showMrp !== false,
    showDiscount: Boolean(data.showDiscount),
    showSalePrice: data.showSalePrice !== false,
    showBarcodeDigits: data.showBarcodeDigits !== false,
    symbology: data.symbology === "code39" ? "code39" : "code128",
    stickerWidthMm: typeof data.stickerWidthMm === "number" ? data.stickerWidthMm : 50,
    stickerHeightMm: typeof data.stickerHeightMm === "number" ? data.stickerHeightMm : 25,
    barcodeHeightPx: typeof data.barcodeHeightPx === "number" ? data.barcodeHeightPx : 40,
    templateStyle:
      data.templateStyle === "default" ||
      data.templateStyle === "size" ||
      data.templateStyle === "offer"
        ? data.templateStyle
        : "standard",
    isStatic: Boolean(data.isStatic),
    isDefault: Boolean(data.isDefault),
    createdAt: typeof data.createdAt === "string" ? data.createdAt : "",
    updatedAt: typeof data.updatedAt === "string" ? data.updatedAt : "",
  };
}

export async function loadAllBarcodeLayouts(): Promise<{
  staticLayouts: BarcodeLayoutConfig[];
  customLayouts: BarcodeLayoutConfig[];
  allLayouts: BarcodeLayoutConfig[];
  defaultLayoutId: string;
}> {
  let snap;
  try {
    snap = await getDocs(
      query(collection(db, "barcode_layouts"), orderBy("createdAt", "desc"))
    );
  } catch {
    snap = await getDocs(collection(db, "barcode_layouts"));
  }

  const rawCustom = snap.docs.map((d) => mapBarcodeLayoutDoc(d.id, d.data()));

  let storedDefaultId = "";
  if (typeof window !== "undefined") {
    try {
      storedDefaultId = localStorage.getItem(DEFAULT_LAYOUT_STORAGE_KEY) || "";
    } catch {
      // Ignore storage access errors
    }
  }

  try {
    const cfgSnap = await getDoc(doc(db, "settings", "barcodeConfig"));
    if (cfgSnap.exists()) {
      const cfgData = cfgSnap.data();
      if (typeof cfgData.defaultLayoutId === "string" && cfgData.defaultLayoutId.trim()) {
        storedDefaultId = cfgData.defaultLayoutId.trim();
        if (typeof window !== "undefined") {
          try {
            localStorage.setItem(DEFAULT_LAYOUT_STORAGE_KEY, storedDefaultId);
          } catch {
            // Ignore storage errors
          }
        }
      }
    }
  } catch {
    // Non-fatal; fallback to custom default or first static layout
  }

  const customWithDefault = rawCustom.find((l) => l.isDefault)?.id || "";
  const combinedRaw = [...STATIC_DEFAULT_LAYOUTS, ...rawCustom];
  const resolvedDefaultId =
    (storedDefaultId && combinedRaw.some((l) => l.id === storedDefaultId) ? storedDefaultId : "") ||
    customWithDefault ||
    STATIC_DEFAULT_LAYOUTS[0]?.id ||
    DEFAULT_BARCODE_LAYOUT.id;

  const staticLayouts = STATIC_DEFAULT_LAYOUTS.map((l) => ({
    ...l,
    isDefault: l.id === resolvedDefaultId,
  }));
  const customLayouts = rawCustom.map((l) => ({
    ...l,
    isDefault: l.id === resolvedDefaultId,
  }));

  return {
    staticLayouts,
    customLayouts,
    allLayouts: [...staticLayouts, ...customLayouts],
    defaultLayoutId: resolvedDefaultId,
  };
}

export async function saveDefaultBarcodeLayoutId(layoutId: string): Promise<void> {
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(DEFAULT_LAYOUT_STORAGE_KEY, layoutId);
    } catch {
      // Ignore storage errors
    }
  }
  await setDoc(
    doc(db, "settings", "barcodeConfig"),
    {
      defaultLayoutId: layoutId,
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );
}

export function getBusinessInitials(businessName: string): string {
  const words = businessName
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "MC";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return words
    .slice(0, 3)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
}

export function buildStickerConfigFromLayout(params: {
  layout: BarcodeLayoutConfig;
  barcode: string;
  businessName: string;
  productName: string;
  shortcode: string;
  brand: string;
  size: string;
  color: string;
  design: string;
  categoryName?: string;
  listPrice: number;
  discountRupees: number;
  salePrice: number;
  stickerWidthMm?: number;
  stickerHeightMm?: number;
  gapMm?: number;
  xOffsetMm?: number;
  yOffsetMm?: number;
}): StickerPrintConfig {
  const { layout } = params;
  const variantParts = [
    layout.showSize && params.size ? params.size : "",
    layout.showColor && params.color ? params.color : "",
  ].filter(Boolean);

  return {
    barcode: params.barcode,
    symbology: layout.symbology,
    templateStyle: layout.templateStyle || "standard",
    businessName: params.businessName || "Madhu Creations",
    productTitle: params.productName,
    variantName: variantParts.join(" / "),
    categoryName: params.categoryName || "",
    shortcode: params.shortcode,
    brandName: params.brand,
    size: params.size,
    color: params.color,
    design: params.design,
    discountRupees: params.discountRupees,
    salePrice: params.salePrice,
    mrpPrice: params.listPrice,
    showBusinessName: layout.showBusinessName,
    showProductName: layout.showProductName,
    showVariant: layout.showSize || layout.showColor,
    showCategory: layout.showCategory,
    showBrand: layout.showBrand,
    showSize: layout.showSize,
    showColor: layout.showColor,
    showDesign: layout.showDesign,
    showDiscount: layout.showDiscount,
    showBarcodeDigits: layout.showBarcodeDigits,
    showShortCode: layout.showShortCode,
    showSalePrice: layout.showSalePrice,
    showMrp: layout.showMrp,
    showCutBorder: false,
    stickerWidthMm: params.stickerWidthMm || layout.stickerWidthMm || 50,
    stickerHeightMm: params.stickerHeightMm || layout.stickerHeightMm || 25,
    gapMm: params.gapMm ?? 3,
    xOffsetMm: params.xOffsetMm ?? 0,
    yOffsetMm: params.yOffsetMm ?? 0,
    columns: 1,
    copies: 1,
    barcodeHeightPx: layout.barcodeHeightPx || 40,
  };
}
