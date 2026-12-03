import { buildBarcodeSvgMarkup, encodeBarcode, type BarcodeSymbology } from "./barcodeEncoder";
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
      const padX = 16;
      const padBottom = 10;
      const innerW = Math.max(100, slotDotsW - padX * 2);

      if (isPresetStickerStyle(cfg.templateStyle)) {
        const isDefaultStyle = cfg.templateStyle === "default";
        const isSizeStyle = cfg.templateStyle === "size";
        const storeCode = getStoreInitials(cfg.businessName);
        const itemTxt = truncateToDots(`ITEM: ${(cfg.productTitle || "").toUpperCase()}`, Math.round(innerW * 0.78), 11);
        cmdLines.push(`TEXT ${originX + padX},8,"2",0,1,1,"${itemTxt}"`);
        const codeW = Math.round(storeCode.length * 13);
        cmdLines.push(`TEXT ${originX + slotDotsW - padX - codeW},8,"2",0,1,1,"${storeCode}"`);

        if (isDefaultStyle) {
          const sizeVal = (cfg.size || "").toUpperCase();
          const colorVal = (cfg.color || "").toUpperCase();
          const designVal = (cfg.design || "").toUpperCase();
          const valXLeft = originX + padX + 74;
          const colLabelX = originX + Math.round(slotDotsW * 0.48);
          const colValX = colLabelX + 74;
          if (sizeVal) {
            cmdLines.push(`TEXT ${originX + padX},30,"1",0,1,1,"SIZE:"`);
            cmdLines.push(`TEXT ${valXLeft},30,"1",0,1,1,"${truncateToDots(sizeVal, Math.round(innerW * 0.24), 9)}"`);
          }
          if (colorVal) {
            cmdLines.push(`TEXT ${colLabelX},30,"1",0,1,1,"COLOUR:"`);
            cmdLines.push(`TEXT ${colValX},30,"1",0,1,1,"${truncateToDots(colorVal, Math.round(innerW * 0.28), 9)}"`);
          }
          if (designVal) {
            cmdLines.push(`TEXT ${originX + padX},46,"1",0,1,1,"DESIGN:"`);
            cmdLines.push(`TEXT ${valXLeft},46,"1",0,1,1,"${truncateToDots(designVal, Math.round(innerW * 0.55), 9)}"`);
          }
        } else if (isSizeStyle) {
          const sizeStr = cfg.size ? `SIZE: ${cfg.size.toUpperCase()}` : "";
          const designStr = cfg.design ? `DESIGN: ${cfg.design.toUpperCase()}` : "";
          const colorStr = cfg.color ? `C: ${cfg.color.toUpperCase()}` : "";
          if (sizeStr) {
            cmdLines.push(`TEXT ${originX + padX},32,"1",0,1,1,"${truncateToDots(sizeStr, Math.round(innerW * 0.36), 9)}"`);
          }
          if (designStr) {
            const dt = truncateToDots(designStr, Math.round(innerW * 0.38), 9);
            const dx = getCenteredTextX(originX, slotDotsW, padX, dt, 9);
            cmdLines.push(`TEXT ${dx},32,"1",0,1,1,"${dt}"`);
          }
          if (colorStr) {
            const ct = truncateToDots(colorStr, Math.round(innerW * 0.24), 9);
            cmdLines.push(`TEXT ${originX + slotDotsW - padX - ct.length * 9},32,"1",0,1,1,"${ct}"`);
          }
        }

        const priceSectionTop = isDefaultStyle ? slotDotsH - 38 : slotDotsH - 60;
        const barZoneTop = isDefaultStyle ? 64 : isSizeStyle ? 50 : 34;
        const digitReserve = 22;
        const availBarH = Math.max(24, priceSectionTop - barZoneTop - digitReserve - 6);
        const barH = Math.min(Math.round(cfg.barcodeHeightPx * 1.35), availBarH);
        const barY = barZoneTop + Math.max(0, Math.floor((priceSectionTop - barZoneTop - (barH + digitReserve)) / 2));

        const tsplType = cfg.symbology === "code39" ? "39" : "128";
        const cleanCode = sanitizeTsplText(cfg.barcode);
        const barModules = estimatePrinterBarcodeModules(cleanCode, cfg.symbology);
        const narrow = Math.max(1, Math.min(4, Math.floor((innerW * 0.85) / barModules)));
        const wide = narrow * 2;
        const estBarW = barModules * narrow;
        const barX = originX + Math.max(padX, Math.floor((slotDotsW - estBarW) / 2));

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
        const boxW = Math.max(66, mrpStr.length * 14 + 22);
        const boxH = 24;
        const boxX1 = originX + slotDotsW - padX - boxW - 14;
        const boxY1 = priceSectionTop;
        const boxX2 = boxX1 + boxW;
        const boxY2 = boxY1 + boxH;

        cmdLines.push(`TEXT ${Math.max(originX + padX, boxX1 - 56)},${boxY1 + 3},"2",0,1,1,"MRP:"`);
        cmdLines.push(`BOX ${boxX1},${boxY1},${boxX2},${boxY2},2`);
        cmdLines.push(`DIAGONAL ${boxX1},${boxY1},${boxX2},${boxY2},2`);
        const mrpTextX = boxX1 + Math.max(4, Math.floor((boxW - mrpStr.length * 12) / 2));
        cmdLines.push(`TEXT ${mrpTextX},${boxY1 + 3},"2",0,1,1,"${mrpStr}"`);

        const offerY = boxY2 + 6;
        const offerLabel = isSizeStyle ? "OFFER PRICE" : "OFFER PRICE:";
        cmdLines.push(`TEXT ${Math.max(originX + padX, boxX1 - 156)},${offerY + 3},"2",0,1,1,"${offerLabel}"`);
        const saleTextX = boxX1 + Math.max(2, Math.floor((boxW - saleStr.length * 15) / 2));
        cmdLines.push(`TEXT ${saleTextX},${offerY},"3",0,1,1,"${saleStr}"`);
        continue;
      }

      let curY = 8;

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
      const barModules = estimatePrinterBarcodeModules(cleanCode, cfg.symbology);
      const targetMaxBarW = Math.floor(innerW * 0.88);
      const narrow = Math.max(1, Math.min(4, Math.floor(targetMaxBarW / barModules)));
      const wide = narrow * 2;
      const estBarW = barModules * narrow;
      const barX = originX + Math.max(padX, Math.floor((slotDotsW - estBarW) / 2));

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
    const padX = Math.max(10, Math.round(14 * scale));
    const padY = Math.max(6, Math.round(8 * scale));
    const innerW = Math.max(60, slotW - padX * 2);
    const centerX = ox + Math.round(slotW / 2);

    if (cfg.showCutBorder) {
      ctx.save();
      ctx.strokeStyle = "#000000";
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.strokeRect(ox + 1, 1, slotW - 2, canvasH - 2);
      ctx.restore();
    }

    if (isPresetStickerStyle(cfg.templateStyle)) {
      const isDefaultStyle = cfg.templateStyle === "default";
      const isSizeStyle = cfg.templateStyle === "size";
      const storeCode = getStoreInitials(cfg.businessName);
      const topFs = Math.max(12, Math.round(14 * scale));
      const subFs = Math.max(9, Math.round(10.5 * scale));
      const digitsFs = Math.max(11, Math.round(13.5 * scale));
      const mrpFs = Math.max(11, Math.round(13 * scale));
      const offerLabelFs = Math.max(11, Math.round(13 * scale));
      const offerPriceFs = Math.max(14, Math.round(18 * scale));

      const topY = padY;
      ctx.fillStyle = "#000000";
      ctx.textBaseline = "top";

      // Row 1: ITEM: NAME (left) + MC (right)
      ctx.font = `800 ${topFs}px sans-serif`;
      ctx.textAlign = "right";
      const codeW = ctx.measureText(storeCode).width;
      ctx.fillText(storeCode, ox + slotW - padX, topY);

      ctx.textAlign = "left";
      const itemLabel = `ITEM: ${(cfg.productTitle || "").toUpperCase()}`;
      ctx.fillText(
        truncateCanvasText(ctx, itemLabel, Math.max(40, innerW - codeW - Math.round(10 * scale))),
        ox + padX,
        topY
      );

      // Middle header rows depending on static template
      let barZoneTop = topY + topFs + Math.round(6 * scale);
      if (isDefaultStyle) {
        const row2Y = topY + topFs + Math.round(4 * scale);
        const row3Y = row2Y + subFs + Math.round(3 * scale);
        const valXLeft = ox + padX + Math.round(68 * scale);
        const colLabelX = ox + Math.round(slotW * 0.49);
        const colValX = colLabelX + Math.round(68 * scale);

        ctx.font = `700 ${subFs}px sans-serif`;
        ctx.textAlign = "left";
        if (cfg.size) {
          ctx.fillText("SIZE:", ox + padX, row2Y);
          ctx.fillText(
            truncateCanvasText(ctx, cfg.size.toUpperCase(), Math.round(innerW * 0.25)),
            valXLeft,
            row2Y
          );
        }
        if (cfg.color) {
          ctx.fillText("COLOUR:", colLabelX, row2Y);
          ctx.fillText(
            truncateCanvasText(ctx, cfg.color.toUpperCase(), Math.round(innerW * 0.28)),
            colValX,
            row2Y
          );
        }
        if (cfg.design) {
          ctx.fillText("DESIGN:", ox + padX, row3Y);
          ctx.fillText(
            truncateCanvasText(ctx, cfg.design.toUpperCase(), Math.round(innerW * 0.55)),
            valXLeft,
            row3Y
          );
        }
        barZoneTop = row3Y + subFs + Math.round(6 * scale);
      } else if (isSizeStyle) {
        const row2Y = topY + topFs + Math.round(4 * scale);
        const sizeStr = cfg.size ? `SIZE: ${cfg.size.toUpperCase()}` : "";
        const designStr = cfg.design ? `DESIGN: ${cfg.design.toUpperCase()}` : "";
        const colorStr = cfg.color ? `C: ${cfg.color.toUpperCase()}` : "";

        ctx.font = `700 ${subFs}px sans-serif`;
        if (sizeStr) {
          ctx.textAlign = "left";
          ctx.fillText(
            truncateCanvasText(ctx, sizeStr, Math.round(innerW * 0.36)),
            ox + padX,
            row2Y
          );
        }
        if (designStr) {
          ctx.textAlign = "center";
          ctx.fillText(
            truncateCanvasText(ctx, designStr, Math.round(innerW * 0.40)),
            centerX,
            row2Y
          );
        }
        if (colorStr) {
          ctx.textAlign = "right";
          ctx.fillText(
            truncateCanvasText(ctx, colorStr, Math.round(innerW * 0.24)),
            ox + slotW - padX,
            row2Y
          );
        }
        barZoneTop = row2Y + subFs + Math.round(6 * scale);
      }

      // Reserve space at bottom
      const boxH = mrpFs + Math.round(7 * scale);
      const bottomGap = Math.round(5 * scale);
      const defaultPriceFs = Math.max(15, Math.round(19 * scale));
      const bottomZoneH = isDefaultStyle
        ? defaultPriceFs + Math.round(4 * scale)
        : boxH + bottomGap + offerPriceFs + Math.round(4 * scale);
      const bottomZoneTop = canvasH - padY - bottomZoneH;

      const digitsH = cfg.showBarcodeDigits ? digitsFs + Math.round(5 * scale) : 0;
      const availBarH = Math.max(24, bottomZoneTop - barZoneTop - digitsH - Math.round(4 * scale));
      const barH = Math.min(Math.round(cfg.barcodeHeightPx * 1.35 * scale), availBarH);
      const barBlockH = barH + digitsH;
      const barY = barZoneTop + Math.max(0, Math.floor((bottomZoneTop - barZoneTop - barBlockH) / 2));

      const unitPx = Math.max(1, Math.floor((innerW * 0.9) / Math.max(1, encoded.totalWidth)));
      const barTotalPx = encoded.totalWidth * unitPx;
      const startBarX = ox + Math.round((slotW - barTotalPx) / 2);

      for (const bar of encoded.bars) {
        const bx = startBarX + Math.round(bar.x * unitPx);
        const bw = Math.max(1, Math.round(bar.w * unitPx));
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
        const pairGap = Math.round(16 * scale);
        const totalPairW = lblW + pairGap + valW;
        const startPairX = centerX - Math.round(totalPairW / 2);

        ctx.textAlign = "left";
        ctx.font = `800 ${mrpFs}px sans-serif`;
        ctx.fillText(
          "MRP:",
          startPairX,
          bottomZoneTop + Math.max(0, Math.round((defaultPriceFs - mrpFs) * 0.55))
        );
        ctx.font = `900 ${defaultPriceFs}px sans-serif`;
        ctx.fillText(mrpDisplay, startPairX + lblW + pairGap, bottomZoneTop);
        continue;
      }

      // Bottom price block for Size / Offer Layout: MRP: [ \450\ ] and OFFER PRICE   350
      const mrpText = formatOfferPriceNumber(cfg.mrpPrice);
      const saleText = formatOfferPriceNumber(cfg.salePrice);

      ctx.font = `800 ${mrpFs}px sans-serif`;
      const mrpNumW = ctx.measureText(mrpText).width;
      const boxW = Math.max(Math.round(56 * scale), Math.round(mrpNumW + 24 * scale));
      const boxX = ox + slotW - padX - Math.round(16 * scale) - boxW;
      const boxY = bottomZoneTop;

      // MRP: label
      ctx.font = `800 ${mrpFs}px sans-serif`;
      ctx.textAlign = "right";
      ctx.fillText("MRP:", boxX - Math.round(10 * scale), boxY + Math.round(3 * scale));

      // Bordered box + diagonal slash + MRP digits
      ctx.strokeStyle = "#000000";
      ctx.lineWidth = Math.max(1, Math.round(1.5 * scale));
      ctx.strokeRect(boxX, boxY, boxW, boxH);

      ctx.textAlign = "center";
      ctx.fillText(mrpText, boxX + Math.round(boxW / 2), boxY + Math.round(3 * scale));

      ctx.beginPath();
      ctx.moveTo(boxX + 1, boxY + 1);
      ctx.lineTo(boxX + boxW - 1, boxY + boxH - 1);
      ctx.stroke();

      // OFFER PRICE / OFFER PRICE: + Sale Price value centered under the box
      const offerY = boxY + boxH + bottomGap;
      ctx.font = `800 ${offerLabelFs}px sans-serif`;
      ctx.textAlign = "right";
      ctx.fillText(
        isSizeStyle ? "OFFER PRICE" : "OFFER PRICE:",
        boxX - Math.round(12 * scale),
        offerY + Math.max(0, Math.round((offerPriceFs - offerLabelFs) * 0.6))
      );

      ctx.font = `800 ${offerPriceFs}px sans-serif`;
      ctx.textAlign = "center";
      ctx.fillText(saleText, boxX + Math.round(boxW / 2), offerY);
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

    // Draw integer-aligned crisp black bars centered across ~90% of sticker width
    const unitPx = Math.max(1, Math.floor(innerW / Math.max(1, encoded.totalWidth)));
    const barTotalPx = encoded.totalWidth * unitPx;
    const startBarX = ox + Math.round((slotW - barTotalPx) / 2);

    for (const bar of encoded.bars) {
      const bx = startBarX + Math.round(bar.x * unitPx);
      const bw = Math.max(1, Math.round(bar.w * unitPx));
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
      const padX = 16;
      const padBottom = 10;
      const innerW = Math.max(100, slotDotsW - padX * 2);

      if (isPresetStickerStyle(cfg.templateStyle)) {
        const isDefaultStyle = cfg.templateStyle === "default";
        const isSizeStyle = cfg.templateStyle === "size";
        const storeCode = getStoreInitials(cfg.businessName);
        const itemTxt = truncateToDots(`ITEM: ${(cfg.productTitle || "").toUpperCase()}`, Math.round(innerW * 0.78), 11);
        lines.push(`^FO${originX + padX},10^A0N,20,20^FD${itemTxt}^FS`);
        const codeW = storeCode.length * 14;
        lines.push(`^FO${originX + slotDotsW - padX - codeW},10^A0N,20,20^FD${storeCode}^FS`);

        if (isDefaultStyle) {
          const sizeVal = (cfg.size || "").toUpperCase();
          const colorVal = (cfg.color || "").toUpperCase();
          const designVal = (cfg.design || "").toUpperCase();
          const valXLeft = originX + padX + 74;
          const colLabelX = originX + Math.round(slotDotsW * 0.48);
          const colValX = colLabelX + 74;
          if (sizeVal) {
            lines.push(`^FO${originX + padX},32^A0N,15,15^FDSIZE:^FS`);
            lines.push(`^FO${valXLeft},32^A0N,15,15^FD${truncateToDots(sizeVal, Math.round(innerW * 0.24), 8.5)}^FS`);
          }
          if (colorVal) {
            lines.push(`^FO${colLabelX},32^A0N,15,15^FDCOLOUR:^FS`);
            lines.push(`^FO${colValX},32^A0N,15,15^FD${truncateToDots(colorVal, Math.round(innerW * 0.28), 8.5)}^FS`);
          }
          if (designVal) {
            lines.push(`^FO${originX + padX},48^A0N,15,15^FDDESIGN:^FS`);
            lines.push(`^FO${valXLeft},48^A0N,15,15^FD${truncateToDots(designVal, Math.round(innerW * 0.55), 8.5)}^FS`);
          }
        } else if (isSizeStyle) {
          const sizeStr = cfg.size ? `SIZE: ${cfg.size.toUpperCase()}` : "";
          const designStr = cfg.design ? `DESIGN: ${cfg.design.toUpperCase()}` : "";
          const colorStr = cfg.color ? `C: ${cfg.color.toUpperCase()}` : "";
          if (sizeStr) {
            lines.push(`^FO${originX + padX},34^A0N,15,15^FD${truncateToDots(sizeStr, Math.round(innerW * 0.36), 8.5)}^FS`);
          }
          if (designStr) {
            lines.push(`^FO${originX + padX},34^FB${innerW},1,0,C^A0N,15,15^FD${truncateToDots(designStr, Math.round(innerW * 0.4), 8.5)}^FS`);
          }
          if (colorStr) {
            const ct = truncateToDots(colorStr, Math.round(innerW * 0.24), 8.5);
            lines.push(`^FO${originX + slotDotsW - padX - ct.length * 9},34^A0N,15,15^FD${ct}^FS`);
          }
        }

        const priceSectionTop = isDefaultStyle ? slotDotsH - 38 : slotDotsH - 60;
        const barZoneTop = isDefaultStyle ? 66 : isSizeStyle ? 52 : 36;
        const digitReserve = 22;
        const availBarH = Math.max(24, priceSectionTop - barZoneTop - digitReserve - 6);
        const barH = Math.min(Math.round(cfg.barcodeHeightPx * 1.35), availBarH);
        const barY = barZoneTop + Math.max(0, Math.floor((priceSectionTop - barZoneTop - (barH + digitReserve)) / 2));

        const cleanCode = sanitizeTsplText(cfg.barcode);
        const barModules = estimatePrinterBarcodeModules(cleanCode, cfg.symbology);
        const narrow = Math.max(1, Math.min(4, Math.floor((innerW * 0.85) / barModules)));
        const estBarW = barModules * narrow;
        const barX = originX + Math.max(padX, Math.floor((slotDotsW - estBarW) / 2));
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
        const boxW = Math.max(66, mrpStr.length * 14 + 22);
        const boxH = 24;
        const boxX = originX + slotDotsW - padX - boxW - 14;
        const boxY = priceSectionTop;

        lines.push(`^FO${Math.max(originX + padX, boxX - 58)},${boxY + 3}^A0N,18,18^FDMRP:^FS`);
        lines.push(`^FO${boxX},${boxY}^GB${boxW},${boxH},2^FS`);
        lines.push(`^FO${boxX},${boxY}^FB${boxW},1,0,C^A0N,18,18^FD${mrpStr}^FS`);
        lines.push(`^FO${boxX},${boxY}^GD${boxW},${boxH},2,B,L^FS`);

        const offerY = boxY + boxH + 6;
        const offerLabel = isSizeStyle ? "OFFER PRICE" : "OFFER PRICE:";
        lines.push(`^FO${Math.max(originX + padX, boxX - 156)},${offerY + 4}^A0N,18,18^FD${offerLabel}^FS`);
        lines.push(`^FO${boxX},${offerY}^FB${boxW},1,0,C^A0N,24,24^FD${saleStr}^FS`);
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
      const barModules = estimatePrinterBarcodeModules(cleanCode, cfg.symbology);
      const narrow = Math.max(1, Math.min(4, Math.floor((innerW * 0.88) / barModules)));
      const estBarW = barModules * narrow;
      const barX = originX + Math.max(padX, Math.floor((slotDotsW - estBarW) / 2));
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
  const padX = 16;
  const padBottom = 10;
  const innerW = Math.max(100, dotsW - padX * 2);

  const lines: string[] = [`! 0 200 200 ${dotsH} ${copies}`, `PW ${dotsW}`, "GAP-SENSE"];

  if (isPresetStickerStyle(cfg.templateStyle)) {
    const isDefaultStyle = cfg.templateStyle === "default";
    const isSizeStyle = cfg.templateStyle === "size";
    const storeCode = getStoreInitials(cfg.businessName);
    const itemTxt = truncateToDots(`ITEM: ${(cfg.productTitle || "").toUpperCase()}`, Math.round(innerW * 0.78), 10);
    lines.push(`TEXT 7 0 ${padX} 10 ${itemTxt}`);
    lines.push(`TEXT 7 0 ${dotsW - padX - storeCode.length * 10} 10 ${storeCode}`);

    if (isDefaultStyle) {
      const sizeVal = (cfg.size || "").toUpperCase();
      const colorVal = (cfg.color || "").toUpperCase();
      const designVal = (cfg.design || "").toUpperCase();
      const valXLeft = padX + 74;
      const colLabelX = Math.round(dotsW * 0.48);
      const colValX = colLabelX + 74;
      if (sizeVal) {
        lines.push(`TEXT 7 0 ${padX} 32 SIZE:`);
        lines.push(`TEXT 7 0 ${valXLeft} 32 ${truncateToDots(sizeVal, Math.round(innerW * 0.24), 8.5)}`);
      }
      if (colorVal) {
        lines.push(`TEXT 7 0 ${colLabelX} 32 COLOUR:`);
        lines.push(`TEXT 7 0 ${colValX} 32 ${truncateToDots(colorVal, Math.round(innerW * 0.28), 8.5)}`);
      }
      if (designVal) {
        lines.push(`TEXT 7 0 ${padX} 48 DESIGN:`);
        lines.push(`TEXT 7 0 ${valXLeft} 48 ${truncateToDots(designVal, Math.round(innerW * 0.55), 8.5)}`);
      }
    } else if (isSizeStyle) {
      const sizeStr = cfg.size ? `SIZE: ${cfg.size.toUpperCase()}` : "";
      const designStr = cfg.design ? `DESIGN: ${cfg.design.toUpperCase()}` : "";
      const colorStr = cfg.color ? `C: ${cfg.color.toUpperCase()}` : "";
      if (sizeStr) lines.push(`TEXT 7 0 ${padX} 34 ${truncateToDots(sizeStr, Math.round(innerW * 0.36), 8.5)}`);
      if (designStr) {
        const dt = truncateToDots(designStr, Math.round(innerW * 0.4), 8.5);
        lines.push(`TEXT 7 0 ${getCenteredTextX(0, dotsW, padX, dt, 8.5)} 34 ${dt}`);
      }
      if (colorStr) {
        const ct = truncateToDots(colorStr, Math.round(innerW * 0.24), 8.5);
        lines.push(`TEXT 7 0 ${dotsW - padX - ct.length * 9} 34 ${ct}`);
      }
    }

    const priceSectionTop = isDefaultStyle ? dotsH - 38 : dotsH - 60;
    const barZoneTop = isDefaultStyle ? 66 : isSizeStyle ? 52 : 36;
    const availBarH = Math.max(24, priceSectionTop - barZoneTop - 28);
    const barH = Math.min(Math.round(cfg.barcodeHeightPx * 1.35), availBarH);
    const barY = barZoneTop + Math.max(0, Math.floor((priceSectionTop - barZoneTop - (barH + 22)) / 2));

    const cleanCode = sanitizeTsplText(cfg.barcode);
    const barModules = estimatePrinterBarcodeModules(cleanCode, cfg.symbology);
    const narrow = Math.max(1, Math.min(3, Math.floor((innerW * 0.85) / barModules)));
    const barX = Math.max(padX, Math.floor((dotsW - barModules * narrow) / 2));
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
    const boxW = Math.max(64, mrpStr.length * 12 + 20);
    const boxH = 24;
    const boxX1 = dotsW - padX - boxW - 12;
    const boxY1 = priceSectionTop;
    lines.push(`TEXT 7 0 ${Math.max(padX, boxX1 - 50)} ${boxY1 + 3} MRP:`);
    lines.push(`BOX ${boxX1} ${boxY1} ${boxX1 + boxW} ${boxY1 + boxH} 2`);
    lines.push(`LINE ${boxX1} ${boxY1} ${boxX1 + boxW} ${boxY1 + boxH} 2`);
    lines.push(`TEXT 7 0 ${boxX1 + Math.max(4, Math.floor((boxW - mrpStr.length * 10) / 2))} ${boxY1 + 3} ${mrpStr}`);

    const offerY = boxY1 + boxH + 6;
    const offerLabel = isSizeStyle ? "OFFER PRICE" : "OFFER PRICE:";
    lines.push(`TEXT 7 0 ${Math.max(padX, boxX1 - 142)} ${offerY + 3} ${offerLabel}`);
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
  const barModules = estimatePrinterBarcodeModules(cleanCode, cfg.symbology);
  const narrow = Math.max(1, Math.min(3, Math.floor((innerW * 0.85) / barModules)));
  const estBarW = barModules * narrow;
  const barX = Math.max(padX, Math.floor((dotsW - estBarW) / 2));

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
      const padX = 16;
      const padTop = 8;
      const padBottom = 10;
      const innerW = Math.max(100, slotDotsW - padX * 2);

      if (isPresetStickerStyle(cfg.templateStyle)) {
        const isDefaultStyle = cfg.templateStyle === "default";
        const isSizeStyle = cfg.templateStyle === "size";
        const storeCode = getStoreInitials(cfg.businessName);
        const itemTxt = truncateToDots(`ITEM: ${(cfg.productTitle || "").toUpperCase()}`, Math.round(innerW * 0.78), 12);
        lines.push(`AB,${originX + padX},${padTop},1,1,0,0,${itemTxt}`);
        lines.push(`AB,${originX + slotDotsW - padX - storeCode.length * 12},${padTop},1,1,0,0,${storeCode}`);

        if (isDefaultStyle) {
          const sizeVal = (cfg.size || "").toUpperCase();
          const colorVal = (cfg.color || "").toUpperCase();
          const designVal = (cfg.design || "").toUpperCase();
          const valXLeft = originX + padX + 74;
          const colLabelX = originX + Math.round(slotDotsW * 0.48);
          const colValX = colLabelX + 74;
          if (sizeVal) {
            lines.push(`AA,${originX + padX},30,1,1,0,0,SIZE:`);
            lines.push(`AA,${valXLeft},30,1,1,0,0,${truncateToDots(sizeVal, Math.round(innerW * 0.24), 9)}`);
          }
          if (colorVal) {
            lines.push(`AA,${colLabelX},30,1,1,0,0,COLOUR:`);
            lines.push(`AA,${colValX},30,1,1,0,0,${truncateToDots(colorVal, Math.round(innerW * 0.28), 9)}`);
          }
          if (designVal) {
            lines.push(`AA,${originX + padX},46,1,1,0,0,DESIGN:`);
            lines.push(`AA,${valXLeft},46,1,1,0,0,${truncateToDots(designVal, Math.round(innerW * 0.55), 9)}`);
          }
        } else if (isSizeStyle) {
          const sizeStr = cfg.size ? `SIZE: ${cfg.size.toUpperCase()}` : "";
          const designStr = cfg.design ? `DESIGN: ${cfg.design.toUpperCase()}` : "";
          const colorStr = cfg.color ? `C: ${cfg.color.toUpperCase()}` : "";
          if (sizeStr) lines.push(`AA,${originX + padX},32,1,1,0,0,${truncateToDots(sizeStr, Math.round(innerW * 0.36), 9)}`);
          if (designStr) {
            const dt = truncateToDots(designStr, Math.round(innerW * 0.4), 9);
            lines.push(`AA,${getCenteredTextX(originX, slotDotsW, padX, dt, 9)},32,1,1,0,0,${dt}`);
          }
          if (colorStr) {
            const ct = truncateToDots(colorStr, Math.round(innerW * 0.24), 9);
            lines.push(`AA,${originX + slotDotsW - padX - ct.length * 9},32,1,1,0,0,${ct}`);
          }
        }

        const priceSectionTop = isDefaultStyle ? slotDotsH - 38 : slotDotsH - 60;
        const barZoneTop = isDefaultStyle ? 64 : isSizeStyle ? 50 : 34;
        const availBarH = Math.max(24, priceSectionTop - barZoneTop - 28);
        const barH = Math.min(Math.round(cfg.barcodeHeightPx * 1.35), availBarH);
        const barY = barZoneTop + Math.max(0, Math.floor((priceSectionTop - barZoneTop - (barH + 22)) / 2));

        const ezplBarType = cfg.symbology === "code39" ? "BA" : "BQ";
        const cleanCode = sanitizeTsplText(cfg.barcode);
        const barModules = estimatePrinterBarcodeModules(cleanCode, cfg.symbology);
        const narrow = Math.max(1, Math.min(4, Math.floor((innerW * 0.85) / barModules)));
        const wide = Math.max(2, narrow * 2);
        const barX = originX + Math.max(padX, Math.floor((slotDotsW - barModules * narrow) / 2));
        lines.push(`${ezplBarType},${barX},${barY},${narrow},${wide},${barH},0,1,${cleanCode}`);

        if (isDefaultStyle) {
          const mrpDisplay = formatOfferPriceNumber(cfg.mrpPrice > 0 ? cfg.mrpPrice : cfg.salePrice);
          const startX = getCenteredTextX(originX, slotDotsW, padX, `MRP:  ${mrpDisplay}`, 14);
          lines.push(`AB,${startX},${priceSectionTop + 4},1,1,0,0,MRP:`);
          lines.push(`AC,${startX + 64},${priceSectionTop},1,1,0,0,${mrpDisplay}`);
          continue;
        }

        const mrpStr = formatOfferPriceNumber(cfg.mrpPrice);
        const saleStr = formatOfferPriceNumber(cfg.salePrice);
        const boxW = Math.max(66, mrpStr.length * 13 + 20);
        const boxH = 24;
        const boxX1 = originX + slotDotsW - padX - boxW - 14;
        const boxY1 = priceSectionTop;
        const boxX2 = boxX1 + boxW;
        const boxY2 = boxY1 + boxH;

        lines.push(`AB,${Math.max(originX + padX, boxX1 - 54)},${boxY1 + 2},1,1,0,0,MRP:`);
        lines.push(`R,${boxX1},${boxY1},${boxX2},${boxY2},2,2`);
        lines.push(`AB,${boxX1 + Math.max(4, Math.floor((boxW - mrpStr.length * 12) / 2))},${boxY1 + 2},1,1,0,0,${mrpStr}`);
        lines.push(`Lo,${boxX1},${boxY1 + Math.floor(boxH / 2)},${boxX2},${boxY1 + Math.floor(boxH / 2) + 2}`);

        const offerY = boxY2 + 6;
        const offerLabel = isSizeStyle ? "OFFER PRICE" : "OFFER PRICE:";
        lines.push(`AB,${Math.max(originX + padX, boxX1 - 150)},${offerY + 4},1,1,0,0,${offerLabel}`);
        lines.push(`AC,${boxX1 + Math.max(2, Math.floor((boxW - saleStr.length * 15) / 2))},${offerY},1,1,0,0,${saleStr}`);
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

      // BQ = Code 128 Auto, BA = Code 39 Standard
      const ezplBarType = cfg.symbology === "code39" ? "BA" : "BQ";
      const cleanCode = sanitizeTsplText(cfg.barcode);
      const barModules = estimatePrinterBarcodeModules(cleanCode, cfg.symbology);
      const targetMaxBarW = Math.floor(innerW * 0.88);
      const narrow = Math.max(1, Math.min(4, Math.floor(targetMaxBarW / barModules)));
      const wide = Math.max(2, narrow * 2);
      const estBarW = barModules * narrow;
      const barX = originX + Math.max(padX, Math.floor((slotDotsW - estBarW) / 2));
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
 * rendered in the exact selected layout (Default Layout, Size Layout, Offer Layout, or Custom).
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

  const labelsHtml = configs
    .map((cfg) => {
      const styleMode = cfg.templateStyle || "standard";
      const barH = Math.max(22, Math.min(48, Math.round(cfg.barcodeHeightPx * 0.85)));
      const svgMarkup = buildBarcodeSvgMarkup(cfg.barcode || "11508695", {
        symbology: cfg.symbology,
        height: styleMode === "offer" ? Math.min(46, barH + 4) : barH,
        color: "#09090b",
      });

      if (styleMode === "default" || styleMode === "size" || styleMode === "offer") {
        const isDefault = styleMode === "default";
        const isSize = styleMode === "size";
        const initials = escapePrintHtml(getStoreInitials(cfg.businessName));
        const itemTitle = escapePrintHtml((cfg.productTitle || "").toUpperCase());
        const sizeVal = escapePrintHtml((cfg.size || "").toUpperCase());
        const colorVal = escapePrintHtml((cfg.color || "").toUpperCase());
        const designVal = escapePrintHtml((cfg.design || "").toUpperCase());
        const mrpDisplay = formatOfferPriceNumber(
          isDefault ? (cfg.mrpPrice > 0 ? cfg.mrpPrice : cfg.salePrice) : cfg.mrpPrice
        );
        const saleDisplay = formatOfferPriceNumber(cfg.salePrice);

        return `
          <div class="sticker preset">
            <div class="row1">
              <span class="item">ITEM: ${itemTitle}</span>
              <span class="mc">${initials}</span>
            </div>
            ${
              isDefault
                ? `<div class="def-meta">
                    <div class="def-row">
                      <span class="def-pair">${sizeVal ? `<span class="lbl">SIZE:</span><span>${sizeVal}</span>` : ""}</span>
                      <span class="def-pair">${colorVal ? `<span class="lbl-col">COLOUR:</span><span>${colorVal}</span>` : ""}</span>
                    </div>
                    ${designVal ? `<div class="def-pair"><span class="lbl">DESIGN:</span><span>${designVal}</span></div>` : ""}
                  </div>`
                : isSize
                ? `<div class="size-meta">
                    <span class="s-l">${sizeVal ? `SIZE: ${sizeVal}` : ""}</span>
                    <span class="s-c">${designVal ? `DESIGN: ${designVal}` : ""}</span>
                    <span class="s-r">${colorVal ? `C: ${colorVal}` : ""}</span>
                  </div>`
                : ""
            }
            <div class="bars">${svgMarkup}</div>
            ${
              cfg.showBarcodeDigits !== false
                ? `<div class="digits">${escapePrintHtml(cfg.barcode)}</div>`
                : ""
            }
            ${
              isDefault
                ? `<div class="def-price"><span class="mrp-lbl">MRP:</span><span class="def-val">${escapePrintHtml(mrpDisplay)}</span></div>`
                : `<div class="offer-price-block">
                    <div class="mrp-line">
                      <span class="mrp-lbl">MRP:</span>
                      <span class="mrp-box">
                        <span>${escapePrintHtml(mrpDisplay)}</span>
                        <svg viewBox="0 0 100 100" preserveAspectRatio="none" class="slash">
                          <line x1="0" y1="0" x2="100" y2="100" stroke="#09090b" stroke-width="6" />
                        </svg>
                      </span>
                    </div>
                    <div class="offer-line">
                      <span class="offer-lbl">${isSize ? "OFFER PRICE" : "OFFER PRICE:"}</span>
                      <span class="offer-val">${escapePrintHtml(saleDisplay)}</span>
                    </div>
                  </div>`
            }
          </div>
        `;
      }

      // Standard / Custom Layout
      const subLine = getSubDetailLine(cfg);
      const showMrpLine = cfg.showMrp && cfg.mrpPrice > 0 && cfg.mrpPrice >= cfg.salePrice;
      return `
        <div class="sticker standard">
          ${cfg.showBusinessName && cfg.businessName ? `<div class="std-biz">${escapePrintHtml(cfg.businessName.toUpperCase())}</div>` : ""}
          ${cfg.showProductName && cfg.productTitle ? `<div class="std-title">${escapePrintHtml(cfg.productTitle)}</div>` : ""}
          ${subLine ? `<div class="std-sub">${escapePrintHtml(subLine)}</div>` : ""}
          <div class="bars">${svgMarkup}</div>
          ${cfg.showBarcodeDigits ? `<div class="digits">${escapePrintHtml(cfg.barcode)}</div>` : ""}
          <div class="std-foot">
            ${cfg.showShortCode && cfg.shortcode ? `<span>SC:${escapePrintHtml(cfg.shortcode)}</span>` : ""}
            ${showMrpLine ? `<span class="strike">MRP ₹${cfg.mrpPrice.toFixed(0)}</span>` : ""}
            ${cfg.showDiscount && (cfg.discountRupees ?? 0) > 0 ? `<span>Save ₹${Number(cfg.discountRupees).toFixed(0)}</span>` : ""}
            ${cfg.showSalePrice ? `<span class="bold">₹${cfg.salePrice.toFixed(2)}</span>` : ""}
          </div>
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
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      color: #09090b;
      background: #ffffff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .sticker {
      width: ${labelW}mm;
      height: ${labelH}mm;
      padding: 1.5mm 2.2mm;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      overflow: hidden;
      page-break-after: always;
      break-after: page;
    }
    .sticker:last-child {
      page-break-after: auto;
      break-after: auto;
    }
    .row1 {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 7.5pt;
      font-weight: 800;
      line-height: 1.1;
    }
    .row1 .item {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      padding-right: 2mm;
    }
    .row1 .mc { flex-shrink: 0; }
    .def-meta {
      font-size: 6pt;
      font-weight: 700;
      line-height: 1.15;
    }
    .def-row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 1.5mm;
    }
    .def-pair { display: flex; gap: 1.5mm; white-space: nowrap; overflow: hidden; }
    .def-pair .lbl { min-width: 8mm; }
    .def-pair .lbl-col { min-width: 9mm; }
    .size-meta {
      display: grid;
      grid-template-columns: 1.1fr 1.1fr 0.7fr;
      font-size: 5.8pt;
      font-weight: 700;
      line-height: 1.1;
    }
    .size-meta .s-l { text-align: left; white-space: nowrap; overflow: hidden; }
    .size-meta .s-c { text-align: center; white-space: nowrap; overflow: hidden; }
    .size-meta .s-r { text-align: right; white-space: nowrap; overflow: hidden; }
    .bars { padding: 0 2mm; margin-top: 0.6mm; }
    .digits {
      text-align: center;
      font-size: 7.5pt;
      font-weight: 800;
      letter-spacing: 0.12em;
      line-height: 1.05;
    }
    .def-price {
      display: flex;
      justify-content: center;
      align-items: baseline;
      gap: 2.5mm;
      line-height: 1;
    }
    .mrp-lbl { font-size: 7pt; font-weight: 800; }
    .def-val { font-size: 11pt; font-weight: 900; }
    .offer-price-block {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      padding-right: 2mm;
    }
    .mrp-line { display: flex; align-items: center; gap: 1.5mm; }
    .mrp-box {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 11mm;
      height: 3.8mm;
      padding: 0 1.2mm;
      border: 0.35mm solid #09090b;
      font-size: 7pt;
      font-weight: 800;
      line-height: 1;
    }
    .mrp-box .slash {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
    }
    .offer-line { display: flex; align-items: baseline; gap: 2mm; margin-top: 0.4mm; line-height: 1; }
    .offer-lbl { font-size: 7pt; font-weight: 800; }
    .offer-val { font-size: 10pt; font-weight: 900; min-width: 11mm; text-align: center; }
    .standard { align-items: center; text-align: center; justify-content: center; gap: 0.4mm; }
    .std-biz { font-size: 6.5pt; font-weight: 800; }
    .std-title { font-size: 7.5pt; font-weight: 700; }
    .std-sub { font-size: 6pt; color: #3f3f46; }
    .std-foot { display: flex; gap: 1.8mm; font-size: 6.5pt; font-family: monospace; justify-content: center; }
    .std-foot .strike { text-decoration: line-through; color: #71717a; }
    .std-foot .bold { font-weight: 800; }
  </style>
</head>
<body>
  ${labelsHtml}
  <script>
    window.onload = function() {
      window.focus();
      window.print();
    };
  </script>
</body>
</html>`;

  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
  return true;
}
