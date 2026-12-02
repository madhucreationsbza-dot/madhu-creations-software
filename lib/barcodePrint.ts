import { encodeBarcode, type BarcodeSymbology } from "./barcodeEncoder";
import type { BarcodeCommandLanguage } from "./barcodePrinter";

export type BarcodePrintDriverMode =
  | "auto"
  | "hardware"
  | "browser";

export interface StickerPrintConfig {
  barcode: string;
  symbology: BarcodeSymbology;
  businessName: string;
  productTitle: string;
  variantName: string;
  categoryName: string;
  shortcode: string;
  salePrice: number;
  mrpPrice: number;
  showBusinessName: boolean;
  showProductName: boolean;
  showVariant: boolean;
  showCategory: boolean;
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

  const showMrpLine = cfg.showMrp && cfg.mrpPrice > 0 && cfg.mrpPrice >= cfg.salePrice;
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

      const subParts: string[] = [];
      if (cfg.showVariant && cfg.variantName) subParts.push(cfg.variantName);
      if (cfg.showCategory && cfg.categoryName) subParts.push(cfg.categoryName);
      if (subParts.length > 0) {
        const txt = truncateToDots(subParts.join(" / "), innerW, 9);
        const x = getCenteredTextX(originX, slotDotsW, padX, txt, 9);
        cmdLines.push(`TEXT ${x},${curY},"1",0,1,1,"${txt}"`);
        curY += 15;
      }

      const hasFooterMeta =
        (cfg.showShortCode && Boolean(cfg.shortcode)) || cfg.showSalePrice || showMrpLine;

      let footerText = "";
      let footerFont = "1";
      let footerCharW = 9;
      let footerH = 12;
      if (hasFooterMeta) {
        const footerParts: string[] = [];
        if (cfg.showShortCode && cfg.shortcode) {
          footerParts.push(`SC:${cfg.shortcode}`);
        }
        if (showMrpLine) {
          footerParts.push(`MRP:${cfg.mrpPrice.toFixed(0)}`);
        }
        if (cfg.showSalePrice) {
          footerParts.push(`Rs.${cfg.salePrice.toFixed(2)}`);
        }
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

    const bizFs = Math.max(10, Math.round(12 * scale));
    const titleFs = Math.max(12, Math.round(14 * scale));
    const varFs = Math.max(10, Math.round(11 * scale));
    const catFs = Math.max(9, Math.round(10 * scale));
    const digitsFs = Math.max(11, Math.round(13 * scale));
    const footerFs = Math.max(11, Math.round(13 * scale));

    const hasBiz = cfg.showBusinessName && Boolean(cfg.businessName);
    const hasTitle = cfg.showProductName && Boolean(cfg.productTitle);
    const hasVariant = cfg.showVariant && Boolean(cfg.variantName);
    const hasCat = cfg.showCategory && Boolean(cfg.categoryName);
    const hasFooterMeta =
      (cfg.showShortCode && Boolean(cfg.shortcode)) || cfg.showSalePrice || showMrpLine;

    const headerH =
      (hasBiz ? bizFs + Math.round(3 * scale) : 0) +
      (hasTitle ? titleFs + Math.round(3 * scale) : 0) +
      (hasVariant ? varFs + Math.round(2 * scale) : 0) +
      (hasCat ? catFs + Math.round(2 * scale) : 0);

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

    if (hasVariant) {
      ctx.font = `600 ${varFs}px sans-serif`;
      const txt = truncateCanvasText(ctx, cfg.variantName, innerW);
      ctx.fillText(txt, centerX, curY);
      curY += varFs + Math.round(2 * scale);
    }

    if (hasCat) {
      ctx.font = `500 ${catFs}px sans-serif`;
      const txt = truncateCanvasText(ctx, cfg.categoryName, innerW);
      ctx.fillText(txt, centerX, curY);
      curY += catFs + Math.round(2 * scale);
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
  const showMrpLine = cfg.showMrp && cfg.mrpPrice > 0 && cfg.mrpPrice >= cfg.salePrice;
  const bytes: number[] = [];

  const appendZplRow = (countInRow: number, printCopies: number) => {
    const lines: string[] = ["^XA", `^PW${totalRollDotsW}`, `^LL${slotDotsH}`, "^LH0,0"];

    for (let c = 0; c < countInRow; c++) {
      const originX = c * (slotDotsW + gapDots);
      const padX = 16;
      const padBottom = 10;
      const innerW = Math.max(100, slotDotsW - padX * 2);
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
      if ((cfg.showVariant && cfg.variantName) || (cfg.showCategory && cfg.categoryName)) {
        const sub = [
          cfg.showVariant ? cfg.variantName : "",
          cfg.showCategory ? cfg.categoryName : "",
        ]
          .filter(Boolean)
          .join(" / ");
        const txt = truncateToDots(sub, innerW, 8.5);
        lines.push(`^FO${originX + padX},${y}^FB${innerW},1,0,C^A0N,15,15^FD${txt}^FS`);
        y += 18;
      }

      const footerParts: string[] = [];
      if (cfg.showShortCode && cfg.shortcode) footerParts.push(`SC:${cfg.shortcode}`);
      if (showMrpLine) footerParts.push(`MRP:${cfg.mrpPrice.toFixed(0)}`);
      if (cfg.showSalePrice) footerParts.push(`Rs.${cfg.salePrice.toFixed(2)}`);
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
  const showMrpLine = cfg.showMrp && cfg.mrpPrice > 0 && cfg.mrpPrice >= cfg.salePrice;

  const lines: string[] = [`! 0 200 200 ${dotsH} ${copies}`, `PW ${dotsW}`, "GAP-SENSE"];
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
  if ((cfg.showVariant && cfg.variantName) || (cfg.showCategory && cfg.categoryName)) {
    const sub = [
      cfg.showVariant ? cfg.variantName : "",
      cfg.showCategory ? cfg.categoryName : "",
    ]
      .filter(Boolean)
      .join(" / ");
    const txt = truncateToDots(sub, innerW, 9);
    const x = getCenteredTextX(0, dotsW, padX, txt, 9);
    lines.push(`TEXT 7 0 ${x} ${y} ${txt}`);
    y += 18;
  }

  const footerParts: string[] = [];
  if (cfg.showShortCode && cfg.shortcode) footerParts.push(`SC:${cfg.shortcode}`);
  if (showMrpLine) footerParts.push(`MRP:${cfg.mrpPrice.toFixed(0)}`);
  if (cfg.showSalePrice) footerParts.push(`Rs.${cfg.salePrice.toFixed(2)}`);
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
  const showMrpLine = cfg.showMrp && cfg.mrpPrice > 0 && cfg.mrpPrice >= cfg.salePrice;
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

      const subParts: string[] = [];
      if (cfg.showVariant && cfg.variantName) subParts.push(cfg.variantName);
      if (cfg.showCategory && cfg.categoryName) subParts.push(cfg.categoryName);
      if (subParts.length > 0) {
        const txt = truncateToDots(subParts.join(" / "), innerW, 9);
        const x = getCenteredTextX(originX, slotDotsW, padX, txt, 9);
        lines.push(`AA,${x},${curY},1,1,0,0,${txt}`);
        curY += 17;
      }

      const hasFooterMeta =
        (cfg.showShortCode && Boolean(cfg.shortcode)) || cfg.showSalePrice || showMrpLine;

      let footerText = "";
      let footerFont = "AA";
      let footerCharW = 9;
      let footerH = 14;
      if (hasFooterMeta) {
        const footerParts: string[] = [];
        if (cfg.showShortCode && cfg.shortcode) footerParts.push(`SC:${cfg.shortcode}`);
        if (showMrpLine) footerParts.push(`MRP:${cfg.mrpPrice.toFixed(0)}`);
        if (cfg.showSalePrice) footerParts.push(`Rs.${cfg.salePrice.toFixed(2)}`);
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
