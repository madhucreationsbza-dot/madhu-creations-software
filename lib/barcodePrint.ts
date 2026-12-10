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
  xOffsetMm?: number;
  yOffsetMm?: number;
  columns: number;
  copies: number;
  barcodeHeightPx: number;
}

const DOTS_PER_MM = 8; // 203 DPI GoDEX G500 / thermal standard (1 mm = 8 dots)

const mmToDots = (mm: number): number => Math.round(mm * DOTS_PER_MM);

function estimateThermalTextWidth(text: string, charDots: number): number {
  let width = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    width += ch === " " || ch === ":" || ch === "-" || ch === "." ? charDots * 0.65 : charDots;
  }
  return Math.round(width);
}

/**
 * Builds deterministic GoDEX G500 EZPL setup headers so speed, darkness,
 * label/gap dimensions, and printer offsets reset cleanly for single & batch jobs.
 */
function buildEzplJobSetup(params: {
  widthMm: number;
  heightMm: number;
  gapMm: number;
  copies: number;
  xOffsetMm?: number;
  rowYOffsetDots?: number;
}): string[] {
  const rawXShift = mmToDots(params.xOffsetMm || 0);
  const qRow = params.rowYOffsetDots ?? 0;
  const qRowCmd = qRow < 0 ? `~Q${qRow}` : qRow > 0 ? `~Q+${qRow}` : `~Q+0`;
  return [
    `^Q${params.heightMm},${params.gapMm}`,
    `^W${params.widthMm}`,
    `^H10`,
    `^P${params.copies}`,
    `^S2`,
    `^C1`,
    ...(rawXShift > 0 ? [`^R${rawXShift}`] : []),
    qRowCmd,
    `^O0`,
    `^D0`,
  ];
}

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
 * Computes barcode narrow-bar width & centered X for hardware native barcode
 * generators (Code 128 Auto / Code 39) so bars maximize sticker width safely
 * without clipping margins.
 */
function computePrinterBarcodeGeometry(
  cleanCode: string,
  symbology: BarcodeSymbology,
  originX: number,
  slotDotsW: number,
  padX: number,
  maxAllowedRatio = 0.94,
  maxNarrowCap = 3
): { narrow: number; wide: number; barX: number } {
  const innerW = Math.max(80, slotDotsW - padX * 2);
  const optModules = estimatePrinterBarcodeModules(cleanCode, symbology);

  const cap = Math.max(maxNarrowCap, slotDotsW >= 540 ? 4 : 3);
  const maxBarBudget = Math.floor(innerW * maxAllowedRatio);
  let narrow = 1;
  for (let candidate = cap; candidate >= 1; candidate--) {
    const estBarW = optModules * candidate;
    const minOuterMargins = Math.max(padX * 2, candidate * 16);
    if (estBarW <= maxBarBudget && slotDotsW - estBarW >= minOuterMargins) {
      narrow = candidate;
      break;
    }
  }

  const wide = Math.max(2, narrow * 2);
  const estBarW = optModules * narrow;
  const centeredX = originX + Math.floor((slotDotsW - estBarW) / 2);
  const maxAllowedX = Math.max(originX + padX, originX + slotDotsW - padX - estBarW);
  const barX = Math.max(originX + padX, Math.min(centeredX, maxAllowedX));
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

function getEzplRowBody(cfg: StickerPrintConfig, countInRow: number): string[] {
  const labelW = Math.max(20, Math.round(cfg.stickerWidthMm) || 50);
  const labelH = Math.max(15, Math.round(cfg.stickerHeightMm) || 25);
  const gap = Math.max(1, Math.min(15, Math.round(cfg.gapMm) || 2));
  const slotDotsW = mmToDots(labelW);
  const slotDotsH = mmToDots(labelH);
  const gapDots = mmToDots(gap);
  const rawXShift = mmToDots(cfg.xOffsetMm || 0);
  const xNegShift = rawXShift < 0 ? rawXShift : 0;
  const yShift = mmToDots(cfg.yOffsetMm || 0);
  const sxPos = (x: number) => Math.max(0, Math.round(x) + xNegShift);
  const syPos = (y: number) => Math.max(2, Math.round(y) + yShift);

  const lines: string[] = [`^L`];

  for (let c = 0; c < countInRow; c++) {
    const originX = c * (slotDotsW + gapDots);
    const padX = mmToDots(labelW >= 44 ? 3.5 : 2.5);
    const padTop = mmToDots(1.25);
    const padBottom = mmToDots(1.25);
    const innerW = Math.max(100, slotDotsW - padX * 2);

    if (isPresetStickerStyle(cfg.templateStyle)) {
      const isDefaultStyle = cfg.templateStyle === "default";
      const isSizeStyle = cfg.templateStyle === "size";
      const storeCode = getStoreInitials(cfg.businessName);
      const itemBase = `ITEM: ${sanitizeTsplText((cfg.productTitle || "").toUpperCase())}`;
      if (storeCode) {
        const abCharW = 10;
        const aaCharW = 8;
        const gapStr = "    ";
        const fitsAb =
          estimateThermalTextWidth(`${itemBase}${gapStr}${storeCode}`, abCharW) <= innerW;
        const hdrFont = fitsAb ? "AB" : "AA";
        const hdrCharW = fitsAb ? abCharW : aaCharW;
        const leftMaxW = Math.max(
          60,
          innerW - estimateThermalTextWidth(`${gapStr}${storeCode}`, hdrCharW)
        );
        const leftTxt = truncateToDots(itemBase, leftMaxW, hdrCharW);
        const fullHeader = `${leftTxt}${gapStr}${storeCode}`;
        const hdrEstW = estimateThermalTextWidth(fullHeader, hdrCharW);
        const hdrX = Math.max(
          originX + padX,
          originX + Math.floor((slotDotsW - hdrEstW) / 2) + 4
        );
        const hdrY = syPos(fitsAb ? padTop : padTop + 2);
        lines.push(`${hdrFont},${sxPos(hdrX)},${hdrY},1,1,0,0,${fullHeader}`);
      } else {
        const fitsAb = estimateThermalTextWidth(itemBase, 10) <= innerW;
        const hdrFont = fitsAb ? "AB" : "AA";
        const hdrCharW = fitsAb ? 10 : 8;
        const itemTxt = truncateToDots(itemBase, innerW, hdrCharW);
        const hdrEstW = estimateThermalTextWidth(itemTxt, hdrCharW);
        const itemX = Math.max(
          originX + padX,
          originX + Math.floor((slotDotsW - hdrEstW) / 2) + 4
        );
        lines.push(`${hdrFont},${sxPos(itemX)},${syPos(padTop)},1,1,0,0,${itemTxt}`);
      }

      if (isDefaultStyle) {
        const partsRow2 = [
          cfg.size ? `SIZE:${cfg.size.toUpperCase()}` : "",
          cfg.color ? `COLOR:${cfg.color.toUpperCase()}` : "",
        ].filter(Boolean);
        const partsRow3 = cfg.design ? `DESIGN:${cfg.design.toUpperCase()}` : "";
        if (partsRow2.length > 0) {
          const r2 = truncateToDots(partsRow2.join("  "), innerW, 9);
          lines.push(`AA,${sxPos(getCenteredTextX(originX, slotDotsW, padX, r2, 9))},${syPos(34)},1,1,0,0,${r2}`);
        }
        if (partsRow3) {
          const r3 = truncateToDots(partsRow3, innerW, 9);
          lines.push(`AA,${sxPos(getCenteredTextX(originX, slotDotsW, padX, r3, 9))},${syPos(49)},1,1,0,0,${r3}`);
        }
      } else if (isSizeStyle) {
        const sizeParts = [
          cfg.size ? `SIZE:${cfg.size.toUpperCase()}` : "",
          cfg.design ? `DESIGN:${cfg.design.toUpperCase()}` : "",
          cfg.color ? `C:${cfg.color.toUpperCase()}` : "",
        ].filter(Boolean);
        if (sizeParts.length > 0) {
          const row2 = truncateToDots(sizeParts.join("  "), innerW, 9);
          lines.push(`AA,${sxPos(getCenteredTextX(originX, slotDotsW, padX, row2, 9))},${syPos(35)},1,1,0,0,${row2}`);
        }
      }

      const digitsH = cfg.showBarcodeDigits !== false ? mmToDots(2.5) : 0;
      const minBarH = mmToDots(3);
      const boxH = slotDotsH <= 210 ? 32 : 36;
      const priceBlockH = Math.max(boxH, 32) + 4;
      const barZoneTop = isDefaultStyle ? mmToDots(7.75) : isSizeStyle ? mmToDots(6.25) : mmToDots(4);
      const minPriceTop = barZoneTop + minBarH + digitsH + mmToDots(0.75);
      const priceSectionTop = isDefaultStyle
        ? Math.max(minPriceTop, slotDotsH - padBottom - mmToDots(3.5))
        : Math.max(minPriceTop, slotDotsH - padBottom - priceBlockH);
      const availBarH = Math.max(minBarH, priceSectionTop - barZoneTop - digitsH - mmToDots(0.75));
      const targetBarDots = mmToDots(labelH <= 26 ? 7.5 : 9.25);
      const barH = Math.min(targetBarDots, availBarH);
      const barY = barZoneTop + Math.max(0, Math.floor((priceSectionTop - barZoneTop - (barH + digitsH)) / 2));

      const ezplBarType = cfg.symbology === "code39" ? "BA" : "BQ";
      const cleanCode = sanitizeTsplText(cfg.barcode);
      const { narrow, wide, barX } = computePrinterBarcodeGeometry(
        cleanCode,
        cfg.symbology,
        originX,
        slotDotsW,
        padX
      );
      lines.push(`${ezplBarType},${sxPos(barX)},${syPos(barY)},${narrow},${wide},${barH},0,0,${cleanCode}`);
      if (cfg.showBarcodeDigits !== false) {
        const digitX = getCenteredTextX(originX, slotDotsW, padX, cleanCode, 10);
        lines.push(`AB,${sxPos(digitX)},${syPos(barY + barH + 3)},1,1,0,0,${cleanCode}`);
      }

      if (isDefaultStyle) {
        const mrpDisplay = formatOfferPriceNumber(cfg.mrpPrice > 0 ? cfg.mrpPrice : cfg.salePrice);
        const startX = getCenteredTextX(originX, slotDotsW, padX, `MRP:  ${mrpDisplay}`, 12);
        lines.push(`AB,${sxPos(startX)},${syPos(priceSectionTop + 4)},1,1,0,0,MRP:`);
        lines.push(`AC,${sxPos(startX + 54)},${syPos(priceSectionTop)},1,1,0,0,${mrpDisplay}`);
        continue;
      }

      const mrpStr = formatOfferPriceNumber(cfg.mrpPrice);
      const saleStr = formatOfferPriceNumber(cfg.salePrice);
      const offerLabel = "OFFER PRICE";
      let gap1 = 10;
      let gap2 = 12;
      let lblFont = "AB";
      let lblW = estimateThermalTextWidth(offerLabel, 10);
      let mrpFont = "AD";
      let mrpCharW = 17;
      let boxW = Math.max(84, mrpStr.length * mrpCharW + 22);
      let saleFont = "AD";
      let saleCharW = 18;
      let saleW = saleStr.length * saleCharW;
      let totalRowW = lblW + gap1 + boxW + gap2 + saleW;
      if (totalRowW > innerW) {
        mrpFont = "AC";
        mrpCharW = 13;
        boxW = Math.max(76, mrpStr.length * mrpCharW + 22);
        totalRowW = lblW + gap1 + boxW + gap2 + saleW;
      }
      if (totalRowW > innerW) {
        saleFont = "AC";
        saleCharW = 13;
        saleW = saleStr.length * saleCharW;
        gap1 = 8;
        gap2 = 8;
        totalRowW = lblW + gap1 + boxW + gap2 + saleW;
      }
      if (totalRowW > innerW) {
        lblFont = "AA";
        lblW = estimateThermalTextWidth(offerLabel, 8);
        gap1 = 6;
        gap2 = 6;
        totalRowW = lblW + gap1 + boxW + gap2 + saleW;
      }

      const rowLeftX = originX + Math.max(padX, Math.floor((slotDotsW - totalRowW) / 2));
      const lblY = priceSectionTop + Math.max(2, Math.floor((priceBlockH - (lblFont === "AA" ? 14 : 18)) / 2));
      const boxX1 = rowLeftX + lblW + gap1;
      const boxY1 = priceSectionTop + Math.max(0, Math.floor((priceBlockH - boxH) / 2));
      const boxX2 = boxX1 + boxW;
      const boxY2 = boxY1 + boxH;
      const saleX = boxX2 + gap2;
      const saleY = priceSectionTop + Math.max(0, Math.floor((priceBlockH - (saleFont === "AD" ? 30 : 22)) / 2));

      lines.push(`${lblFont},${sxPos(rowLeftX)},${syPos(lblY)},1,1,0,0,${offerLabel}`);
      lines.push(`Lo,${sxPos(boxX1)},${syPos(boxY1)},${sxPos(boxX2)},${syPos(boxY1 + 2)}`);
      lines.push(`Lo,${sxPos(boxX1)},${syPos(boxY2 - 2)},${sxPos(boxX2)},${syPos(boxY2)}`);
      lines.push(`Lo,${sxPos(boxX1)},${syPos(boxY1)},${sxPos(boxX1 + 2)},${syPos(boxY2)}`);
      lines.push(`Lo,${sxPos(boxX2 - 2)},${syPos(boxY1)},${sxPos(boxX2)},${syPos(boxY2)}`);
      const mrpTextW = mrpStr.length * mrpCharW;
      const mrpTextX = boxX1 + Math.max(4, Math.floor((boxW - mrpTextW) / 2));
      const mrpTextY = boxY1 + Math.max(1, Math.floor((boxH - (mrpFont === "AD" ? 30 : 22)) / 2));
      lines.push(`${mrpFont},${sxPos(mrpTextX)},${syPos(mrpTextY)},1,1,0,0,${mrpStr}`);
      const diagSteps = Math.max(16, Math.floor(boxW / 3));
      const segW = Math.max(2, Math.ceil((boxX2 - boxX1 - 4) / diagSteps) + 1);
      for (let s = 0; s < diagSteps; s++) {
        const px = boxX1 + 2 + Math.floor(((boxW - 4) * s) / diagSteps);
        const py = boxY1 + 2 + Math.floor(((boxH - 4) * s) / diagSteps);
        lines.push(`Lo,${sxPos(px)},${syPos(py)},${sxPos(px + segW)},${syPos(py + 2)}`);
      }
      lines.push(`${saleFont},${sxPos(saleX)},${syPos(saleY)},1,1,0,0,${saleStr}`);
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
      lines.push(`${font},${sxPos(x)},${syPos(curY)},1,1,0,0,${txt}`);
      curY += step;
    }

    if (cfg.showProductName && cfg.productTitle) {
      const cleanTitle = sanitizeTsplText(cfg.productTitle);
      const fitsAc = cleanTitle.length * 14.5 <= innerW;
      const font = fitsAc ? "AC" : "AB";
      const charW = fitsAc ? 14.5 : 12;
      const step = fitsAc ? 26 : 21;
      const txt = truncateToDots(cleanTitle, innerW, charW);
      const x = getCenteredTextX(originX, slotDotsW, padX, txt, charW);
      lines.push(`${font},${sxPos(x)},${syPos(curY)},1,1,0,0,${txt}`);
      curY += step;
    }

    const subLine = getSubDetailLine(cfg);
    if (subLine) {
      const txt = truncateToDots(subLine, innerW, 9);
      const x = getCenteredTextX(originX, slotDotsW, padX, txt, 9);
      lines.push(`AA,${sxPos(x)},${syPos(curY)},1,1,0,0,${txt}`);
      curY += 16;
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
    const barZoneTop = curY + mmToDots(0.5);
    const barZoneBottom = hasFooterMeta ? footerY - mmToDots(0.75) : slotDotsH - padBottom;
    const digitReserve = cfg.showBarcodeDigits ? mmToDots(3) : 2;
    const availBarH = Math.max(mmToDots(2.75), barZoneBottom - barZoneTop - digitReserve);
    const barH = Math.min(mmToDots(labelH <= 26 ? 6.5 : 8.5), availBarH);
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
      `${ezplBarType},${sxPos(barX)},${syPos(barY)},${narrow},${wide},${barH},0,${readableFlag},${cleanCode}`
    );

    if (hasFooterMeta && footerText) {
      const fx = getCenteredTextX(originX, slotDotsW, padX, footerText, footerCharW);
      lines.push(`${footerFont},${sxPos(fx)},${syPos(footerY)},1,1,0,0,${footerText}`);
    }
  }

  lines.push(`E`);
  return lines;
}

function getTsplNativeRowLines(cfg: StickerPrintConfig, countInRow: number, copyCount: number): string[] {
  const labelW = Math.max(20, Math.round(cfg.stickerWidthMm) || 50);
  const labelH = Math.max(15, Math.round(cfg.stickerHeightMm) || 25);
  const gap = Math.max(1, Math.min(15, Math.round(cfg.gapMm) || 2));
  const slotDotsW = labelW * DOTS_PER_MM;
  const slotDotsH = labelH * DOTS_PER_MM;
  const gapDots = gap * DOTS_PER_MM;
  const xShift = Math.round((cfg.xOffsetMm || 0) * DOTS_PER_MM);
  const yShift = Math.round((cfg.yOffsetMm || 0) * DOTS_PER_MM);
  const tx = (x: number) => Math.max(0, Math.round(x) + xShift);
  const ty = (y: number) => Math.max(2, Math.round(y) + yShift);

  const cmdLines: string[] = [`CLS`];

  for (let c = 0; c < countInRow; c++) {
    const originX = c * (slotDotsW + gapDots);
    const padX = 28;
    const padTop = 12;
    const padBottom = 12;
    const innerW = Math.max(100, slotDotsW - padX * 2);

    if (isPresetStickerStyle(cfg.templateStyle)) {
      const isDefaultStyle = cfg.templateStyle === "default";
      const isSizeStyle = cfg.templateStyle === "size";
      const storeCode = getStoreInitials(cfg.businessName);
      const itemBase = `ITEM: ${(cfg.productTitle || "").toUpperCase()}`;
      if (storeCode) {
        const storeGapDots = 26;
        const storeW = Math.round(storeCode.length * 12.5);
        const leftMaxW = Math.max(60, innerW - storeW - storeGapDots);
        const leftTxt = truncateToDots(itemBase, leftMaxW, 12.5);
        const leftW = Math.round(leftTxt.length * 12.5);
        const totalHdrW = leftW + storeGapDots + storeW;
        const startX = Math.max(originX + padX, originX + Math.floor((slotDotsW - totalHdrW) / 2));
        cmdLines.push(`TEXT ${tx(startX)},${ty(padTop)},"2",0,1,1,"${leftTxt}"`);
        cmdLines.push(`TEXT ${tx(startX + leftW + storeGapDots)},${ty(padTop)},"2",0,1,1,"${storeCode}"`);
      } else {
        const itemTxt = truncateToDots(itemBase, innerW, 12.5);
        const itemX = getCenteredTextX(originX, slotDotsW, padX, itemTxt, 12.5);
        cmdLines.push(`TEXT ${tx(itemX)},${ty(padTop)},"2",0,1,1,"${itemTxt}"`);
      }

      if (isDefaultStyle) {
        const partsRow2 = [
          cfg.size ? `SIZE:${cfg.size.toUpperCase()}` : "",
          cfg.color ? `COLOR:${cfg.color.toUpperCase()}` : "",
        ].filter(Boolean);
        const partsRow3 = cfg.design ? `DESIGN:${cfg.design.toUpperCase()}` : "";
        if (partsRow2.length > 0) {
          const r2 = truncateToDots(partsRow2.join("  "), innerW, 9);
          cmdLines.push(`TEXT ${tx(getCenteredTextX(originX, slotDotsW, padX, r2, 9))},${ty(34)},"1",0,1,1,"${r2}"`);
        }
        if (partsRow3) {
          const r3 = truncateToDots(partsRow3, innerW, 9);
          cmdLines.push(`TEXT ${tx(getCenteredTextX(originX, slotDotsW, padX, r3, 9))},${ty(49)},"1",0,1,1,"${r3}"`);
        }
      } else if (isSizeStyle) {
        const sizeParts = [
          cfg.size ? `SIZE:${cfg.size.toUpperCase()}` : "",
          cfg.design ? `DESIGN:${cfg.design.toUpperCase()}` : "",
          cfg.color ? `C:${cfg.color.toUpperCase()}` : "",
        ].filter(Boolean);
        if (sizeParts.length > 0) {
          const row2 = truncateToDots(sizeParts.join("  "), innerW, 9);
          cmdLines.push(`TEXT ${tx(getCenteredTextX(originX, slotDotsW, padX, row2, 9))},${ty(35)},"1",0,1,1,"${row2}"`);
        }
      }

      const digitsH = 20;
      const minBarH = mmToDots(3);
      const boxH = slotDotsH <= 210 ? 32 : 36;
      const priceBlockH = Math.max(boxH, 32) + 4;
      const barZoneTop = isDefaultStyle ? mmToDots(7.75) : isSizeStyle ? mmToDots(6.25) : mmToDots(4);
      const minPriceTop = barZoneTop + minBarH + digitsH + 6;
      const priceSectionTop = isDefaultStyle
        ? Math.max(minPriceTop, slotDotsH - padBottom - mmToDots(3.5))
        : Math.max(minPriceTop, slotDotsH - padBottom - priceBlockH);
      const availBarH = Math.max(minBarH, priceSectionTop - barZoneTop - digitsH - 6);
      const barH = Math.min(mmToDots(labelH <= 26 ? 7.5 : 9.25), availBarH);
      const barY = barZoneTop + Math.max(0, Math.floor((priceSectionTop - barZoneTop - (barH + digitsH)) / 2));

      const tsplType = cfg.symbology === "code39" ? "39" : "128";
      const cleanCode = sanitizeTsplText(cfg.barcode);
      const { narrow, wide, barX } = computePrinterBarcodeGeometry(
        cleanCode,
        cfg.symbology,
        originX,
        slotDotsW,
        padX,
        0.94
      );

      cmdLines.push(`BARCODE ${tx(barX)},${ty(barY)},"${tsplType}",${barH},2,0,${narrow},${wide},"${cleanCode}"`);

      const mrpDisplay = formatOfferPriceNumber(cfg.mrpPrice > 0 ? cfg.mrpPrice : cfg.salePrice);
      if (isDefaultStyle) {
        const lineStr = `MRP:  ${mrpDisplay}`;
        const startX = getCenteredTextX(originX, slotDotsW, padX, lineStr, 14);
        cmdLines.push(`TEXT ${tx(startX)},${ty(priceSectionTop + 4)},"2",0,1,1,"MRP:"`);
        cmdLines.push(`TEXT ${tx(startX + 64)},${ty(priceSectionTop)},"3",0,1,1,"${mrpDisplay}"`);
        continue;
      }

      const mrpStr = formatOfferPriceNumber(cfg.mrpPrice);
      const saleStr = formatOfferPriceNumber(cfg.salePrice);
      const offerLabel = "OFFER PRICE";
      let gap1 = 10;
      let gap2 = 12;
      let lblFont = "2";
      let lblW = offerLabel.length * 12;
      let mrpFontId = "4";
      let mrpCharW = 20;
      let boxW = Math.max(84, mrpStr.length * mrpCharW + 22);
      let saleFontId = "4";
      let saleCharW = 22;
      let saleW = saleStr.length * saleCharW;
      let totalRowW = lblW + gap1 + boxW + gap2 + saleW;
      if (totalRowW > innerW) {
        mrpFontId = "3";
        mrpCharW = 16;
        boxW = Math.max(76, mrpStr.length * mrpCharW + 22);
        totalRowW = lblW + gap1 + boxW + gap2 + saleW;
      }
      if (totalRowW > innerW) {
        saleFontId = "3";
        saleCharW = 16;
        saleW = saleStr.length * saleCharW;
        gap1 = 8;
        gap2 = 8;
        totalRowW = lblW + gap1 + boxW + gap2 + saleW;
      }
      if (totalRowW > innerW) {
        lblFont = "1";
        lblW = Math.round(offerLabel.length * 8.5);
        gap1 = 6;
        gap2 = 6;
        totalRowW = lblW + gap1 + boxW + gap2 + saleW;
      }

      const rowLeftX = originX + Math.max(padX, Math.floor((slotDotsW - totalRowW) / 2));
      const lblY = priceSectionTop + Math.max(2, Math.floor((priceBlockH - (lblFont === "1" ? 14 : 18)) / 2));
      const boxX1 = rowLeftX + lblW + gap1;
      const boxY1 = priceSectionTop + Math.max(0, Math.floor((priceBlockH - boxH) / 2));
      const boxX2 = boxX1 + boxW;
      const boxY2 = boxY1 + boxH;
      const saleX = boxX2 + gap2;
      const saleY = priceSectionTop + Math.max(0, Math.floor((priceBlockH - (saleFontId === "4" ? 30 : 22)) / 2));

      cmdLines.push(`TEXT ${tx(rowLeftX)},${ty(lblY)},"${lblFont}",0,1,1,"${offerLabel}"`);
      cmdLines.push(`BOX ${tx(boxX1)},${ty(boxY1)},${tx(boxX2)},${ty(boxY2)},2`);
      const mrpTextW = mrpStr.length * mrpCharW;
      const mrpTextX = boxX1 + Math.max(4, Math.floor((boxW - mrpTextW) / 2));
      const mrpTextY = boxY1 + Math.max(1, Math.floor((boxH - (mrpFontId === "4" ? 30 : 22)) / 2));
      cmdLines.push(`TEXT ${tx(mrpTextX)},${ty(mrpTextY)},"${mrpFontId}",0,1,1,"${mrpStr}"`);
      const diagSteps = Math.max(16, Math.floor(boxW / 3));
      const segW = Math.max(2, Math.ceil((boxX2 - boxX1 - 4) / diagSteps) + 1);
      for (let s = 0; s < diagSteps; s++) {
        const px = boxX1 + 2 + Math.floor(((boxW - 4) * s) / diagSteps);
        const py = boxY1 + 2 + Math.floor(((boxH - 4) * s) / diagSteps);
        cmdLines.push(`BAR ${tx(px)},${ty(py)},${segW},2`);
      }
      cmdLines.push(`TEXT ${tx(saleX)},${ty(saleY)},"${saleFontId}",0,1,1,"${saleStr}"`);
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
    const availableBarH = Math.max(22, barZoneBottom - barZoneTop - digitReserve);
    const barH = Math.min(Math.round(cfg.barcodeHeightPx * 1.3), availableBarH);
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
  return cmdLines;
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
  const fullRows = Math.floor(copies / cols);
  const remainder = copies % cols;

  const bytes: number[] = [];
  const headerLines = [
    `SIZE ${totalRollWidthMm} mm,${labelH} mm`,
    `GAP ${gap} mm,0 mm`,
    `DENSITY 8`,
    `DIRECTION 1`,
  ];
  pushAscii(bytes, headerLines.join("\r\n") + "\r\n");

  if (fullRows > 0) {
    pushAscii(bytes, getTsplNativeRowLines(cfg, cols, fullRows).join("\r\n") + "\r\n");
  }
  if (remainder > 0) {
    pushAscii(bytes, getTsplNativeRowLines(cfg, remainder, 1).join("\r\n") + "\r\n");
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
    // Generous uniform around-padding on all 4 sides so rounded stickers never clip edges
    const padX = Math.max(18, Math.round(22 * scale));
    const padY = Math.max(7, Math.round(8 * scale));
    const innerW = Math.max(60, slotW - padX * 2);
    const centerX = ox + Math.round(slotW / 2);

    if (cfg.showCutBorder) {
      ctx.save();
      ctx.strokeStyle = "#000000";
      ctx.lineWidth = Math.max(1, Math.round(1.2 * scale));
      ctx.setLineDash([Math.round(4 * scale), Math.round(4 * scale)]);
      ctx.strokeRect(ox + padX * 0.45, padY * 0.45, slotW - padX * 0.9, canvasH - padY * 0.9);
      ctx.restore();
    }

    if (isPresetStickerStyle(cfg.templateStyle)) {
      const isDefaultStyle = cfg.templateStyle === "default";
      const isSizeStyle = cfg.templateStyle === "size";
      const compactV = labelH <= 26 ? 0.88 : 0.98;
      const storeCode = getStoreInitials(cfg.businessName);
      const topFs = Math.max(19, Math.round(25 * compactV * scale));
      const subFs = Math.max(13, Math.round(17 * compactV * scale));
      const digitsFs = Math.max(16, Math.round(21 * compactV * scale));
      const mrpFs = Math.max(16, Math.round(20.5 * compactV * scale));
      const boxPriceFs = Math.max(23, Math.round(29 * compactV * scale));
      const offerLabelFs = topFs;
      const offerPriceFs = Math.max(27, Math.round(35 * compactV * scale));

      const topY = padY;
      ctx.fillStyle = "#000000";
      ctx.textBaseline = "top";
      ctx.textAlign = "center";

      // Row 1: Center-aligned ITEM: NAME + clear space + STORE CODE within uniform padding
      ctx.font = `800 ${topFs}px sans-serif`;
      const itemPrefix = `ITEM: ${(cfg.productTitle || "").toUpperCase()}`;
      if (storeCode) {
        const storeGap = Math.round(16 * scale);
        const storeW = ctx.measureText(storeCode).width;
        const maxLeftW = Math.max(40, innerW - storeW - storeGap);
        const leftTxt = truncateCanvasText(ctx, itemPrefix, maxLeftW);
        const leftW = ctx.measureText(leftTxt).width;
        const totalHdrW = leftW + storeGap + storeW;
        const hdrStartX = Math.max(ox + padX, Math.round(centerX - totalHdrW / 2));
        ctx.textAlign = "left";
        ctx.fillText(leftTxt, hdrStartX, topY);
        ctx.fillText(storeCode, Math.round(hdrStartX + leftW + storeGap), topY);
        ctx.textAlign = "center";
      } else {
        ctx.fillText(truncateCanvasText(ctx, itemPrefix, innerW), centerX, topY);
      }

      // Middle header rows center-aligned depending on static template
      let barZoneTop = topY + topFs + Math.round(5 * compactV * scale);
      if (isDefaultStyle) {
        const row2Y = topY + topFs + Math.round(4 * compactV * scale);
        const row3Y = row2Y + subFs + Math.round(3 * compactV * scale);
        ctx.font = `700 ${subFs}px sans-serif`;
        ctx.textAlign = "center";
        const row2Parts = [
          cfg.size ? `SIZE: ${cfg.size.toUpperCase()}` : "",
          cfg.color ? `COLOUR: ${cfg.color.toUpperCase()}` : "",
        ].filter(Boolean);
        if (row2Parts.length > 0) {
          ctx.fillText(truncateCanvasText(ctx, row2Parts.join("  •  "), innerW), centerX, row2Y);
        }
        if (cfg.design) {
          ctx.fillText(truncateCanvasText(ctx, `DESIGN: ${cfg.design.toUpperCase()}`, innerW), centerX, row3Y);
        }
        barZoneTop = row3Y + subFs + Math.round(5 * compactV * scale);
      } else if (isSizeStyle) {
        const row2Y = topY + topFs + Math.round(4 * compactV * scale);
        const sizeParts = [
          cfg.size ? `SIZE: ${cfg.size.toUpperCase()}` : "",
          cfg.design ? `DESIGN: ${cfg.design.toUpperCase()}` : "",
          cfg.color ? `C: ${cfg.color.toUpperCase()}` : "",
        ].filter(Boolean);
        ctx.font = `700 ${subFs}px sans-serif`;
        ctx.textAlign = "center";
        if (sizeParts.length > 0) {
          ctx.fillText(truncateCanvasText(ctx, sizeParts.join("  •  "), innerW), centerX, row2Y);
        }
        barZoneTop = row2Y + subFs + Math.round(5 * compactV * scale);
      }

      // Reserve bottom price zone: single horizontal line for OFFER PRICE | [MRP Box] | Sale Price
      const boxH = boxPriceFs + Math.round(7 * compactV * scale);
      const defaultPriceFs = Math.max(24, Math.round(31 * compactV * scale));
      const bottomZoneH = isDefaultStyle
        ? defaultPriceFs + Math.round(3 * scale)
        : Math.max(boxH, offerPriceFs) + Math.round(2 * scale);
      const bottomZoneTop = canvasH - padY - bottomZoneH;

      const digitsH = cfg.showBarcodeDigits ? digitsFs + Math.round(3 * compactV * scale) : 0;
      const availBarH = Math.max(20, bottomZoneTop - barZoneTop - digitsH - Math.round(4 * scale));
      const barH = Math.min(Math.round(62 * compactV * scale), availBarH);
      const barBlockH = barH + digitsH;
      const barY = barZoneTop + Math.max(0, Math.floor((bottomZoneTop - barZoneTop - barBlockH) / 2));

      const firstBar = encoded.bars[0];
      const lastBar = encoded.bars[encoded.bars.length - 1];
      const barsStart = firstBar ? firstBar.x : 0;
      const barSpan = Math.max(1, lastBar ? lastBar.x + lastBar.w - barsStart : encoded.totalWidth);
      const maxBarW = Math.floor(innerW * 0.9);
      const unitScale =
        scale <= 1.25 && maxBarW >= barSpan
          ? Math.max(1, Math.floor(maxBarW / barSpan))
          : maxBarW / barSpan;
      const barTotalPx = Math.round(barSpan * unitScale);
      const startBarX = ox + Math.round((slotW - barTotalPx) / 2);

      for (const bar of encoded.bars) {
        const relX = bar.x - barsStart;
        const bx = startBarX + Math.round(relX * unitScale);
        const bw = Math.max(
          1,
          Math.round((relX + bar.w) * unitScale) - Math.round(relX * unitScale)
        );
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

      // Single-line horizontal price block centered cleanly inside safe zone:
      // OFFER PRICE (same size as ITEM name) -> [MRP Box + diagonal strike] -> Sale Price (big bold letters)
      const mrpText = formatOfferPriceNumber(cfg.mrpPrice);
      const saleText = formatOfferPriceNumber(cfg.salePrice);
      const offerLblText = "OFFER PRICE";

      let adjLblFs = offerLabelFs;
      let adjBoxFs = boxPriceFs;
      let adjSaleFs = offerPriceFs;
      let gap1 = Math.round(10 * scale);
      let gap2 = Math.round(12 * scale);

      const measurePriceRow = () => {
        ctx.font = `800 ${adjLblFs}px sans-serif`;
        const lblW = ctx.measureText(offerLblText).width;
        ctx.font = `800 ${adjBoxFs}px sans-serif`;
        const mrpNumW = ctx.measureText(mrpText).width;
        const curBoxW = Math.max(
          Math.round(72 * scale),
          Math.round(mrpNumW + 22 * scale)
        );
        ctx.font = `900 ${adjSaleFs}px sans-serif`;
        const saleNumW = ctx.measureText(saleText).width;
        const totalW = lblW + gap1 + curBoxW + gap2 + saleNumW;
        return { lblW, curBoxW, saleNumW, totalW };
      };

      let metrics = measurePriceRow();
      if (metrics.totalW > innerW) {
        gap1 = Math.round(6 * scale);
        gap2 = Math.round(7 * scale);
        metrics = measurePriceRow();
      }
      while (metrics.totalW > innerW && adjSaleFs > Math.round(15 * scale)) {
        adjSaleFs -= 1;
        adjBoxFs = Math.max(Math.round(12 * scale), adjBoxFs - 1);
        if (metrics.totalW > innerW) {
          adjLblFs = Math.max(Math.round(11 * scale), adjLblFs - 1);
        }
        metrics = measurePriceRow();
      }

      const adjBoxH = adjBoxFs + Math.round(7 * compactV * scale);
      const rowH = Math.max(adjBoxH, adjSaleFs);
      const rowCenterY = bottomZoneTop + rowH / 2;
      const startRowX = ox + Math.max(padX, Math.round((slotW - metrics.totalW) / 2));

      // 1. OFFER PRICE label (matches ITEM header font size)
      ctx.font = `800 ${adjLblFs}px sans-serif`;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#000000";
      ctx.fillText(offerLblText, startRowX, Math.round(rowCenterY));

      // 2. Boxed MRP price + complete corner-to-corner diagonal strike line
      const boxX = startRowX + metrics.lblW + gap1;
      const boxY = Math.round(rowCenterY - adjBoxH / 2);
      ctx.font = `800 ${adjBoxFs}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#000000";
      ctx.fillText(mrpText, Math.round(boxX + metrics.curBoxW / 2), Math.round(rowCenterY));

      const strokeW = Math.max(1.5, Math.round(1.6 * scale));
      ctx.strokeStyle = "#000000";
      ctx.lineWidth = strokeW;
      ctx.strokeRect(
        Math.round(boxX),
        Math.round(boxY),
        Math.round(metrics.curBoxW),
        Math.round(adjBoxH)
      );

      ctx.save();
      ctx.strokeStyle = "#000000";
      ctx.lineWidth = Math.max(1.4, Math.round(1.45 * scale));
      ctx.beginPath();
      ctx.moveTo(Math.round(boxX + 1), Math.round(boxY + 1));
      ctx.lineTo(Math.round(boxX + metrics.curBoxW - 1), Math.round(boxY + adjBoxH - 1));
      ctx.stroke();
      ctx.restore();

      // 3. Actual / Sale Price in big bold letters
      const saleX = boxX + metrics.curBoxW + gap2;
      ctx.font = `900 ${adjSaleFs}px sans-serif`;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#000000";
      ctx.fillText(saleText, Math.round(saleX), Math.round(rowCenterY));
      continue;
    }

    const bizFs = Math.max(15, Math.round(18 * scale));
    const titleFs = Math.max(17, Math.round(21 * scale));
    const varFs = Math.max(13, Math.round(15 * scale));
    const digitsFs = Math.max(15, Math.round(18 * scale));
    const footerFs = Math.max(15, Math.round(18 * scale));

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

    // Draw crisp black bars spanning bar content cleanly within innerW
    const firstBar = encoded.bars[0];
    const lastBar = encoded.bars[encoded.bars.length - 1];
    const barsStart = firstBar ? firstBar.x : 0;
    const barSpan = Math.max(1, lastBar ? lastBar.x + lastBar.w - barsStart : encoded.totalWidth);
    const maxBarW = Math.floor(innerW * 0.92);
    const barUnit =
      scale <= 1.25 && maxBarW >= barSpan
        ? Math.max(1, Math.floor(maxBarW / barSpan))
        : maxBarW / barSpan;
    const barTotalPx = Math.round(barSpan * barUnit);
    const startBarX = ox + Math.round((slotW - barTotalPx) / 2);

    for (const bar of encoded.bars) {
      const relX = bar.x - barsStart;
      const bx = startBarX + Math.round(relX * barUnit);
      const bw = Math.max(
        1,
        Math.round((relX + bar.w) * barUnit) - Math.round(relX * barUnit)
      );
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
      const isBlack = lum < 175;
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
      const padX = 24;
      const padBottom = 14;
      const innerW = Math.max(100, slotDotsW - padX * 2);

      if (isPresetStickerStyle(cfg.templateStyle)) {
        const isDefaultStyle = cfg.templateStyle === "default";
        const isSizeStyle = cfg.templateStyle === "size";
        const storeCode = getStoreInitials(cfg.businessName);
        const itemBase = `ITEM: ${(cfg.productTitle || "").toUpperCase()}`;
        if (storeCode) {
          const leftMaxW = Math.max(60, innerW - Math.round(storeCode.length * 11) - 44);
          const leftTxt = truncateToDots(itemBase, leftMaxW, 11);
          lines.push(`^FO${originX + padX},14^FB${innerW},1,0,C^A0N,20,20^FD${leftTxt}    ${storeCode}^FS`);
        } else {
          const itemTxt = truncateToDots(itemBase, innerW, 11);
          lines.push(`^FO${originX + padX},14^FB${innerW},1,0,C^A0N,20,20^FD${itemTxt}^FS`);
        }

        if (isDefaultStyle) {
          const partsRow2 = [
            cfg.size ? `SIZE:${cfg.size.toUpperCase()}` : "",
            cfg.color ? `COLOR:${cfg.color.toUpperCase()}` : "",
          ].filter(Boolean);
          const partsRow3 = cfg.design ? `DESIGN:${cfg.design.toUpperCase()}` : "";
          if (partsRow2.length > 0) {
            lines.push(`^FO${originX + padX},36^FB${innerW},1,0,C^A0N,15,15^FD${truncateToDots(partsRow2.join("  "), innerW, 8.5)}^FS`);
          }
          if (partsRow3) {
            lines.push(`^FO${originX + padX},52^FB${innerW},1,0,C^A0N,15,15^FD${truncateToDots(partsRow3, innerW, 8.5)}^FS`);
          }
        } else if (isSizeStyle) {
          const sizeParts = [
            cfg.size ? `SIZE:${cfg.size.toUpperCase()}` : "",
            cfg.design ? `DESIGN:${cfg.design.toUpperCase()}` : "",
            cfg.color ? `C:${cfg.color.toUpperCase()}` : "",
          ].filter(Boolean);
          if (sizeParts.length > 0) {
            lines.push(`^FO${originX + padX},36^FB${innerW},1,0,C^A0N,15,15^FD${truncateToDots(sizeParts.join("  "), innerW, 8.5)}^FS`);
          }
        }

        const priceSectionTop = isDefaultStyle ? slotDotsH - 42 : slotDotsH - 44;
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
        const offerLabel = "OFFER PRICE";
        const boxW = Math.max(84, mrpStr.length * 16 + 26);
        const boxH = slotDotsH <= 210 ? 32 : 36;
        const lblW = Math.round(offerLabel.length * 10.5);
        const saleW = Math.round(saleStr.length * 17);
        const gap1 = 10;
        const gap2 = 12;
        const totalRowW = lblW + gap1 + boxW + gap2 + saleW;
        const rowLeftX = originX + Math.max(padX, Math.floor((slotDotsW - totalRowW) / 2));
        const boxX = rowLeftX + lblW + gap1;
        const boxY = priceSectionTop - 2;
        const saleX = boxX + boxW + gap2;

        lines.push(`^FO${rowLeftX},${boxY + Math.max(2, Math.floor((boxH - 20) / 2))}^A0N,20,20^FD${offerLabel}^FS`);
        lines.push(`^FO${boxX},${boxY}^GB${boxW},${boxH},2^FS`);
        lines.push(`^FO${boxX},${boxY}^GD${boxW},${boxH},2,B,L^FS`);
        lines.push(`^FO${boxX},${boxY + Math.max(2, Math.floor((boxH - 27) / 2))}^FB${boxW},1,0,C^A0N,27,27^FD${mrpStr}^FS`);
        lines.push(`^FO${saleX},${boxY + Math.max(0, Math.floor((boxH - 32) / 2))}^A0N,32,30^FD${saleStr}^FS`);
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
  const padX = 24;
  const padBottom = 14;
  const innerW = Math.max(100, dotsW - padX * 2);

  const lines: string[] = [`! 0 200 200 ${dotsH} ${copies}`, `PW ${dotsW}`, "GAP-SENSE"];

  if (isPresetStickerStyle(cfg.templateStyle)) {
    const isDefaultStyle = cfg.templateStyle === "default";
    const isSizeStyle = cfg.templateStyle === "size";
    const storeCode = getStoreInitials(cfg.businessName);
    const itemBase = `ITEM: ${(cfg.productTitle || "").toUpperCase()}`;
    if (storeCode) {
      const storeGapDots = 24;
      const storeW = storeCode.length * 10;
      const leftMaxW = Math.max(60, innerW - storeW - storeGapDots);
      const leftTxt = truncateToDots(itemBase, leftMaxW, 10);
      const leftW = leftTxt.length * 10;
      const totalHdrW = leftW + storeGapDots + storeW;
      const startX = Math.max(padX, Math.floor((dotsW - totalHdrW) / 2));
      lines.push(`TEXT 7 0 ${startX} 14 ${leftTxt}`);
      lines.push(`TEXT 7 0 ${startX + leftW + storeGapDots} 14 ${storeCode}`);
    } else {
      const itemTxt = truncateToDots(itemBase, innerW, 10);
      lines.push(`TEXT 7 0 ${getCenteredTextX(0, dotsW, padX, itemTxt, 10)} 14 ${itemTxt}`);
    }

    if (isDefaultStyle) {
      const partsRow2 = [
        cfg.size ? `SIZE:${cfg.size.toUpperCase()}` : "",
        cfg.color ? `COLOR:${cfg.color.toUpperCase()}` : "",
      ].filter(Boolean);
      const partsRow3 = cfg.design ? `DESIGN:${cfg.design.toUpperCase()}` : "";
      if (partsRow2.length > 0) {
        const r2 = truncateToDots(partsRow2.join("  "), innerW, 8.5);
        lines.push(`TEXT 7 0 ${getCenteredTextX(0, dotsW, padX, r2, 8.5)} 36 ${r2}`);
      }
      if (partsRow3) {
        const r3 = truncateToDots(partsRow3, innerW, 8.5);
        lines.push(`TEXT 7 0 ${getCenteredTextX(0, dotsW, padX, r3, 8.5)} 52 ${r3}`);
      }
    } else if (isSizeStyle) {
      const sizeParts = [
        cfg.size ? `SIZE:${cfg.size.toUpperCase()}` : "",
        cfg.design ? `DESIGN:${cfg.design.toUpperCase()}` : "",
        cfg.color ? `C:${cfg.color.toUpperCase()}` : "",
      ].filter(Boolean);
      if (sizeParts.length > 0) {
        const row2 = truncateToDots(sizeParts.join("  "), innerW, 8.5);
        lines.push(`TEXT 7 0 ${getCenteredTextX(0, dotsW, padX, row2, 8.5)} 36 ${row2}`);
      }
    }

    const priceSectionTop = isDefaultStyle ? dotsH - 42 : dotsH - 44;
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
    const offerLabel = "OFFER PRICE";
    const boxW = Math.max(84, mrpStr.length * 15 + 26);
    const boxH = 32;
    const lblW = offerLabel.length * 10;
    const saleW = saleStr.length * 14;
    const gap1 = 10;
    const gap2 = 12;
    const totalRowW = lblW + gap1 + boxW + gap2 + saleW;
    const rowLeftX = Math.max(padX, Math.floor((dotsW - totalRowW) / 2));
    const boxX1 = rowLeftX + lblW + gap1;
    const boxY1 = priceSectionTop;
    const saleX = boxX1 + boxW + gap2;

    lines.push(`TEXT 7 0 ${rowLeftX} ${boxY1 + 5} ${offerLabel}`);
    lines.push(`BOX ${boxX1} ${boxY1} ${boxX1 + boxW} ${boxY1 + boxH} 2`);
    lines.push(`LINE ${boxX1} ${boxY1} ${boxX1 + boxW} ${boxY1 + boxH} 2`);
    lines.push(`TEXT 4 0 ${boxX1 + Math.max(4, Math.floor((boxW - mrpStr.length * 12) / 2))} ${boxY1 + 2} ${mrpStr}`);
    lines.push(`TEXT 4 0 ${saleX} ${boxY1 + 1} ${saleStr}`);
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
  const gap = Math.max(1, Math.min(15, Math.round(cfg.gapMm) || 2));

  const totalRollWidthMm = labelW * cols + gap * Math.max(0, cols - 1);
  const fullRows = Math.floor(copies / cols);
  const remainder = copies % cols;
  const bytes: number[] = [];

  const appendEzplJob = (countInRow: number, printCopies: number) => {
    const setup = buildEzplJobSetup({
      widthMm: totalRollWidthMm,
      heightMm: labelH,
      gapMm: gap,
      copies: printCopies,
      xOffsetMm: cfg.xOffsetMm,
    });
    const body = getEzplRowBody(cfg, countInRow);
    pushAscii(bytes, [...setup, ...body].join("\r\n") + "\r\n");
  };

  if (fullRows > 0) {
    appendEzplJob(cols, fullRows);
  }
  if (remainder > 0) {
    appendEzplJob(remainder, 1);
  }

  return new Uint8Array(bytes);
}

function appendEzplBitmapBlock(
  bytes: number[],
  cfg: StickerPrintConfig,
  countInRow: number
) {
  const canvas = renderStickerRowCanvas(cfg, countInRow);
  const mono = canvasToMonochromeBytes(canvas, 1); // GoDEX Q: 1 = black, 0 = white
  const rawY = mmToDots(cfg.yOffsetMm || 0);
  const qY = rawY > 0 ? rawY : 0;
  // Strictly terminate Q header with single CR (\r) before raw binary bitmap bytes
  pushAscii(bytes, `^L\rQ0,${qY},${mono.widthBytes},${mono.height}\r`);
  for (let i = 0; i < mono.data.length; i++) {
    bytes.push(mono.data[i]);
  }
  pushAscii(bytes, `\rE\r`);
}

/**
 * Renders stickers to crisp 203 DPI monochrome canvas matching Sticker Preview 1:1
 * and sends GoDEX EZPL `Q` binary graphic commands (identical typography, spacing,
 * MRP box diagonal slash, and padding on every print).
 */
export function buildGoDexEzplBitmapStickers(cfg: StickerPrintConfig): Uint8Array {
  const cols = Math.max(1, Math.min(10, Math.round(cfg.columns) || 1));
  const copies = Math.max(1, Math.min(1000, Math.round(cfg.copies) || 1));
  const labelW = Math.max(20, Math.round(cfg.stickerWidthMm) || 50);
  const labelH = Math.max(15, Math.round(cfg.stickerHeightMm) || 25);
  const gap = Math.max(1, Math.min(15, Math.round(cfg.gapMm) || 2));

  const totalRollWidthMm = labelW * cols + gap * Math.max(0, cols - 1);
  const fullRows = Math.floor(copies / cols);
  const remainder = copies % cols;
  const rawY = mmToDots(cfg.yOffsetMm || 0);
  const bytes: number[] = [];

  const appendJob = (countInRow: number, printCopies: number) => {
    const setup = buildEzplJobSetup({
      widthMm: totalRollWidthMm,
      heightMm: labelH,
      gapMm: gap,
      copies: printCopies,
      xOffsetMm: cfg.xOffsetMm,
      rowYOffsetDots: rawY < 0 ? rawY : 0,
    });
    pushAscii(bytes, setup.join("\r") + "\r");
    appendEzplBitmapBlock(bytes, cfg, countInRow);
  };

  if (fullRows > 0) appendJob(cols, fullRows);
  if (remainder > 0) appendJob(remainder, 1);
  return new Uint8Array(bytes);
}

export function buildBarcodePrinterPayload(
  cfg: StickerPrintConfig,
  language: BarcodeCommandLanguage
): Uint8Array {
  switch (language) {
    case "ezpl-bitmap":
      return buildGoDexEzplBitmapStickers(cfg);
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
 * Builds one combined printer payload for a list of unique-barcode stickers.
 * Sends roll/media setup ONCE at the start of batch jobs (EZPL / TSPL) so
 * sticker-to-sticker alignment remains locked and uniform across all labels.
 */
export function buildBatchUniqueBarcodePrinterPayload(
  configs: StickerPrintConfig[],
  language: BarcodeCommandLanguage
): Uint8Array {
  if (configs.length === 0) return new Uint8Array(0);

  if (language === "ezpl-bitmap") {
    const first = configs[0];
    const labelW = Math.max(20, Math.round(first.stickerWidthMm) || 50);
    const labelH = Math.max(15, Math.round(first.stickerHeightMm) || 25);
    const gap = Math.max(1, Math.min(15, Math.round(first.gapMm) || 2));
    const rawY = mmToDots(first.yOffsetMm || 0);
    const setup = buildEzplJobSetup({
      widthMm: labelW,
      heightMm: labelH,
      gapMm: gap,
      copies: 1,
      xOffsetMm: first.xOffsetMm,
      rowYOffsetDots: rawY < 0 ? rawY : 0,
    });
    const bytes: number[] = [];
    pushAscii(bytes, setup.join("\r") + "\r");
    for (const item of configs) {
      appendEzplBitmapBlock(bytes, { ...item, copies: 1, columns: 1 }, 1);
    }
    return new Uint8Array(bytes);
  }

  if (language === "ezpl") {
    const first = configs[0];
    const labelW = Math.max(20, Math.round(first.stickerWidthMm) || 50);
    const labelH = Math.max(15, Math.round(first.stickerHeightMm) || 25);
    const gap = Math.max(1, Math.min(15, Math.round(first.gapMm) || 2));
    const lines: string[] = buildEzplJobSetup({
      widthMm: labelW,
      heightMm: labelH,
      gapMm: gap,
      copies: 1,
      xOffsetMm: first.xOffsetMm,
    });
    for (const item of configs) {
      lines.push(...getEzplRowBody({ ...item, copies: 1, columns: 1 }, 1));
    }
    const bytes: number[] = [];
    pushAscii(bytes, lines.join("\r\n") + "\r\n");
    return new Uint8Array(bytes);
  }

  if (language === "tspl-native") {
    const first = configs[0];
    const labelW = Math.max(20, Math.round(first.stickerWidthMm) || 50);
    const labelH = Math.max(15, Math.round(first.stickerHeightMm) || 25);
    const gap = Math.max(1, Math.min(15, Math.round(first.gapMm) || 2));
    const lines: string[] = [
      `SIZE ${labelW} mm,${labelH} mm`,
      `GAP ${gap} mm,0 mm`,
      `DENSITY 8`,
      `DIRECTION 1`,
    ];
    for (const item of configs) {
      lines.push(...getTsplNativeRowLines({ ...item, copies: 1, columns: 1 }, 1, 1));
    }
    const bytes: number[] = [];
    pushAscii(bytes, lines.join("\r\n") + "\r\n");
    return new Uint8Array(bytes);
  }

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
  const labelH = Math.max(15, Math.round(first.stickerHeightMm) || 25);
  const renderWidthPx = Math.max(400, labelW * 16);
  const xOffMm = Number(first.xOffsetMm) || 0;
  const yOffMm = Number(first.yOffsetMm) || 0;

  const labelsHtml = configs
    .map((cfg) => {
      const wMm = Math.max(20, Math.round(cfg.stickerWidthMm) || labelW);
      const hMm = Math.max(15, Math.round(cfg.stickerHeightMm) || labelH);
      const canvas = renderStickerRowCanvas({ ...cfg, columns: 1, copies: 1 }, 1, renderWidthPx);
      const dataUrl = canvas.toDataURL("image/png");
      return `
        <div class="sticker-page" style="width:${wMm}mm;height:${hMm}mm;">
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
      display: block;
      width: ${labelW}mm;
      height: ${labelH}mm;
      padding: 1mm 1.5mm;
      overflow: hidden;
      background: #ffffff;
      page-break-inside: avoid;
      break-inside: avoid;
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
      object-position: center center;
      display: block;
      margin: 0 auto;
      ${xOffMm !== 0 || yOffMm !== 0 ? `transform: translate(${xOffMm}mm, ${yOffMm}mm);` : ""}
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
