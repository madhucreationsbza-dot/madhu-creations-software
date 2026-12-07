import { encodeBarcode, type BarcodeSymbology } from "./barcodeEncoder";
import type { BarcodeCommandLanguage } from "./barcodePrinter";

export type BarcodePrintDriverMode =
  | "auto"
  | "hardware"
  | "browser";

export type BarcodeTemplateStyle = "standard" | "default" | "size" | "offer";

function isPresetStickerStyle(style?: BarcodeTemplateStyle): boolean {
  return style === "default" || style === "size" || style === "offer";
}

export interface StickerPrintConfig {
  barcode: string;
  symbology: BarcodeSymbology;
  templateStyle?: BarcodeTemplateStyle;
  businessName: string;
  productTitle: string;
  variantName: string;
  categoryName: string;
  shortcode: string;
  brandName?: string;
  size?: string;
  color?: string;
  design?: string;
  discountRupees?: number;
  salePrice: number;
  mrpPrice: number;
  showBusinessName: boolean;
  showProductName: boolean;
  showVariant: boolean;
  showCategory: boolean;
  showBrand?: boolean;
  showSize?: boolean;
  showColor?: boolean;
  showDesign?: boolean;
  showDiscount?: boolean;
  showBarcodeDigits: boolean;
  showShortCode: boolean;
  showSalePrice: boolean;
  showMrp: boolean;
  showCutBorder: boolean;
  stickerWidthMm: number;
  stickerHeightMm: number;
  gapMm: number;
  columns: number;
  copies: number;
  barcodeHeightPx: number;
}

const DOTS_PER_MM = 8; // 203 DPI thermal standard

function sanitizeTsplText(text: string): string {
  return text
    .replace(/₹/g, "Rs.")
    .replace(/[•·]/g, "-")
    .replace(/[—–]/g, "-")
    .replace(/[’‘]/g, "'")
    .replace(/[“”"]/g, "'")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function pushAscii(buf: number[], str: string) {
  for (let i = 0; i < str.length; i++) {
    buf.push(str.charCodeAt(i) & 0x7f);
  }
}

function truncateToDots(text: string, maxDots: number, charWidthDots: number): string {
  const maxChars = Math.max(4, Math.floor(maxDots / charWidthDots));
  const clean = sanitizeTsplText(text);
  if (clean.length <= maxChars) return clean;
  if (maxChars <= 3) return clean.slice(0, maxChars);
  return `${clean.slice(0, maxChars - 2)}..`;
}

function getCenteredTextX(
  originX: number,
  slotDotsW: number,
  padX: number,
  text: string,
  charWidthDots: number
): number {
  const estW = Math.round(text.length * charWidthDots);
  const centered = originX + Math.floor((slotDotsW - estW) / 2);
  return Math.max(originX + padX, centered);
}

function getSubDetailLine(cfg: StickerPrintConfig): string {
  const parts: string[] = [];
  if (cfg.showBrand && cfg.brandName) parts.push(cfg.brandName);
  if (cfg.showSize && cfg.size) parts.push(`Sz:${cfg.size}`);
  if (cfg.showColor && cfg.color) parts.push(cfg.color);
  if (cfg.showDesign && cfg.design) parts.push(cfg.design);
  if (cfg.showVariant && cfg.variantName && !cfg.showSize && !cfg.showColor) {
    parts.push(cfg.variantName);
  }
  if (cfg.showCategory && cfg.categoryName) parts.push(cfg.categoryName);
  return parts.join(" / ");
}

function getFooterMetaParts(cfg: StickerPrintConfig, useRupeeSymbol: boolean): string[] {
  const showMrpLine = cfg.showMrp && cfg.mrpPrice > 0 && cfg.mrpPrice >= cfg.salePrice;
  const currency = useRupeeSymbol ? "₹" : "Rs.";
  const parts: string[] = [];
  if (cfg.showShortCode && cfg.shortcode) parts.push(`SC:${cfg.shortcode}`);
  if (showMrpLine) parts.push(`MRP:${currency}${cfg.mrpPrice.toFixed(0)}`);
  if (cfg.showDiscount && (cfg.discountRupees ?? 0) > 0) {
    parts.push(`OFF:${currency}${Number(cfg.discountRupees).toFixed(0)}`);
  }
  if (cfg.showSalePrice) parts.push(`${currency}${cfg.salePrice.toFixed(2)}`);
  return parts;
}

function getStoreInitials(businessName: string): string {
  const words = sanitizeTsplText(businessName || "")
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

function formatOfferPriceNumber(value: number): string {
  const n = Number(value) || 0;
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

/**
 * Computes conservative barcode narrow-bar width & centered X so hardware
 * native barcode generators never shoot past the sticker right edge even if
 * the printer uses Subset B instead of Subset C or adds quiet zones.
 */
function computePrinterBarcodeGeometry(
  cleanCode: string,
  symbology: BarcodeSymbology,
  originX: number,
  slotDotsW: number,
  padX: number,
  maxAllowedRatio = 0.84,
  maxNarrowCap = 3
): { narrow: number; wide: number; barX: number } {
  const innerW = Math.max(80, slotDotsW - padX * 2);
  const optModules = estimatePrinterBarcodeModules(cleanCode, symbology);
  const worstModules =
    symbology === "code39"
      ? (cleanCode.length + 2) * 15
      : (cleanCode.length + 3) * 11;
  const conservativeModules = Math.max(optModules, Math.round((optModules + worstModules) / 2)) + 22;

  const cap = slotDotsW <= 460 ? Math.min(maxNarrowCap, 2) : maxNarrowCap;
  const narrow = Math.max(
    1,
    Math.min(cap, Math.floor((innerW * maxAllowedRatio) / Math.max(40, conservativeModules)))
  );
  const wide = Math.max(2, narrow * 2);
  const estWidthForCenter = (optModules + 20) * narrow;
  const maxWidthCheck = (worstModules + 20) * narrow;
  const clampedRightX = originX + slotDotsW - padX - maxWidthCheck;
  const centeredX = originX + Math.floor((slotDotsW - estWidthForCenter) / 2);
  const barX = Math.max(originX + padX, Math.min(centeredX, Math.max(originX + padX, clampedRightX)));
  return { narrow, wide, barX };
}

/**
 * Estimates the exact module width produced by hardware printers' Code 128 Auto
 * (which automatically switches to double-density Subset C for 4+ consecutive digits)
 * or Code 39, excluding quiet zones.
 */
function estimatePrinterBarcodeModules(code: string, symbology: BarcodeSymbology): number {
  const clean = sanitizeTsplText(code) || "00000000";
  if (symbology === "code39") {
    // Each character (plus start/stop '*') is 12..14 narrow modules (average 13)
    return (clean.length + 2) * 13;
  }

  let modules = 11 + 11 + 13; // Start + Checksum + Stop
  let i = 0;
  let inSubsetC = false;

  while (i < clean.length) {
    // Count consecutive digits from i
    let digitRun = 0;
    while (
      i + digitRun < clean.length &&
      clean.charCodeAt(i + digitRun) >= 48 &&
      clean.charCodeAt(i + digitRun) <= 57
    ) {
      digitRun++;
    }

    const useC = i === 0 ? digitRun >= 4 || (digitRun === clean.length && digitRun % 2 === 0 && digitRun >= 2) : digitRun >= 4;
    if (useC) {
      if (!inSubsetC && i > 0) {
        modules += 11; // Code C latch
      }
      inSubsetC = true;
      const pairs = Math.floor(digitRun / 2);
      modules += pairs * 11;
      i += pairs * 2;
    } else {
      if (inSubsetC) {
        modules += 11; // Code B latch
        inSubsetC = false;
      }
      modules += 11;
      i += 1;
    }
  }

  return Math.max(40, modules);
}

function truncateCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  const ellipsis = "...";
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    const candidate = `${text.slice(0, mid).trimEnd()}${ellipsis}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  return low > 0 ? `${text.slice(0, low).trimEnd()}${ellipsis}` : ellipsis;
}

/**
 * Builds native TSPL2 commands (SIZE, GAP, CLS, TEXT, BARCODE, PRINT)
 * compatible with TSC, TVS, Xprinter (XP-365B/XP-420B/XP-350B), Godex, Rongta, etc.
 */
export function buildTsplNativeStickers(cfg: StickerPrintConfig): Uint8Array {
  const cols = Math.max(1, Math.min(10, Math.round(cfg.columns) || 1));
  const copies = Math.max(1, Math.min(1000, Math.round(cfg.copies) || 1));
  const labelW = Math.max(20, Math.round(cfg.stickerWidthMm) || 50);
  const labelH = Math.max(15, Math.round(cfg.stickerHeightMm) || 25);
  const gap = Math.max(1, Math.min(15, Math.round(cfg.gapMm) || 2));

  const totalRollWidthMm = labelW * cols + gap * Math.max(0, cols - 1);
  const slotDotsW = labelW * DOTS_PER_MM;
  const slotDotsH = labelH * DOTS_PER_MM;
  const gapDots = gap * DOTS_PER_MM;

  const fullRows = Math.floor(copies / cols);
  const remainder = copies % cols;

  const bytes: number[] = [];

  const appendRowCommands = (countInRow: number, copyCount: number) => {
    const cmdLines: string[] = [
      `SIZE ${totalRollWidthMm} mm,${labelH} mm`,
      `GAP ${gap} mm,0 mm`,
      `DENSITY 8`,
      `DIRECTION 1`,
      `CLS`,
    ];

    for (let c = 0; c < countInRow; c++) {
      const originX = c * (slotDotsW + gapDots);
      const padX = 12;
      const padTop = 8;
      const padBottom = 8;
      const innerW = Math.max(100, slotDotsW - padX * 2);

      if (isPresetStickerStyle(cfg.templateStyle)) {
        const isDefaultStyle = cfg.templateStyle === "default";
        const isSizeStyle = cfg.templateStyle === "size";
        const padRight = 24;
        const safeInnerW = Math.max(100, slotDotsW - padX - padRight);
        const storeCode = getStoreInitials(cfg.businessName);
        const codeW = Math.max(28, Math.round(storeCode.length * 15 + 4));
        const itemTxt = truncateToDots(
          `ITEM: ${(cfg.productTitle || "").toUpperCase()}`,
          Math.max(60, safeInnerW - codeW - 10),
          12
        );
        cmdLines.push(`TEXT ${originX + padX},${padTop},"2",0,1,1,"${itemTxt}"`);
        cmdLines.push(`TEXT ${originX + slotDotsW - padRight - codeW},${padTop},"2",0,1,1,"${storeCode}"`);

        if (isDefaultStyle) {
          const sizeVal = (cfg.size || "").toUpperCase();
          const colorVal = (cfg.color || "").toUpperCase();
          const designVal = (cfg.design || "").toUpperCase();
          const valXLeft = originX + padX + 66;
          const colLabelX = originX + Math.round(slotDotsW * 0.49);
          const colValX = colLabelX + 66;
          const maxRightValDots = Math.max(40, originX + slotDotsW - padX - colValX);
          if (sizeVal) {
            cmdLines.push(`TEXT ${originX + padX},36,"1",0,1,1,"SIZE:"`);
            cmdLines.push(`TEXT ${valXLeft},36,"1",0,1,1,"${truncateToDots(sizeVal, Math.max(40, colLabelX - valXLeft - 8), 9)}"`);
          }
          if (colorVal) {
            cmdLines.push(`TEXT ${colLabelX},36,"1",0,1,1,"COLOUR:"`);
            cmdLines.push(`TEXT ${colValX},36,"1",0,1,1,"${truncateToDots(colorVal, maxRightValDots, 9)}"`);
          }
          if (designVal) {
            cmdLines.push(`TEXT ${originX + padX},52,"1",0,1,1,"DESIGN:"`);
            cmdLines.push(`TEXT ${valXLeft},52,"1",0,1,1,"${truncateToDots(designVal, Math.max(60, originX + slotDotsW - padX - valXLeft), 9)}"`);
          }
        } else if (isSizeStyle) {
          const sizeStr = cfg.size ? `SIZE: ${cfg.size.toUpperCase()}` : "";
          const designStr = cfg.design ? `DESIGN: ${cfg.design.toUpperCase()}` : "";
          const colorStr = cfg.color ? `C: ${cfg.color.toUpperCase()}` : "";
          const leftTxt = sizeStr ? truncateToDots(sizeStr, Math.round(safeInnerW * 0.30), 9) : "";
          const rightTxt = colorStr ? truncateToDots(colorStr, Math.round(safeInnerW * 0.25), 9.5) : "";
          const leftEnd = originX + padX + Math.ceil(leftTxt.length * 9) + 6;
          const rightW = Math.ceil(rightTxt.length * 9.5);
          const rightX = originX + slotDotsW - padRight - rightW;
          const rightStart = rightX - 6;
          const midAvail = Math.max(36, rightStart - leftEnd);
          if (leftTxt) {
            cmdLines.push(`TEXT ${originX + padX},36,"1",0,1,1,"${leftTxt}"`);
          }
          if (designStr && midAvail >= 40) {
            const dt = truncateToDots(designStr, midAvail, 9);
            const dx = Math.max(leftEnd, Math.floor((leftEnd + rightStart - dt.length * 9) / 2));
            cmdLines.push(`TEXT ${dx},36,"1",0,1,1,"${dt}"`);
          }
          if (rightTxt) {
            cmdLines.push(`TEXT ${Math.max(leftEnd, rightX)},36,"1",0,1,1,"${rightTxt}"`);
          }
        }

        const priceSectionTop = isDefaultStyle ? slotDotsH - 42 : slotDotsH - 76;
        const barZoneTop = isDefaultStyle ? 66 : isSizeStyle ? 50 : 34;
        const digitReserve = 22;
        const availBarH = Math.max(22, priceSectionTop - barZoneTop - digitReserve - 4);
        const barH = Math.min(Math.round(cfg.barcodeHeightPx * 1.25), availBarH);
        const barY = barZoneTop + Math.max(0, Math.floor((priceSectionTop - barZoneTop - (barH + digitReserve)) / 2));

        const tsplType = cfg.symbology === "code39" ? "39" : "128";
        const cleanCode = sanitizeTsplText(cfg.barcode);
        const { narrow, wide, barX } = computePrinterBarcodeGeometry(
          cleanCode,
          cfg.symbology,
          originX,
          slotDotsW,
          padX,
          0.92
        );

        cmdLines.push(`BARCODE ${barX},${barY},"${tsplType}",${barH},2,0,${narrow},${wide},"${cleanCode}"`);

        const mrpDisplay = formatOfferPriceNumber(cfg.mrpPrice > 0 ? cfg.mrpPrice : cfg.salePrice);
        if (isDefaultStyle) {
          const lineStr = `MRP:  ${mrpDisplay}`;
          const startX = getCenteredTextX(originX, slotDotsW, padX, lineStr, 14);
          cmdLines.push(`TEXT ${startX},${priceSectionTop + 4},"2",0,1,1,"MRP:"`);
          cmdLines.push(`TEXT ${startX + 64},${priceSectionTop},"3",0,1,1,"${mrpDisplay}"`);
          continue;
        }

        const mrpStr = formatOfferPriceNumber(cfg.mrpPrice);
        const saleStr = formatOfferPriceNumber(cfg.salePrice);
        const boxW = Math.max(96, mrpStr.length * 17 + 34, saleStr.length * 18 + 24);
        const boxH = slotDotsH <= 210 ? 30 : 34;
        const offerLabel = isSizeStyle ? "OFFER PRICE" : "OFFER PRICE:";
        const labelFont2W = offerLabel.length * 12;
        const useSmallLabel = labelFont2W + 10 + boxW > innerW;
        const lblFont = useSmallLabel ? "1" : "2";
        const lblCharW = useSmallLabel ? 8.5 : 12;
        const lblW = Math.round(offerLabel.length * lblCharW);
        const lblGap = 10;
        const leftColW = Math.max(48, lblW);
        const totalGroupW = leftColW + lblGap + boxW;
        const groupLeftX = originX + Math.max(padX, Math.floor((slotDotsW - totalGroupW) / 2));
        const boxX1 = groupLeftX + leftColW + lblGap;
        const boxY1 = priceSectionTop;
        const boxX2 = boxX1 + boxW;
        const boxY2 = boxY1 + boxH;

        const mrpLblX = Math.max(originX + padX, boxX1 - lblGap - 48);
        cmdLines.push(`TEXT ${mrpLblX},${boxY1 + Math.max(2, Math.floor((boxH - 18) / 2))},"2",0,1,1,"MRP:"`);
        cmdLines.push(`BOX ${boxX1},${boxY1},${boxX2},${boxY2},2`);
        const mrpTextW = mrpStr.length * 16;
        const mrpTextX = boxX1 + Math.max(6, Math.floor((boxW - mrpTextW) / 2));
        const mrpTextY = boxY1 + Math.max(2, Math.floor((boxH - 22) / 2));
        cmdLines.push(`TEXT ${mrpTextX},${mrpTextY},"3",0,1,1,"${mrpStr}"`);
        // Full continuous corner-to-corner diagonal strike line across the MRP box
        const diagSteps = Math.max(16, Math.floor(boxW / 3));
        const segW = Math.max(2, Math.ceil((boxX2 - boxX1 - 4) / diagSteps) + 1);
        for (let s = 0; s < diagSteps; s++) {
          const sx = boxX1 + 2 + Math.floor(((boxW - 4) * s) / diagSteps);
          const sy = boxY1 + 2 + Math.floor(((boxH - 4) * s) / diagSteps);
          cmdLines.push(`BAR ${sx},${sy},${segW},2`);
        }

        const offerY = boxY2 + 4;
        const offerLblStartX = Math.max(originX + padX, boxX1 - lblGap - lblW);
        cmdLines.push(`TEXT ${offerLblStartX},${offerY + (useSmallLabel ? 8 : 5)},"${lblFont}",0,1,1,"${offerLabel}"`);
        const useFont4Sale = slotDotsH >= 230 && saleStr.length * 22 + 8 <= boxW;
        const saleFontId = useFont4Sale ? "4" : "3";
        const saleCharW = useFont4Sale ? 22 : 16;
        const saleTextX = boxX1 + Math.max(4, Math.floor((boxW - saleStr.length * saleCharW) / 2));
        cmdLines.push(`TEXT ${saleTextX},${offerY},"${saleFontId}",0,1,1,"${saleStr}"`);
        continue;
      }

      let curY = padTop;

      if (cfg.showBusinessName && cfg.businessName) {
        const txt = truncateToDots(cfg.businessName.toUpperCase(), innerW, 9);
        const x = getCenteredTextX(originX, slotDotsW, padX, txt, 9);
        cmdLines.push(`TEXT ${x},${curY},"1",0,1,1,"${txt}"`);
        curY += 16;
      }

      if (cfg.showProductName && cfg.productTitle) {
        const cleanTitle = sanitizeTsplText(cfg.productTitle);
        const useSmaller = cleanTitle.length * 13 > innerW;
        const fontId = useSmaller ? "1" : "2";
        const charW = useSmaller ? 9 : 13;
        const lineStep = useSmaller ? 16 : 24;
        const txt = truncateToDots(cleanTitle, innerW, charW);
        const x = getCenteredTextX(originX, slotDotsW, padX, txt, charW);
        cmdLines.push(`TEXT ${x},${curY},"${fontId}",0,1,1,"${txt}"`);
        curY += lineStep;
      }

      const subLine = getSubDetailLine(cfg);
      if (subLine) {
        const txt = truncateToDots(subLine, innerW, 9);
        const x = getCenteredTextX(originX, slotDotsW, padX, txt, 9);
        cmdLines.push(`TEXT ${x},${curY},"1",0,1,1,"${txt}"`);
        curY += 15;
      }

      const footerParts = getFooterMetaParts(cfg, false);
      const hasFooterMeta = footerParts.length > 0;

      let footerText = "";
      let footerFont = "1";
      let footerCharW = 9;
      let footerH = 12;
      if (hasFooterMeta) {
        const rawFooter = sanitizeTsplText(footerParts.join("  "));
        const fitsFont2 = rawFooter.length * 13 <= innerW;
        footerFont = fitsFont2 ? "2" : "1";
        footerCharW = fitsFont2 ? 13 : 9;
        footerH = fitsFont2 ? 20 : 12;
        footerText = truncateToDots(rawFooter, innerW, footerCharW);
      }

      const footerY = hasFooterMeta ? slotDotsH - padBottom - footerH : slotDotsH - padBottom;
      const barZoneTop = curY + 4;
      const barZoneBottom = hasFooterMeta ? footerY - 6 : slotDotsH - padBottom;
      const digitReserve = cfg.showBarcodeDigits ? 22 : 2;
      const availableBarH = Math.max(24, barZoneBottom - barZoneTop - digitReserve);
      const barH = Math.min(Math.round(cfg.barcodeHeightPx * 1.35), availableBarH);
      const blockH = barH + digitReserve;
      const barY = barZoneTop + Math.max(0, Math.floor((barZoneBottom - barZoneTop - blockH) / 2));

      const tsplType = cfg.symbology === "code39" ? "39" : "128";
      const cleanCode = sanitizeTsplText(cfg.barcode);
      const { narrow, wide, barX } = computePrinterBarcodeGeometry(
        cleanCode,
        cfg.symbology,
        originX,
        slotDotsW,
        padX
      );

      cmdLines.push(
        `BARCODE ${barX},${barY},"${tsplType}",${barH},${cfg.showBarcodeDigits ? 2 : 0},0,${narrow},${wide},"${cleanCode}"`
      );

      if (hasFooterMeta && footerText) {
        const fx = getCenteredTextX(originX, slotDotsW, padX, footerText, footerCharW);
        cmdLines.push(`TEXT ${fx},${footerY},"${footerFont}",0,1,1,"${footerText}"`);
      }
    }

    cmdLines.push(`PRINT 1,${copyCount}`);
    pushAscii(bytes, cmdLines.join("\r\n") + "\r\n");
  };

  if (fullRows > 0) {
    appendRowCommands(cols, fullRows);
  }
  if (remainder > 0) {
    appendRowCommands(remainder, 1);
  }

  return new Uint8Array(bytes);
}

/**
 * Renders one horizontal row of stickers onto a crisp 203 DPI monochrome canvas
 * matching the Single Sticker Preview layout and proportions.
 */
export function renderStickerRowCanvas(
  cfg: StickerPrintConfig,
  countInRow: number,
  overrideTotalWidthPx?: number
): HTMLCanvasElement {
  const cols = Math.max(1, Math.min(10, Math.round(cfg.columns) || 1));
  const labelW = Math.max(20, Math.round(cfg.stickerWidthMm) || 50);
  const labelH = Math.max(15, Math.round(cfg.stickerHeightMm) || 25);
  const gap = Math.max(1, Math.min(15, Math.round(cfg.gapMm) || 2));

  const naturalTotalW = (labelW * cols + gap * Math.max(0, cols - 1)) * DOTS_PER_MM;
  const rawCanvasW = overrideTotalWidthPx ? Math.max(192, overrideTotalWidthPx) : naturalTotalW;
  // Width must be multiple of 8 dots for clean byte alignment
  const canvasW = Math.ceil(rawCanvasW / 8) * 8;
  const scale = canvasW / naturalTotalW;
  const canvasH = Math.max(80, Math.round(labelH * DOTS_PER_MM * scale));

  const canvas = document.createElement("canvas");
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not initialize 2D canvas for sticker rendering.");
  }

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvasW, canvasH);
  ctx.imageSmoothingEnabled = false;

  const slotW = Math.round(labelW * DOTS_PER_MM * scale);
  const gapPx = Math.round(gap * DOTS_PER_MM * scale);
  const showMrpLine = cfg.showMrp && cfg.mrpPrice > 0 && cfg.mrpPrice >= cfg.salePrice;
  const encoded = encodeBarcode(cfg.barcode, cfg.symbology);

  for (let c = 0; c < countInRow; c++) {
    const ox = c * (slotW + gapPx);
    const padX = Math.max(8, Math.round(10 * scale));
    const padY = Math.max(6, Math.round(8 * scale));
    const innerW = Math.max(60, slotW - padX * 2);
    const centerX = ox + Math.round(slotW / 2);

    if (cfg.showCutBorder) {
      ctx.save();
      ctx.strokeStyle = "#000000";
      ctx.lineWidth = Math.max(1, Math.round(1.2 * scale));
      ctx.setLineDash([Math.round(4 * scale), Math.round(4 * scale)]);
      ctx.strokeRect(ox + padX * 0.35, padY * 0.35, slotW - padX * 0.7, canvasH - padY * 0.7);
      ctx.restore();
    }

    if (isPresetStickerStyle(cfg.templateStyle)) {
      const isDefaultStyle = cfg.templateStyle === "default";
      const isSizeStyle = cfg.templateStyle === "size";
      const compactV = labelH <= 26 ? 0.84 : 0.94;
      const storeCode = getStoreInitials(cfg.businessName);
      const padRight = Math.max(16, Math.round(22 * scale));
      const safeRowW = Math.max(60, slotW - padX - padRight);
      const topFs = Math.max(11, Math.round(13 * compactV * scale));
      const subFs = Math.max(8, Math.round(9.5 * compactV * scale));
      const digitsFs = Math.max(10, Math.round(12.5 * compactV * scale));
      const mrpFs = Math.max(10, Math.round(12.5 * compactV * scale));
      const boxPriceFs = Math.max(13, Math.round(16 * compactV * scale));
      const offerLabelFs = Math.max(10, Math.round(12 * compactV * scale));
      const offerPriceFs = Math.max(15, Math.round(18.5 * compactV * scale));

      const topY = padY;
      ctx.fillStyle = "#000000";
      ctx.textBaseline = "top";

      // Row 1: ITEM: NAME (left) + Store Initials (right, inset with safe right margin so it never clips)
      ctx.font = `800 ${topFs}px sans-serif`;
      ctx.textAlign = "right";
      const codeW = ctx.measureText(storeCode).width;
      ctx.fillText(storeCode, ox + slotW - padRight, topY);

      ctx.textAlign = "left";
      const itemLabel = `ITEM: ${(cfg.productTitle || "").toUpperCase()}`;
      ctx.fillText(
        truncateCanvasText(ctx, itemLabel, Math.max(40, safeRowW - codeW - Math.round(10 * scale))),
        ox + padX,
        topY
      );

      // Middle header rows depending on static template
      let barZoneTop = topY + topFs + Math.round(5 * compactV * scale);
      if (isDefaultStyle) {
        const row2Y = topY + topFs + Math.round(4 * compactV * scale);
        const row3Y = row2Y + subFs + Math.round(3 * compactV * scale);

        ctx.font = `700 ${subFs}px sans-serif`;
        ctx.textAlign = "left";
        const sizeLblW = ctx.measureText("SIZE:").width;
        const designLblW = ctx.measureText("DESIGN:").width;
        const valXLeft = ox + padX + Math.max(sizeLblW, designLblW) + Math.round(8 * scale);
        const colLabelX = ox + Math.round(slotW * 0.49);
        const colLblW = ctx.measureText("COLOUR:").width;
        const colValX = colLabelX + colLblW + Math.round(6 * scale);
        const maxLeftRow2W = Math.max(24, colLabelX - valXLeft - Math.round(8 * scale));
        const maxRightRow2W = Math.max(24, ox + slotW - padX - colValX);

        if (cfg.size) {
          ctx.fillText("SIZE:", ox + padX, row2Y);
          ctx.fillText(
            truncateCanvasText(ctx, cfg.size.toUpperCase(), maxLeftRow2W),
            valXLeft,
            row2Y
          );
        }
        if (cfg.color) {
          ctx.fillText("COLOUR:", colLabelX, row2Y);
          ctx.fillText(
            truncateCanvasText(ctx, cfg.color.toUpperCase(), maxRightRow2W),
            colValX,
            row2Y
          );
        }
        if (cfg.design) {
          ctx.fillText("DESIGN:", ox + padX, row3Y);
          ctx.fillText(
            truncateCanvasText(ctx, cfg.design.toUpperCase(), Math.max(40, ox + slotW - padX - valXLeft)),
            valXLeft,
            row3Y
          );
        }
        barZoneTop = row3Y + subFs + Math.round(5 * compactV * scale);
      } else if (isSizeStyle) {
        const row2Y = topY + topFs + Math.round(4 * compactV * scale);
        const sizeStr = cfg.size ? `SIZE: ${cfg.size.toUpperCase()}` : "";
        const designStr = cfg.design ? `DESIGN: ${cfg.design.toUpperCase()}` : "";
        const colorStr = cfg.color ? `C: ${cfg.color.toUpperCase()}` : "";

        ctx.font = `700 ${subFs}px sans-serif`;
        const leftText = sizeStr ? truncateCanvasText(ctx, sizeStr, Math.round(safeRowW * 0.31)) : "";
        const rightText = colorStr ? truncateCanvasText(ctx, colorStr, Math.round(safeRowW * 0.24)) : "";
        const leftW = leftText ? ctx.measureText(leftText).width : 0;
        const rightW = rightText ? ctx.measureText(rightText).width : 0;
        const midGap = Math.round(6 * scale);
        const midLeft = ox + padX + leftW + (leftText ? midGap : 0);
        const midRight = ox + slotW - padRight - rightW - (rightText ? midGap : 0);
        const midAvailW = Math.max(0, midRight - midLeft);

        if (leftText) {
          ctx.textAlign = "left";
          ctx.fillText(leftText, ox + padX, row2Y);
        }
        if (designStr && midAvailW >= Math.round(24 * scale)) {
          ctx.textAlign = "center";
          ctx.fillText(
            truncateCanvasText(ctx, designStr, midAvailW),
            Math.round((midLeft + midRight) / 2),
            row2Y
          );
        }
        if (rightText) {
          ctx.textAlign = "right";
          ctx.fillText(rightText, ox + slotW - padRight, row2Y);
        }
        barZoneTop = row2Y + subFs + Math.round(5 * compactV * scale);
      }

      // Reserve bottom price zone with generous box height & larger box price
      const boxH = boxPriceFs + Math.round(11 * compactV * scale);
      const bottomGap = Math.round(4 * compactV * scale);
      const defaultPriceFs = Math.max(15, Math.round(19 * compactV * scale));
      const bottomZoneH = isDefaultStyle
        ? defaultPriceFs + Math.round(4 * scale)
        : boxH + bottomGap + offerPriceFs + Math.round(4 * scale);
      const bottomZoneTop = canvasH - padY - bottomZoneH;

      const digitsH = cfg.showBarcodeDigits ? digitsFs + Math.round(4 * compactV * scale) : 0;
      const availBarH = Math.max(20, bottomZoneTop - barZoneTop - digitsH - Math.round(4 * scale));
      const barH = Math.min(Math.round(cfg.barcodeHeightPx * 1.4 * compactV * scale), availBarH);
      const barBlockH = barH + digitsH;
      const barY = barZoneTop + Math.max(0, Math.floor((bottomZoneTop - barZoneTop - barBlockH) / 2));

      const maxBarW = Math.floor(innerW * 0.94);
      const unitScale =
        scale <= 1.25 && maxBarW >= encoded.totalWidth
          ? Math.max(1, Math.floor(maxBarW / Math.max(1, encoded.totalWidth)))
          : maxBarW / Math.max(1, encoded.totalWidth);
      const barTotalPx = Math.round(encoded.totalWidth * unitScale);
      const startBarX = ox + Math.round((slotW - barTotalPx) / 2);

      for (const bar of encoded.bars) {
        const bx = startBarX + Math.round(bar.x * unitScale);
        const bw = Math.max(1, Math.round((bar.x + bar.w) * unitScale) - Math.round(bar.x * unitScale));
        ctx.fillRect(bx, barY, bw, barH);
      }

      if (cfg.showBarcodeDigits) {
        ctx.font = `800 ${digitsFs}px monospace`;
        ctx.textAlign = "center";
        ctx.fillText(
          truncateCanvasText(ctx, cfg.barcode, innerW),
          centerX,
          barY + barH + Math.round(3 * scale)
        );
      }

      if (isDefaultStyle) {
        const mrpDisplay = formatOfferPriceNumber(cfg.mrpPrice > 0 ? cfg.mrpPrice : cfg.salePrice);
        ctx.font = `800 ${mrpFs}px sans-serif`;
        const lblW = ctx.measureText("MRP:").width;
        ctx.font = `900 ${defaultPriceFs}px sans-serif`;
        const valW = ctx.measureText(mrpDisplay).width;
        const pairGap = Math.round(14 * scale);
        const totalPairW = lblW + pairGap + valW;
        const startPairX = Math.max(ox + padX, centerX - Math.round(totalPairW / 2));

        ctx.textAlign = "left";
        ctx.font = `800 ${mrpFs}px sans-serif`;
        ctx.fillText(
          "MRP:",
          startPairX,
          bottomZoneTop + Math.max(0, Math.round((defaultPriceFs - mrpFs) * 0.5))
        );
        ctx.font = `900 ${defaultPriceFs}px sans-serif`;
        ctx.fillText(
          truncateCanvasText(ctx, mrpDisplay, Math.max(30, ox + slotW - padX - (startPairX + lblW + pairGap))),
          startPairX + lblW + pairGap,
          bottomZoneTop
        );
        continue;
      }

      // Bottom price block centered cleanly inside safe zone: big MRP box + complete diagonal strike + OFFER PRICE
      const mrpText = formatOfferPriceNumber(cfg.mrpPrice);
      const saleText = formatOfferPriceNumber(cfg.salePrice);

      ctx.font = `800 ${boxPriceFs}px sans-serif`;
      const mrpNumW = ctx.measureText(mrpText).width;
      ctx.font = `800 ${mrpFs}px sans-serif`;
      const mrpLblW = ctx.measureText("MRP:").width;
      ctx.font = `800 ${offerPriceFs}px sans-serif`;
      const saleNumW = ctx.measureText(saleText).width;

      const boxW = Math.max(
        Math.round(84 * scale),
        Math.round(mrpNumW + 30 * scale),
        Math.round(saleNumW + 18 * scale)
      );

      // Fit label + box centered horizontally inside [ox + padX, ox + slotW - padX]
      const offerLblText = isSizeStyle ? "OFFER PRICE" : "OFFER PRICE:";
      const lblGap = Math.round(8 * scale);
      const maxOfferLblW = Math.max(40, innerW - boxW - lblGap);
      let adjOfferLabelFs = offerLabelFs;
      ctx.font = `800 ${adjOfferLabelFs}px sans-serif`;
      while (adjOfferLabelFs > Math.round(8 * scale) && ctx.measureText(offerLblText).width > maxOfferLblW) {
        adjOfferLabelFs -= 1;
        ctx.font = `800 ${adjOfferLabelFs}px sans-serif`;
      }
      const offerLblW = ctx.measureText(offerLblText).width;
      const leftColW = Math.max(mrpLblW, offerLblW);
      const totalGroupW = leftColW + lblGap + boxW;
      const groupLeftX = ox + Math.max(padX, Math.round((slotW - totalGroupW) / 2));
      const boxX = groupLeftX + leftColW + lblGap;
      const boxY = bottomZoneTop;

      // MRP: label
      ctx.font = `800 ${mrpFs}px sans-serif`;
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#000000";
      ctx.fillText("MRP:", boxX - lblGap, Math.round(boxY + boxH / 2));

      // Bold black MRP digits centered inside the box first (bigger box price)
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `800 ${boxPriceFs}px sans-serif`;
      const mrpCenterX = Math.round(boxX + boxW / 2);
      const mrpCenterY = Math.round(boxY + boxH / 2) + Math.round(0.5 * scale);
      ctx.fillStyle = "#000000";
      ctx.fillText(mrpText, mrpCenterX, mrpCenterY);

      // Crisp bordered rectangle + full unbroken corner-to-corner diagonal strike line across the box
      const strokeW = Math.max(1.5, Math.round(1.6 * scale));
      ctx.strokeStyle = "#000000";
      ctx.lineWidth = strokeW;
      ctx.strokeRect(
        Math.round(boxX),
        Math.round(boxY),
        Math.round(boxW),
        Math.round(boxH)
      );

      ctx.save();
      ctx.strokeStyle = "#000000";
      ctx.lineWidth = Math.max(1.4, Math.round(1.45 * scale));
      ctx.beginPath();
      ctx.moveTo(Math.round(boxX + 1), Math.round(boxY + 1));
      ctx.lineTo(Math.round(boxX + boxW - 1), Math.round(boxY + boxH - 1));
      ctx.stroke();
      ctx.restore();

      // OFFER PRICE / OFFER PRICE: + Sale Price value centered under the box
      const offerY = boxY + boxH + bottomGap;
      ctx.textBaseline = "top";
      ctx.font = `800 ${adjOfferLabelFs}px sans-serif`;
      ctx.textAlign = "right";
      ctx.fillText(
        offerLblText,
        boxX - lblGap,
        offerY + Math.max(0, Math.round((offerPriceFs - adjOfferLabelFs) * 0.55))
      );

      ctx.font = `800 ${offerPriceFs}px sans-serif`;
      ctx.textAlign = "center";
      ctx.fillText(saleText, Math.round(boxX + boxW / 2), offerY);
      continue;
    }

    const bizFs = Math.max(10, Math.round(12 * scale));
    const titleFs = Math.max(12, Math.round(14 * scale));
    const varFs = Math.max(10, Math.round(11 * scale));
    const digitsFs = Math.max(11, Math.round(13 * scale));
    const footerFs = Math.max(11, Math.round(13 * scale));

    const hasBiz = cfg.showBusinessName && Boolean(cfg.businessName);
    const hasTitle = cfg.showProductName && Boolean(cfg.productTitle);
    const subDetailLine = getSubDetailLine(cfg);
    const hasSubDetail = Boolean(subDetailLine);
    const hasFooterMeta = getFooterMetaParts(cfg, true).length > 0;

    const headerH =
      (hasBiz ? bizFs + Math.round(3 * scale) : 0) +
      (hasTitle ? titleFs + Math.round(3 * scale) : 0) +
      (hasSubDetail ? varFs + Math.round(2 * scale) : 0);

    const digitsH = cfg.showBarcodeDigits ? digitsFs + Math.round(4 * scale) : 0;
    const footerH = hasFooterMeta ? footerFs + Math.round(5 * scale) : 0;
    const barMarginV = Math.round(8 * scale);

    const maxAvailBarH = Math.max(
      24,
      canvasH - padY * 2 - headerH - digitsH - footerH - barMarginV
    );
    const barH = Math.min(Math.round(cfg.barcodeHeightPx * 1.45 * scale), maxAvailBarH);
    const totalContentH = headerH + barMarginV + barH + digitsH + footerH;

    let curY = padY + Math.max(0, Math.floor((canvasH - padY * 2 - totalContentH) / 2));

    ctx.fillStyle = "#000000";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";

    if (hasBiz) {
      ctx.font = `800 ${bizFs}px sans-serif`;
      const txt = truncateCanvasText(ctx, cfg.businessName.toUpperCase(), innerW);
      ctx.fillText(txt, centerX, curY);
      curY += bizFs + Math.round(3 * scale);
    }

    if (hasTitle) {
      ctx.font = `700 ${titleFs}px sans-serif`;
      const txt = truncateCanvasText(ctx, cfg.productTitle, innerW);
      ctx.fillText(txt, centerX, curY);
      curY += titleFs + Math.round(3 * scale);
    }

    if (hasSubDetail) {
      ctx.font = `600 ${varFs}px sans-serif`;
      const txt = truncateCanvasText(ctx, subDetailLine, innerW);
      ctx.fillText(txt, centerX, curY);
      curY += varFs + Math.round(2 * scale);
    }

    curY += Math.round(4 * scale);

    // Draw crisp black bars clamped strictly within innerW
    const maxBarW = Math.floor(innerW * 0.94);
    const barUnit =
      scale <= 1.25 && maxBarW >= encoded.totalWidth
        ? Math.max(1, Math.floor(maxBarW / Math.max(1, encoded.totalWidth)))
        : maxBarW / Math.max(1, encoded.totalWidth);
    const barTotalPx = Math.round(encoded.totalWidth * barUnit);
    const startBarX = ox + Math.round((slotW - barTotalPx) / 2);

    for (const bar of encoded.bars) {
      const bx = startBarX + Math.round(bar.x * barUnit);
      const bw = Math.max(1, Math.round((bar.x + bar.w) * barUnit) - Math.round(bar.x * barUnit));
      ctx.fillRect(bx, curY, bw, barH);
    }
    curY += barH + Math.round(4 * scale);

    if (cfg.showBarcodeDigits) {
      ctx.font = `700 ${digitsFs}px monospace`;
      const spacedDigits = truncateCanvasText(ctx, cfg.barcode, innerW);
      ctx.fillText(spacedDigits, centerX, curY);
      curY += digitsFs + Math.round(4 * scale);
    }

    if (hasFooterMeta) {
      const segments: Array<{ text: string; font: string; strike?: boolean }> = [];
      if (cfg.showShortCode && cfg.shortcode) {
        segments.push({ text: `SC:${cfg.shortcode}`, font: `600 ${Math.max(10, footerFs - 1)}px monospace` });
      }
      if (showMrpLine) {
        segments.push({
          text: `MRP ₹${cfg.mrpPrice.toFixed(0)}`,
          font: `500 ${Math.max(10, footerFs - 1)}px monospace`,
          strike: true,
        });
      }
      if (cfg.showDiscount && (cfg.discountRupees ?? 0) > 0) {
        segments.push({
          text: `Save ₹${Number(cfg.discountRupees).toFixed(0)}`,
          font: `600 ${Math.max(10, footerFs - 1)}px monospace`,
        });
      }
      if (cfg.showSalePrice) {
        segments.push({ text: `₹${cfg.salePrice.toFixed(2)}`, font: `800 ${footerFs}px monospace` });
      }

      const gapSeg = Math.round(8 * scale);
      const widths = segments.map((seg) => {
        ctx.font = seg.font;
        return ctx.measureText(seg.text).width;
      });
      const totalSegW =
        widths.reduce((sum, w) => sum + w, 0) + gapSeg * Math.max(0, segments.length - 1);

      if (totalSegW <= innerW) {
        let segX = centerX - Math.round(totalSegW / 2);
        ctx.textAlign = "left";
        segments.forEach((seg, idx) => {
          ctx.font = seg.font;
          ctx.fillText(seg.text, segX, curY);
          if (seg.strike) {
            const strikeY = curY + Math.round(footerFs * 0.52);
            ctx.fillRect(segX, strikeY, Math.round(widths[idx]), 1);
          }
          segX += Math.round(widths[idx]) + gapSeg;
        });
        ctx.textAlign = "center";
      } else {
        ctx.font = `700 ${Math.max(10, footerFs - 1)}px monospace`;
        const joined = truncateCanvasText(
          ctx,
          segments.map((s) => s.text).join(" "),
          innerW
        );
        ctx.fillText(joined, centerX, curY);
      }
    }
  }

  return canvas;
}

function canvasToMonochromeBytes(
  canvas: HTMLCanvasElement,
  blackBitValue: 0 | 1
): { widthBytes: number; height: number; data: Uint8Array } {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Missing 2D canvas context");
  const { width, height } = canvas;
  const widthBytes = Math.ceil(width / 8);
  const imgData = ctx.getImageData(0, 0, width, height).data;
  const out = new Uint8Array(widthBytes * height);

  // Initialize every byte to white bits
  out.fill(blackBitValue === 0 ? 0xff : 0x00);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const lum = imgData[idx] * 0.299 + imgData[idx + 1] * 0.587 + imgData[idx + 2] * 0.114;
      const isBlack = lum < 165;
      if (!isBlack) continue;

      const byteIdx = y * widthBytes + (x >> 3);
      const mask = 0x80 >> (x & 7);
      if (blackBitValue === 1) {
        out[byteIdx] |= mask;
      } else {
        out[byteIdx] &= ~mask;
      }
    }
  }

  return { widthBytes, height, data: out };
}

/**
 * Renders stickers to crisp monochrome raster and wraps in TSPL2 `BITMAP` commands
 * (supports Unicode ₹ symbol & exact layout on TSC / TVS / Xprinter TSPL printers).
 */
export function buildTsplBitmapStickers(cfg: StickerPrintConfig): Uint8Array {
  const cols = Math.max(1, Math.min(10, Math.round(cfg.columns) || 1));
  const copies = Math.max(1, Math.min(1000, Math.round(cfg.copies) || 1));
  const labelW = Math.max(20, Math.round(cfg.stickerWidthMm) || 50);
  const labelH = Math.max(15, Math.round(cfg.stickerHeightMm) || 25);
  const gap = Math.max(1, Math.min(15, Math.round(cfg.gapMm) || 2));
  const totalRollWidthMm = labelW * cols + gap * Math.max(0, cols - 1);

  const fullRows = Math.floor(copies / cols);
  const remainder = copies % cols;
  const bytes: number[] = [];

  const appendRowBitmap = (countInRow: number, copyCount: number) => {
    const canvas = renderStickerRowCanvas(cfg, countInRow);
    // In TSPL BITMAP command: bit 0 = printed dot (black), bit 1 = unprinted (white)
    const mono = canvasToMonochromeBytes(canvas, 0);

    const header = [
      `SIZE ${totalRollWidthMm} mm,${labelH} mm`,
      `GAP ${gap} mm,0 mm`,
      `DENSITY 8`,
      `DIRECTION 1`,
      `CLS`,
      `BITMAP 0,0,${mono.widthBytes},${mono.height},0,`,
    ].join("\r\n");

    pushAscii(bytes, header);
    for (let i = 0; i < mono.data.length; i++) {
      bytes.push(mono.data[i]);
    }
    pushAscii(bytes, `\r\nPRINT 1,${copyCount}\r\n`);
  };

  if (fullRows > 0) {
    appendRowBitmap(cols, fullRows);
  }
  if (remainder > 0) {
    appendRowBitmap(remainder, 1);
  }

  return new Uint8Array(bytes);
}

/**
 * Builds ZPL II commands (^XA ... ^XZ) for Zebra / ZPL compatible label printers.
 */
export function buildZplStickers(cfg: StickerPrintConfig): Uint8Array {
  const cols = Math.max(1, Math.min(10, Math.round(cfg.columns) || 1));
  const copies = Math.max(1, Math.min(1000, Math.round(cfg.copies) || 1));
  const labelW = Math.max(20, Math.round(cfg.stickerWidthMm) || 50);
  const labelH = Math.max(15, Math.round(cfg.stickerHeightMm) || 25);
  const gap = Math.max(1, Math.min(15, Math.round(cfg.gapMm) || 2));

  const slotDotsW = labelW * DOTS_PER_MM;
  const slotDotsH = labelH * DOTS_PER_MM;
  const gapDots = gap * DOTS_PER_MM;
  const totalRollDotsW = slotDotsW * cols + gapDots * Math.max(0, cols - 1);

  const fullRows = Math.floor(copies / cols);
  const remainder = copies % cols;
  const bytes: number[] = [];

  const appendZplRow = (countInRow: number, printCopies: number) => {
    const lines: string[] = ["^XA", `^PW${totalRollDotsW}`, `^LL${slotDotsH}`, "^LH0,0"];

    for (let c = 0; c < countInRow; c++) {
      const originX = c * (slotDotsW + gapDots);
      const padX = 12;
      const padBottom = 8;
      const innerW = Math.max(100, slotDotsW - padX * 2);

      if (isPresetStickerStyle(cfg.templateStyle)) {
        const isDefaultStyle = cfg.templateStyle === "default";
        const isSizeStyle = cfg.templateStyle === "size";
        const padRight = 24;
        const safeInnerW = Math.max(100, slotDotsW - padX - padRight);
        const storeCode = getStoreInitials(cfg.businessName);
        const codeW = Math.max(28, storeCode.length * 15 + 4);
        const itemTxt = truncateToDots(`ITEM: ${(cfg.productTitle || "").toUpperCase()}`, Math.max(60, safeInnerW - codeW - 10), 11);
        lines.push(`^FO${originX + padX},10^A0N,20,20^FD${itemTxt}^FS`);
        lines.push(`^FO${originX + slotDotsW - padRight - codeW},10^A0N,20,20^FD${storeCode}^FS`);

        if (isDefaultStyle) {
          const sizeVal = (cfg.size || "").toUpperCase();
          const colorVal = (cfg.color || "").toUpperCase();
          const designVal = (cfg.design || "").toUpperCase();
          const valXLeft = originX + padX + 68;
          const colLabelX = originX + Math.round(slotDotsW * 0.48);
          const colValX = colLabelX + 68;
          if (sizeVal) {
            lines.push(`^FO${originX + padX},34^A0N,15,15^FDSIZE:^FS`);
            lines.push(`^FO${valXLeft},34^A0N,15,15^FD${truncateToDots(sizeVal, Math.max(40, colLabelX - valXLeft - 8), 8.5)}^FS`);
          }
          if (colorVal) {
            lines.push(`^FO${colLabelX},34^A0N,15,15^FDCOLOUR:^FS`);
            lines.push(`^FO${colValX},34^A0N,15,15^FD${truncateToDots(colorVal, Math.max(40, originX + slotDotsW - padX - colValX), 8.5)}^FS`);
          }
          if (designVal) {
            lines.push(`^FO${originX + padX},50^A0N,15,15^FDDESIGN:^FS`);
            lines.push(`^FO${valXLeft},50^A0N,15,15^FD${truncateToDots(designVal, Math.max(60, originX + slotDotsW - padX - valXLeft), 8.5)}^FS`);
          }
        } else if (isSizeStyle) {
          const sizeStr = cfg.size ? `SIZE: ${cfg.size.toUpperCase()}` : "";
          const designStr = cfg.design ? `DESIGN: ${cfg.design.toUpperCase()}` : "";
          const colorStr = cfg.color ? `C: ${cfg.color.toUpperCase()}` : "";
          const leftTxt = sizeStr ? truncateToDots(sizeStr, Math.round(safeInnerW * 0.30), 9) : "";
          const rightTxt = colorStr ? truncateToDots(colorStr, Math.round(safeInnerW * 0.25), 9.5) : "";
          const leftEnd = originX + padX + Math.ceil(leftTxt.length * 9) + 6;
          const rightW = Math.ceil(rightTxt.length * 9.5);
          const rightX = originX + slotDotsW - padRight - rightW;
          const rightStart = rightX - 6;
          const midAvail = Math.max(36, rightStart - leftEnd);
          if (leftTxt) {
            lines.push(`^FO${originX + padX},34^A0N,15,15^FD${leftTxt}^FS`);
          }
          if (designStr && midAvail >= 40) {
            lines.push(`^FO${Math.round(leftEnd)},34^FB${Math.round(midAvail)},1,0,C^A0N,15,15^FD${truncateToDots(designStr, midAvail, 9)}^FS`);
          }
          if (rightTxt) {
            lines.push(`^FO${Math.max(leftEnd, rightX)},34^A0N,15,15^FD${rightTxt}^FS`);
          }
        }

        const priceSectionTop = isDefaultStyle ? slotDotsH - 42 : slotDotsH - 76;
        const barZoneTop = isDefaultStyle ? 68 : isSizeStyle ? 54 : 36;
        const digitReserve = 22;
        const availBarH = Math.max(22, priceSectionTop - barZoneTop - digitReserve - 6);
        const barH = Math.min(Math.round(cfg.barcodeHeightPx * 1.25), availBarH);
        const barY = barZoneTop + Math.max(0, Math.floor((priceSectionTop - barZoneTop - (barH + digitReserve)) / 2));

        const cleanCode = sanitizeTsplText(cfg.barcode);
        const { narrow, barX } = computePrinterBarcodeGeometry(
          cleanCode,
          cfg.symbology,
          originX,
          slotDotsW,
          padX
        );
        if (cfg.symbology === "code39") {
          lines.push(`^FO${barX},${barY}^BY${narrow},2.0,${barH}^B3N,N,${barH},Y,N^FD${cleanCode}^FS`);
        } else {
          lines.push(`^FO${barX},${barY}^BY${narrow},2.0,${barH}^BCN,${barH},Y,N,N^FD${cleanCode}^FS`);
        }

        const mrpDisplay = formatOfferPriceNumber(cfg.mrpPrice > 0 ? cfg.mrpPrice : cfg.salePrice);
        if (isDefaultStyle) {
          lines.push(
            `^FO${originX + padX},${priceSectionTop}^FB${innerW},1,0,C^A0N,24,24^FDMRP:  ${mrpDisplay}^FS`
          );
          continue;
        }

        const mrpStr = formatOfferPriceNumber(cfg.mrpPrice);
        const saleStr = formatOfferPriceNumber(cfg.salePrice);
        const boxW = Math.max(96, mrpStr.length * 16 + 34, saleStr.length * 18 + 24);
        const boxH = slotDotsH <= 210 ? 30 : 34;
        const offerLabel = isSizeStyle ? "OFFER PRICE" : "OFFER PRICE:";
        const lblW = Math.round(offerLabel.length * 10);
        const lblGap = 10;
        const leftColW = Math.max(48, lblW);
        const totalGroupW = leftColW + lblGap + boxW;
        const groupLeftX = originX + Math.max(padX, Math.floor((slotDotsW - totalGroupW) / 2));
        const boxX = groupLeftX + leftColW + lblGap;
        const boxY = priceSectionTop - 2;

        lines.push(`^FO${Math.max(originX + padX, boxX - lblGap - 48)},${boxY + Math.max(2, Math.floor((boxH - 18) / 2))}^A0N,18,18^FDMRP:^FS`);
        lines.push(`^FO${boxX},${boxY}^GB${boxW},${boxH},2^FS`);
        lines.push(`^FO${boxX},${boxY}^GD${boxW},${boxH},2,B,L^FS`);
        lines.push(`^FO${boxX},${boxY + Math.max(2, Math.floor((boxH - 24) / 2))}^FB${boxW},1,0,C^A0N,24,24^FD${mrpStr}^FS`);

        const offerY = boxY + boxH + 4;
        lines.push(`^FO${Math.max(originX + padX, boxX - lblGap - lblW)},${offerY + 6}^A0N,17,17^FD${offerLabel}^FS`);
        lines.push(`^FO${boxX},${offerY}^FB${boxW},1,0,C^A0N,28,28^FD${saleStr}^FS`);
        continue;
      }

      let y = 10;

      if (cfg.showBusinessName && cfg.businessName) {
        const txt = truncateToDots(cfg.businessName.toUpperCase(), innerW, 9);
        lines.push(`^FO${originX + padX},${y}^FB${innerW},1,0,C^A0N,16,16^FD${txt}^FS`);
        y += 19;
      }
      if (cfg.showProductName && cfg.productTitle) {
        const cleanTitle = sanitizeTsplText(cfg.productTitle);
        const useSmaller = cleanTitle.length * 11 > innerW;
        const fh = useSmaller ? 18 : 22;
        const txt = truncateToDots(cleanTitle, innerW, useSmaller ? 9 : 11);
        lines.push(`^FO${originX + padX},${y}^FB${innerW},1,0,C^A0N,${fh},${fh - 2}^FD${txt}^FS`);
        y += fh + 4;
      }
      const subLine = getSubDetailLine(cfg);
      if (subLine) {
        const txt = truncateToDots(subLine, innerW, 8.5);
        lines.push(`^FO${originX + padX},${y}^FB${innerW},1,0,C^A0N,15,15^FD${txt}^FS`);
        y += 18;
      }

      const footerParts = getFooterMetaParts(cfg, false);
      const hasFooter = footerParts.length > 0;
      const footerH = 18;
      const footerY = hasFooter ? slotDotsH - padBottom - footerH : slotDotsH - padBottom;

      const barZoneTop = y + 4;
      const barZoneBottom = hasFooter ? footerY - 6 : slotDotsH - padBottom;
      const digitReserve = cfg.showBarcodeDigits ? 22 : 2;
      const availBarH = Math.max(24, barZoneBottom - barZoneTop - digitReserve);
      const barH = Math.min(Math.round(cfg.barcodeHeightPx * 1.35), availBarH);
      const barY =
        barZoneTop + Math.max(0, Math.floor((barZoneBottom - barZoneTop - (barH + digitReserve)) / 2));

      const cleanCode = sanitizeTsplText(cfg.barcode);
      const { narrow, barX } = computePrinterBarcodeGeometry(
        cleanCode,
        cfg.symbology,
        originX,
        slotDotsW,
        padX
      );
      const humanOpt = cfg.showBarcodeDigits ? "Y" : "N";

      if (cfg.symbology === "code39") {
        lines.push(`^FO${barX},${barY}^BY${narrow},2.0,${barH}^B3N,N,${barH},${humanOpt},N^FD${cleanCode}^FS`);
      } else {
        lines.push(`^FO${barX},${barY}^BY${narrow},2.0,${barH}^BCN,${barH},${humanOpt},N,N^FD${cleanCode}^FS`);
      }

      if (hasFooter) {
        const footerTxt = truncateToDots(footerParts.join("  "), innerW, 9.5);
        lines.push(`^FO${originX + padX},${footerY}^FB${innerW},1,0,C^A0N,${footerH},${footerH - 2}^FD${footerTxt}^FS`);
      }
    }

    lines.push(`^PQ${printCopies},0,1,Y`, "^XZ");
    pushAscii(bytes, lines.join("\r\n") + "\r\n");
  };

  if (fullRows > 0) appendZplRow(cols, fullRows);
  if (remainder > 0) appendZplRow(remainder, 1);
  return new Uint8Array(bytes);
}

/**
 * Builds CPCL commands (! 0 200 200 ... PRINT) for CPCL portable / label printers.
 */
export function buildCpclStickers(cfg: StickerPrintConfig): Uint8Array {
  const labelW = Math.max(20, Math.round(cfg.stickerWidthMm) || 50);
  const labelH = Math.max(15, Math.round(cfg.stickerHeightMm) || 25);
  const copies = Math.max(1, Math.min(1000, Math.round(cfg.copies) || 1));
  const dotsW = labelW * DOTS_PER_MM;
  const dotsH = labelH * DOTS_PER_MM;
  const padX = 12;
  const padBottom = 8;
  const innerW = Math.max(100, dotsW - padX * 2);

  const lines: string[] = [`! 0 200 200 ${dotsH} ${copies}`, `PW ${dotsW}`, "GAP-SENSE"];

  if (isPresetStickerStyle(cfg.templateStyle)) {
    const isDefaultStyle = cfg.templateStyle === "default";
    const isSizeStyle = cfg.templateStyle === "size";
    const padRight = 24;
    const safeInnerW = Math.max(100, dotsW - padX - padRight);
    const storeCode = getStoreInitials(cfg.businessName);
    const codeW = Math.max(24, storeCode.length * 12 + 4);
    const itemTxt = truncateToDots(`ITEM: ${(cfg.productTitle || "").toUpperCase()}`, Math.max(60, safeInnerW - codeW - 10), 10);
    lines.push(`TEXT 7 0 ${padX} 10 ${itemTxt}`);
    lines.push(`TEXT 7 0 ${dotsW - padRight - codeW} 10 ${storeCode}`);

    if (isDefaultStyle) {
      const sizeVal = (cfg.size || "").toUpperCase();
      const colorVal = (cfg.color || "").toUpperCase();
      const designVal = (cfg.design || "").toUpperCase();
      const valXLeft = padX + 68;
      const colLabelX = Math.round(dotsW * 0.48);
      const colValX = colLabelX + 68;
      if (sizeVal) {
        lines.push(`TEXT 7 0 ${padX} 34 SIZE:`);
        lines.push(`TEXT 7 0 ${valXLeft} 34 ${truncateToDots(sizeVal, Math.max(40, colLabelX - valXLeft - 8), 8.5)}`);
      }
      if (colorVal) {
        lines.push(`TEXT 7 0 ${colLabelX} 34 COLOUR:`);
        lines.push(`TEXT 7 0 ${colValX} 34 ${truncateToDots(colorVal, Math.max(40, dotsW - padX - colValX), 8.5)}`);
      }
      if (designVal) {
        lines.push(`TEXT 7 0 ${padX} 50 DESIGN:`);
        lines.push(`TEXT 7 0 ${valXLeft} 50 ${truncateToDots(designVal, Math.max(60, dotsW - padX - valXLeft), 8.5)}`);
      }
    } else if (isSizeStyle) {
      const sizeStr = cfg.size ? `SIZE: ${cfg.size.toUpperCase()}` : "";
      const designStr = cfg.design ? `DESIGN: ${cfg.design.toUpperCase()}` : "";
      const colorStr = cfg.color ? `C: ${cfg.color.toUpperCase()}` : "";
      const leftTxt = sizeStr ? truncateToDots(sizeStr, Math.round(safeInnerW * 0.30), 9) : "";
      const rightTxt = colorStr ? truncateToDots(colorStr, Math.round(safeInnerW * 0.25), 9.5) : "";
      const leftEnd = padX + Math.ceil(leftTxt.length * 9) + 6;
      const rightW = Math.ceil(rightTxt.length * 9.5);
      const rightX = dotsW - padRight - rightW;
      const rightStart = rightX - 6;
      const midAvail = Math.max(36, rightStart - leftEnd);
      if (leftTxt) lines.push(`TEXT 7 0 ${padX} 34 ${leftTxt}`);
      if (designStr && midAvail >= 40) {
        const dt = truncateToDots(designStr, midAvail, 9);
        const dx = Math.max(leftEnd, Math.floor((leftEnd + rightStart - dt.length * 9) / 2));
        lines.push(`TEXT 7 0 ${Math.round(dx)} 34 ${dt}`);
      }
      if (rightTxt) {
        lines.push(`TEXT 7 0 ${Math.max(leftEnd, rightX)} 34 ${rightTxt}`);
      }
    }

    const priceSectionTop = isDefaultStyle ? dotsH - 42 : dotsH - 76;
    const barZoneTop = isDefaultStyle ? 68 : isSizeStyle ? 54 : 36;
    const availBarH = Math.max(22, priceSectionTop - barZoneTop - 28);
    const barH = Math.min(Math.round(cfg.barcodeHeightPx * 1.25), availBarH);
    const barY = barZoneTop + Math.max(0, Math.floor((priceSectionTop - barZoneTop - (barH + 22)) / 2));

    const cleanCode = sanitizeTsplText(cfg.barcode);
    const { narrow, barX } = computePrinterBarcodeGeometry(cleanCode, cfg.symbology, 0, dotsW, padX);
    const bcType = cfg.symbology === "code39" ? "39" : "128";
    lines.push(`BARCODE ${bcType} ${narrow} 1 ${barH} ${barX} ${barY} ${cleanCode}`);
    lines.push(`TEXT 7 0 ${getCenteredTextX(0, dotsW, padX, cleanCode, 9)} ${barY + barH + 4} ${cleanCode}`);

    if (isDefaultStyle) {
      const mrpDisplay = formatOfferPriceNumber(cfg.mrpPrice > 0 ? cfg.mrpPrice : cfg.salePrice);
      const startX = getCenteredTextX(0, dotsW, padX, `MRP:  ${mrpDisplay}`, 13);
      lines.push(`TEXT 7 0 ${startX} ${priceSectionTop + 4} MRP:`);
      lines.push(`TEXT 4 0 ${startX + 60} ${priceSectionTop} ${mrpDisplay}`);
      lines.push("FORM", "PRINT");
      const defaultBytes: number[] = [];
      pushAscii(defaultBytes, lines.join("\r\n") + "\r\n");
      return new Uint8Array(defaultBytes);
    }

    const mrpStr = formatOfferPriceNumber(cfg.mrpPrice);
    const saleStr = formatOfferPriceNumber(cfg.salePrice);
    const boxW = Math.max(92, mrpStr.length * 14 + 28, saleStr.length * 16 + 18);
    const boxH = 30;
    const offerLabel = isSizeStyle ? "OFFER PRICE" : "OFFER PRICE:";
    const lblW = offerLabel.length * 10;
    const lblGap = 10;
    const leftColW = Math.max(48, lblW);
    const totalGroupW = leftColW + lblGap + boxW;
    const groupLeftX = Math.max(padX, Math.floor((dotsW - totalGroupW) / 2));
    const boxX1 = groupLeftX + leftColW + lblGap;
    const boxY1 = priceSectionTop;
    lines.push(`TEXT 7 0 ${Math.max(padX, boxX1 - lblGap - 44)} ${boxY1 + 6} MRP:`);
    lines.push(`BOX ${boxX1} ${boxY1} ${boxX1 + boxW} ${boxY1 + boxH} 2`);
    lines.push(`LINE ${boxX1} ${boxY1} ${boxX1 + boxW} ${boxY1 + boxH} 2`);
    lines.push(`TEXT 4 0 ${boxX1 + Math.max(4, Math.floor((boxW - mrpStr.length * 12) / 2))} ${boxY1 + 3} ${mrpStr}`);

    const offerY = boxY1 + boxH + 5;
    lines.push(`TEXT 7 0 ${Math.max(padX, boxX1 - lblGap - lblW)} ${offerY + 5} ${offerLabel}`);
    lines.push(`TEXT 4 0 ${boxX1 + Math.max(2, Math.floor((boxW - saleStr.length * 14) / 2))} ${offerY} ${saleStr}`);
    lines.push("FORM", "PRINT");
    const offerBytes: number[] = [];
    pushAscii(offerBytes, lines.join("\r\n") + "\r\n");
    return new Uint8Array(offerBytes);
  }

  let y = 10;

  if (cfg.showBusinessName && cfg.businessName) {
    const txt = truncateToDots(cfg.businessName.toUpperCase(), innerW, 9);
    const x = getCenteredTextX(0, dotsW, padX, txt, 9);
    lines.push(`TEXT 7 0 ${x} ${y} ${txt}`);
    y += 18;
  }
  if (cfg.showProductName && cfg.productTitle) {
    const txt = truncateToDots(cfg.productTitle, innerW, 10);
    const x = getCenteredTextX(0, dotsW, padX, txt, 10);
    lines.push(`TEXT 7 0 ${x} ${y} ${txt}`);
    y += 22;
  }
  const subLine = getSubDetailLine(cfg);
  if (subLine) {
    const txt = truncateToDots(subLine, innerW, 9);
    const x = getCenteredTextX(0, dotsW, padX, txt, 9);
    lines.push(`TEXT 7 0 ${x} ${y} ${txt}`);
    y += 18;
  }

  const footerParts = getFooterMetaParts(cfg, false);
  const hasFooter = footerParts.length > 0;
  const footerY = hasFooter ? dotsH - padBottom - 18 : dotsH - padBottom;

  const barZoneTop = y + 4;
  const barZoneBottom = hasFooter ? footerY - 6 : dotsH - padBottom;
  const digitReserve = cfg.showBarcodeDigits ? 22 : 2;
  const availBarH = Math.max(24, barZoneBottom - barZoneTop - digitReserve);
  const barH = Math.min(Math.round(cfg.barcodeHeightPx * 1.35), availBarH);
  const barY =
    barZoneTop + Math.max(0, Math.floor((barZoneBottom - barZoneTop - (barH + digitReserve)) / 2));

  const cleanCode = sanitizeTsplText(cfg.barcode);
  const { narrow, barX } = computePrinterBarcodeGeometry(cleanCode, cfg.symbology, 0, dotsW, padX);

  const bcType = cfg.symbology === "code39" ? "39" : "128";
  lines.push(`BARCODE ${bcType} ${narrow} 1 ${barH} ${barX} ${barY} ${cleanCode}`);

  if (cfg.showBarcodeDigits) {
    const dx = getCenteredTextX(0, dotsW, padX, cleanCode, 9);
    lines.push(`TEXT 7 0 ${dx} ${barY + barH + 4} ${cleanCode}`);
  }
  if (hasFooter) {
    const footerTxt = truncateToDots(footerParts.join("  "), innerW, 9.5);
    const fx = getCenteredTextX(0, dotsW, padX, footerTxt, 9.5);
    lines.push(`TEXT 7 0 ${fx} ${footerY} ${footerTxt}`);
  }
  lines.push("FORM", "PRINT");

  const bytes: number[] = [];
  pushAscii(bytes, lines.join("\r\n") + "\r\n");
  return new Uint8Array(bytes);
}

/**
 * Renders sticker rows into crisp ESC/POS `GS v 0` monochrome raster commands
 * scaled to exact label roll width (supports 1-column sticker rolls & 58mm/80mm printers).
 */
export function buildEscPosBitmapStickers(cfg: StickerPrintConfig): Uint8Array {
  const cols = Math.max(1, Math.min(10, Math.round(cfg.columns) || 1));
  const copies = Math.max(1, Math.min(1000, Math.round(cfg.copies) || 1));
  const labelW = Math.max(20, Math.round(cfg.stickerWidthMm) || 50);
  const gap = Math.max(1, Math.min(15, Math.round(cfg.gapMm) || 2));
  const targetDotsW = Math.max(
    192,
    Math.min(576, (labelW * cols + gap * Math.max(0, cols - 1)) * DOTS_PER_MM)
  );

  const fullRows = Math.floor(copies / cols);
  const remainder = copies % cols;
  const bytes: number[] = [];

  // ESC @ (Initialize printer)
  bytes.push(0x1b, 0x40);

  const fullRowCanvas = fullRows > 0 ? renderStickerRowCanvas(cfg, cols, targetDotsW) : null;
  const fullRowMono = fullRowCanvas ? canvasToMonochromeBytes(fullRowCanvas, 1) : null;

  const pushRasterImage = (mono: { widthBytes: number; height: number; data: Uint8Array }) => {
    const xL = mono.widthBytes & 0xff;
    const xH = (mono.widthBytes >> 8) & 0xff;
    const yL = mono.height & 0xff;
    const yH = (mono.height >> 8) & 0xff;
    // GS v 0 m xL xH yL yH d1...dk
    bytes.push(0x1d, 0x76, 0x30, 0x00, xL, xH, yL, yH);
    for (let i = 0; i < mono.data.length; i++) {
      bytes.push(mono.data[i]);
    }
    bytes.push(0x1b, 0x4a, Math.min(64, Math.max(8, gap * 8)));
  };

  if (fullRowMono) {
    for (let r = 0; r < fullRows; r++) {
      pushRasterImage(fullRowMono);
    }
  }

  if (remainder > 0) {
    const remCanvas = renderStickerRowCanvas(cfg, remainder, targetDotsW);
    const remMono = canvasToMonochromeBytes(remCanvas, 1);
    pushRasterImage(remMono);
  }

  bytes.push(0x1b, 0x64, 0x02);
  return new Uint8Array(bytes);
}

/**
 * Builds native GoDEX EZPL commands (^Q, ^W, ^H, ^S, ^P, ^L, AA/AB/AC, BQ/BA, E)
 * documented for GoDEX G500 / G530 / EZ-120 / EZ-130 (203 DPI = 8 dots/mm).
 *
 * GoDEX 203 DPI resident font metrics (measured at 1x1):
 * - AA (~6pt):  ~9 dots/char width, 14 dots height
 * - AB (~8pt):  ~12 dots/char width, 20 dots height
 * - AC (~10pt): ~14.5 dots/char width, 25 dots height
 */
export function buildGoDexEzplStickers(cfg: StickerPrintConfig): Uint8Array {
  const cols = Math.max(1, Math.min(10, Math.round(cfg.columns) || 1));
  const copies = Math.max(1, Math.min(1000, Math.round(cfg.copies) || 1));
  const labelW = Math.max(20, Math.round(cfg.stickerWidthMm) || 50);
  const labelH = Math.max(15, Math.round(cfg.stickerHeightMm) || 25);
  const gap = Math.max(1, Math.min(15, Math.round(cfg.gapMm) || 3));

  const totalRollWidthMm = labelW * cols + gap * Math.max(0, cols - 1);
  const slotDotsW = labelW * DOTS_PER_MM;
  const slotDotsH = labelH * DOTS_PER_MM;
  const gapDots = gap * DOTS_PER_MM;

  const fullRows = Math.floor(copies / cols);
  const remainder = copies % cols;
  const bytes: number[] = [];

  const appendEzplJob = (countInRow: number, printCopies: number) => {
    const lines: string[] = [
      `^Q${labelH},${gap}`,
      `^W${totalRollWidthMm}`,
      `^H10`,
      `^S3`,
      `^P${printCopies}`,
      `^L`,
    ];

    for (let c = 0; c < countInRow; c++) {
      const originX = c * (slotDotsW + gapDots);
      const padX = 12;
      const padTop = 8;
      const padBottom = 8;
      const innerW = Math.max(100, slotDotsW - padX * 2);

      if (isPresetStickerStyle(cfg.templateStyle)) {
        const isDefaultStyle = cfg.templateStyle === "default";
        const isSizeStyle = cfg.templateStyle === "size";
        const padRight = 24;
        const safeInnerW = Math.max(100, slotDotsW - padX - padRight);
        const storeCode = getStoreInitials(cfg.businessName);
        const codeW = Math.max(28, storeCode.length * 15 + 4);
        const itemTxt = truncateToDots(`ITEM: ${(cfg.productTitle || "").toUpperCase()}`, Math.max(60, safeInnerW - codeW - 10), 12);
        lines.push(`AB,${originX + padX},${padTop},1,1,0,0,${itemTxt}`);
        lines.push(`AB,${originX + slotDotsW - padRight - codeW},${padTop},1,1,0,0,${storeCode}`);

        if (isDefaultStyle) {
          const sizeVal = (cfg.size || "").toUpperCase();
          const colorVal = (cfg.color || "").toUpperCase();
          const designVal = (cfg.design || "").toUpperCase();
          const valXLeft = originX + padX + 68;
          const colLabelX = originX + Math.round(slotDotsW * 0.48);
          const colValX = colLabelX + 68;
          if (sizeVal) {
            lines.push(`AA,${originX + padX},34,1,1,0,0,SIZE:`);
            lines.push(`AA,${valXLeft},34,1,1,0,0,${truncateToDots(sizeVal, Math.max(40, colLabelX - valXLeft - 8), 9)}`);
          }
          if (colorVal) {
            lines.push(`AA,${colLabelX},34,1,1,0,0,COLOUR:`);
            lines.push(`AA,${colValX},34,1,1,0,0,${truncateToDots(colorVal, Math.max(40, originX + slotDotsW - padX - colValX), 9)}`);
          }
          if (designVal) {
            lines.push(`AA,${originX + padX},50,1,1,0,0,DESIGN:`);
            lines.push(`AA,${valXLeft},50,1,1,0,0,${truncateToDots(designVal, Math.max(60, originX + slotDotsW - padX - valXLeft), 9)}`);
          }
        } else if (isSizeStyle) {
          const sizeStr = cfg.size ? `SIZE: ${cfg.size.toUpperCase()}` : "";
          const designStr = cfg.design ? `DESIGN: ${cfg.design.toUpperCase()}` : "";
          const colorStr = cfg.color ? `C: ${cfg.color.toUpperCase()}` : "";
          const leftTxt = sizeStr ? truncateToDots(sizeStr, Math.round(safeInnerW * 0.30), 9) : "";
          const rightTxt = colorStr ? truncateToDots(colorStr, Math.round(safeInnerW * 0.25), 9.5) : "";
          const leftEnd = originX + padX + Math.ceil(leftTxt.length * 9) + 6;
          const rightW = Math.ceil(rightTxt.length * 9.5);
          const rightX = originX + slotDotsW - padRight - rightW;
          const rightStart = rightX - 6;
          const midAvail = Math.max(36, rightStart - leftEnd);
          if (leftTxt) lines.push(`AA,${originX + padX},34,1,1,0,0,${leftTxt}`);
          if (designStr && midAvail >= 40) {
            const dt = truncateToDots(designStr, midAvail, 9);
            const dx = Math.max(leftEnd, Math.floor((leftEnd + rightStart - dt.length * 9) / 2));
            lines.push(`AA,${Math.round(dx)},34,1,1,0,0,${dt}`);
          }
          if (rightTxt) {
            lines.push(`AA,${Math.max(leftEnd, rightX)},34,1,1,0,0,${rightTxt}`);
          }
        }

        const priceSectionTop = isDefaultStyle ? slotDotsH - 42 : slotDotsH - 76;
        const barZoneTop = isDefaultStyle ? 68 : isSizeStyle ? 54 : 36;
        const availBarH = Math.max(22, priceSectionTop - barZoneTop - 28);
        const barH = Math.min(Math.round(cfg.barcodeHeightPx * 1.25), availBarH);
        const barY = barZoneTop + Math.max(0, Math.floor((priceSectionTop - barZoneTop - (barH + 22)) / 2));

        const ezplBarType = cfg.symbology === "code39" ? "BA" : "BQ";
        const cleanCode = sanitizeTsplText(cfg.barcode);
        const { narrow, wide, barX } = computePrinterBarcodeGeometry(
          cleanCode,
          cfg.symbology,
          originX,
          slotDotsW,
          padX
        );
        lines.push(`${ezplBarType},${barX},${barY},${narrow},${wide},${barH},0,0,${cleanCode}`);
        if (cfg.showBarcodeDigits !== false) {
          const digitX = getCenteredTextX(originX, slotDotsW, padX, cleanCode, 12);
          lines.push(`AB,${digitX},${barY + barH + 3},1,1,0,0,${cleanCode}`);
        }

        if (isDefaultStyle) {
          const mrpDisplay = formatOfferPriceNumber(cfg.mrpPrice > 0 ? cfg.mrpPrice : cfg.salePrice);
          const startX = getCenteredTextX(originX, slotDotsW, padX, `MRP:  ${mrpDisplay}`, 14);
          lines.push(`AB,${startX},${priceSectionTop + 4},1,1,0,0,MRP:`);
          lines.push(`AC,${startX + 64},${priceSectionTop},1,1,0,0,${mrpDisplay}`);
          continue;
        }

        const mrpStr = formatOfferPriceNumber(cfg.mrpPrice);
        const saleStr = formatOfferPriceNumber(cfg.salePrice);
        const boxW = Math.max(96, mrpStr.length * 16 + 34, saleStr.length * 18 + 24);
        const boxH = slotDotsH <= 210 ? 30 : 34;
        const offerLabel = isSizeStyle ? "OFFER PRICE" : "OFFER PRICE:";
        const labelAbW = offerLabel.length * 13;
        const lblGap = 10;
        const useSmallAa = labelAbW + lblGap + boxW > innerW;
        const lblFont = useSmallAa ? "AA" : "AB";
        const lblCharW = useSmallAa ? 8.5 : 13;
        const lblW = Math.round(offerLabel.length * lblCharW);
        const leftColW = Math.max(48, lblW);
        const totalGroupW = leftColW + lblGap + boxW;
        const groupLeftX = originX + Math.max(padX, Math.floor((slotDotsW - totalGroupW) / 2));
        const boxX1 = groupLeftX + leftColW + lblGap;
        const boxY1 = priceSectionTop - 2;
        const boxX2 = boxX1 + boxW;
        const boxY2 = boxY1 + boxH;

        lines.push(`AB,${Math.max(originX + padX, boxX1 - lblGap - 48)},${boxY1 + Math.max(2, Math.floor((boxH - 18) / 2))},1,1,0,0,MRP:`);
        // Draw hollow box using 4 crisp Lo border bars
        lines.push(`Lo,${boxX1},${boxY1},${boxX2},${boxY1 + 2}`);
        lines.push(`Lo,${boxX1},${boxY2 - 2},${boxX2},${boxY2}`);
        lines.push(`Lo,${boxX1},${boxY1},${boxX1 + 2},${boxY2}`);
        lines.push(`Lo,${boxX2 - 2},${boxY1},${boxX2},${boxY2}`);
        const mrpTextW = mrpStr.length * 15;
        const mrpTextX = boxX1 + Math.max(6, Math.floor((boxW - mrpTextW) / 2));
        const mrpTextY = boxY1 + Math.max(2, Math.floor((boxH - 24) / 2));
        lines.push(`AC,${mrpTextX},${mrpTextY},1,1,0,0,${mrpStr}`);
        // Full continuous corner-to-corner diagonal strike line across the MRP box
        const diagSteps = Math.max(16, Math.floor(boxW / 3));
        const segW = Math.max(2, Math.ceil((boxX2 - boxX1 - 4) / diagSteps) + 1);
        for (let s = 0; s < diagSteps; s++) {
          const sx = boxX1 + 2 + Math.floor(((boxW - 4) * s) / diagSteps);
          const sy = boxY1 + 2 + Math.floor(((boxH - 4) * s) / diagSteps);
          lines.push(`Lo,${sx},${sy},${sx + segW},${sy + 2}`);
        }

        const offerY = boxY2 + 4;
        const offerLblStartX = Math.max(originX + padX, boxX1 - lblGap - lblW);
        lines.push(`${lblFont},${offerLblStartX},${offerY + (useSmallAa ? 8 : 5)},1,1,0,0,${offerLabel}`);
        const useAdSale = slotDotsH >= 230 && saleStr.length * 20 + 8 <= boxW;
        const saleFont = useAdSale ? "AD" : "AC";
        const saleCharW = useAdSale ? 20 : 15;
        lines.push(`${saleFont},${boxX1 + Math.max(4, Math.floor((boxW - saleStr.length * saleCharW) / 2))},${offerY},1,1,0,0,${saleStr}`);
        continue;
      }

      let curY = padTop;

      if (cfg.showBusinessName && cfg.businessName) {
        const cleanBiz = sanitizeTsplText(cfg.businessName.toUpperCase());
        const useAb = cleanBiz.length * 12 <= innerW;
        const font = useAb ? "AB" : "AA";
        const charW = useAb ? 12 : 9;
        const step = useAb ? 22 : 17;
        const txt = truncateToDots(cleanBiz, innerW, charW);
        const x = getCenteredTextX(originX, slotDotsW, padX, txt, charW);
        lines.push(`${font},${x},${curY},1,1,0,0,${txt}`);
        curY += step;
      }

      if (cfg.showProductName && cfg.productTitle) {
        const cleanTitle = sanitizeTsplText(cfg.productTitle);
        const fitsAc = cleanTitle.length * 14.5 <= innerW;
        const font = fitsAc ? "AC" : "AB";
        const charW = fitsAc ? 14.5 : 12;
        const step = fitsAc ? 27 : 22;
        const txt = truncateToDots(cleanTitle, innerW, charW);
        const x = getCenteredTextX(originX, slotDotsW, padX, txt, charW);
        lines.push(`${font},${x},${curY},1,1,0,0,${txt}`);
        curY += step;
      }

      const subLine = getSubDetailLine(cfg);
      if (subLine) {
        const txt = truncateToDots(subLine, innerW, 9);
        const x = getCenteredTextX(originX, slotDotsW, padX, txt, 9);
        lines.push(`AA,${x},${curY},1,1,0,0,${txt}`);
        curY += 17;
      }

      const footerParts = getFooterMetaParts(cfg, false);
      const hasFooterMeta = footerParts.length > 0;

      let footerText = "";
      let footerFont = "AA";
      let footerCharW = 9;
      let footerH = 14;
      if (hasFooterMeta) {
        const rawFooter = sanitizeTsplText(footerParts.join("  "));
        const fitsAb = rawFooter.length * 12 <= innerW;
        footerFont = fitsAb ? "AB" : "AA";
        footerCharW = fitsAb ? 12 : 9;
        footerH = fitsAb ? 20 : 14;
        footerText = truncateToDots(rawFooter, innerW, footerCharW);
      }

      const footerY = hasFooterMeta ? slotDotsH - padBottom - footerH : slotDotsH - padBottom;
      const barZoneTop = curY + 4;
      const barZoneBottom = hasFooterMeta ? footerY - 6 : slotDotsH - padBottom;
      const digitReserve = cfg.showBarcodeDigits ? 24 : 2;
      const availBarH = Math.max(24, barZoneBottom - barZoneTop - digitReserve);
      const barH = Math.min(Math.round(cfg.barcodeHeightPx * 1.35), availBarH);
      const blockH = barH + digitReserve;
      const barY = barZoneTop + Math.max(0, Math.floor((barZoneBottom - barZoneTop - blockH) / 2));

      const ezplBarType = cfg.symbology === "code39" ? "BA" : "BQ";
      const cleanCode = sanitizeTsplText(cfg.barcode);
      const { narrow, wide, barX } = computePrinterBarcodeGeometry(
        cleanCode,
        cfg.symbology,
        originX,
        slotDotsW,
        padX
      );
      const readableFlag = cfg.showBarcodeDigits ? 1 : 0;

      lines.push(
        `${ezplBarType},${barX},${barY},${narrow},${wide},${barH},0,${readableFlag},${cleanCode}`
      );

      if (hasFooterMeta && footerText) {
        const fx = getCenteredTextX(originX, slotDotsW, padX, footerText, footerCharW);
        lines.push(`${footerFont},${fx},${footerY},1,1,0,0,${footerText}`);
      }
    }

    lines.push(`E`);
    pushAscii(bytes, lines.join("\r\n") + "\r\n");
  };

  if (fullRows > 0) {
    appendEzplJob(cols, fullRows);
  }
  if (remainder > 0) {
    appendEzplJob(remainder, 1);
  }

  return new Uint8Array(bytes);
}

export function buildBarcodePrinterPayload(
  cfg: StickerPrintConfig,
  language: BarcodeCommandLanguage
): Uint8Array {
  switch (language) {
    case "ezpl":
      return buildGoDexEzplStickers(cfg);
    case "tspl-bitmap":
      return buildTsplBitmapStickers(cfg);
    case "escpos":
      return buildEscPosBitmapStickers(cfg);
    case "zpl":
      return buildZplStickers(cfg);
    case "cpcl":
      return buildCpclStickers(cfg);
    case "tspl-native":
    default:
      return buildTsplNativeStickers(cfg);
  }
}

/**
 * Builds one combined printer payload for a list of unique-barcode stickers
 * (e.g. 100 unique barcodes for Stock Count = 100).
 */
export function buildBatchUniqueBarcodePrinterPayload(
  configs: StickerPrintConfig[],
  language: BarcodeCommandLanguage
): Uint8Array {
  if (configs.length === 0) return new Uint8Array(0);
  const chunks = configs.map((item) =>
    buildBarcodePrinterPayload({ ...item, copies: 1, columns: 1 }, language)
  );
  const totalLen = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(totalLen);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function escapePrintHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Opens a dedicated browser/system print dialog for a batch of unique stickers
 * rendered directly from the 406 DPI layout canvas so the print matches the
 * selected layout (Default Layout, Size Layout, Offer Layout, or Custom) pixel-for-pixel.
 */
export function openBrowserStickerBatchPrintWindow(
  configs: StickerPrintConfig[],
  docTitle = "Barcode Stickers"
): boolean {
  if (typeof window === "undefined" || configs.length === 0) return false;

  const printWindow = window.open("", "_blank", "width=820,height=680");
  if (!printWindow) return false;

  const first = configs[0];
  const labelW = Math.max(20, Math.round(first.stickerWidthMm) || 50);
  const labelH = Math.max(15, Math.round(first.stickerHeightMm) || 30);
  const renderWidthPx = Math.max(400, labelW * 16);

  const labelsHtml = configs
    .map((cfg) => {
      const wMm = Math.max(20, Math.round(cfg.stickerWidthMm) || labelW);
      const hMm = Math.max(15, Math.round(cfg.stickerHeightMm) || labelH);
      const canvas = renderStickerRowCanvas({ ...cfg, columns: 1, copies: 1 }, 1, renderWidthPx);
      const dataUrl = canvas.toDataURL("image/png");
      return `
        <div class="sticker-page" style="width:${wMm}mm;height:${Math.max(14, hMm - 0.4)}mm;">
          <img src="${dataUrl}" alt="${escapePrintHtml(cfg.barcode)}" />
        </div>
      `;
    })
    .join("");

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapePrintHtml(docTitle)}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    @page {
      size: ${labelW}mm ${labelH}mm;
      margin: 0;
    }
    html, body {
      width: ${labelW}mm;
      margin: 0;
      padding: 0;
      background: #ffffff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .sticker-page {
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 0.5mm 1.5mm;
      overflow: hidden;
      background: #ffffff;
      page-break-after: always;
      break-after: page;
    }
    .sticker-page:last-child {
      page-break-after: auto;
      break-after: auto;
    }
    .sticker-page img {
      width: 100%;
      height: 100%;
      object-fit: contain;
      display: block;
    }
  </style>
</head>
<body>
  ${labelsHtml}
  <script>
    (function() {
      var printed = false;
      function doPrint() {
        if (printed) return;
        printed = true;
        window.focus();
        window.print();
      }
      window.onload = function() {
        var imgs = Array.prototype.slice.call(document.images || []);
        var pending = imgs.map(function(img) {
          if (img.complete) {
            return typeof img.decode === "function" ? img.decode().catch(function(){}) : Promise.resolve();
          }
          return new Promise(function(res) {
            img.addEventListener("load", res, { once: true });
            img.addEventListener("error", res, { once: true });
          });
        });
        Promise.race([
          Promise.all(pending),
          new Promise(function(res) { setTimeout(res, 2000); })
        ]).then(function() {
          setTimeout(doPrint, 50);
        });
      };
    })();
  </script>
</body>
</html>`;

  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
  return true;
}
