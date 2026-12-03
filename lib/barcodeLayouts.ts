import type { BarcodeSymbology } from "./barcodeEncoder";
import type { StickerPrintConfig } from "./barcodePrint";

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
  isDefault?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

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
  isDefault: true,
};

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
    isDefault: Boolean(data.isDefault),
    createdAt: typeof data.createdAt === "string" ? data.createdAt : "",
    updatedAt: typeof data.updatedAt === "string" ? data.updatedAt : "",
  };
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
  gapMm?: number;
}): StickerPrintConfig {
  const { layout } = params;
  const variantParts = [
    layout.showSize && params.size ? params.size : "",
    layout.showColor && params.color ? params.color : "",
  ].filter(Boolean);

  return {
    barcode: params.barcode,
    symbology: layout.symbology,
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
    stickerWidthMm: layout.stickerWidthMm || 50,
    stickerHeightMm: layout.stickerHeightMm || 25,
    gapMm: params.gapMm ?? 2,
    columns: 1,
    copies: 1,
    barcodeHeightPx: layout.barcodeHeightPx || 40,
  };
}
