import { encodeBarcode, type BarcodeSymbology } from "./barcodeEncoder";
import type { AutoCutterAction, PaperWidth } from "./thermalPrinter";

export type BarcodePrintDriverMode =
  | "auto"
  | "tspl-native"
  | "tspl-bitmap"
  | "escpos"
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
  return `${clean.slice(0, Math.max(1, maxChars - 1))}.`;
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

  const appendRowCommands = (countInRow: number, printSetCount: number) => {
    const cmdLines: string[] = [
      `SIZE ${totalRollWidthMm} mm, ${labelH} mm`,
      `GAP ${gap} mm, 0 mm`,
      `SPEED 4`,
      `DENSITY 10`,
      `DIRECTION 1,0`,
      `REFERENCE 0,0`,
      `SET TEAR ON`,
      `CLS`,
    ];

    for (let c = 0; c < countInRow; c++) {
      const originX = c * (slotDotsW + gapDots);
      const padX = 12;
      const innerW = Math.max(100, slotDotsW - padX * 2);
      let curY = 8;

      if (cfg.showBusinessName && cfg.businessName) {
        const txt = truncateToDots(cfg.businessName.toUpperCase(), innerW, 9);
        cmdLines.push(`TEXT ${originX + padX},${curY},"1",0,1,1,"${txt}"`);
        curY += 16;
      }

      if (cfg.showProductName && cfg.productTitle) {
        const txt = truncateToDots(cfg.productTitle, innerW, 12);
        cmdLines.push(`TEXT ${originX + padX},${curY},"2",0,1,1,"${txt}"`);
        curY += 22;
      }

      const subParts: string[] = [];
      if (cfg.showVariant && cfg.variantName) subParts.push(cfg.variantName);
      if (cfg.showCategory && cfg.categoryName) subParts.push(cfg.categoryName);
      if (subParts.length > 0) {
        const txt = truncateToDots(subParts.join(" | "), innerW, 9);
        cmdLines.push(`TEXT ${originX + padX},${curY},"1",0,1,1,"${txt}"`);
        curY += 15;
      }

      const hasFooterMeta =
        (cfg.showShortCode && Boolean(cfg.shortcode)) || cfg.showSalePrice || showMrpLine;
      const footerReserve = hasFooterMeta ? 26 : 6;
      const digitReserve = cfg.showBarcodeDigits ? 20 : 6;
      const availableBarH = Math.max(
        28,
        Math.min(Math.round(cfg.barcodeHeightPx * 1.35), slotDotsH - curY - footerReserve - digitReserve)
      );

      // Estimate barcode module width so bars always fit inside innerW
      const tsplType = cfg.symbology === "code39" ? "39" : "128";
      const encoded = encodeBarcode(cfg.barcode, cfg.symbology);
      const barUnits = Math.max(40, encoded.totalWidth);
      const narrow = Math.max(1, Math.min(3, Math.floor((innerW - 12) / barUnits)));
      const wide = tsplType === "39" ? narrow * 2 : narrow * 2;
      const estBarW = barUnits * narrow;
      const barX = originX + padX + Math.max(0, Math.floor((innerW - estBarW) / 2));

      const cleanCode = sanitizeTsplText(cfg.barcode);
      cmdLines.push(
        `BARCODE ${barX},${curY},"${tsplType}",${availableBarH},${cfg.showBarcodeDigits ? 2 : 0},0,${narrow},${wide},"${cleanCode}"`
      );

      if (hasFooterMeta) {
        const footerY = Math.max(curY + availableBarH + digitReserve, slotDotsH - 24);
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
        const footerText = truncateToDots(footerParts.join("  "), innerW, 10);
        cmdLines.push(`TEXT ${originX + padX},${footerY},"2",0,1,1,"${footerText}"`);
      }
    }

    cmdLines.push(`PRINT ${printSetCount},1`);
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
 * using integer pixel bars from encodeBarcode().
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

  // Crisp white paper background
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

    let curY = Math.round(10 * scale);
    ctx.fillStyle = "#000000";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";

    if (cfg.showBusinessName && cfg.businessName) {
      const fs = Math.max(11, Math.round(13 * scale));
      ctx.font = `700 ${fs}px sans-serif`;
      ctx.fillText(cfg.businessName.toUpperCase(), centerX, curY, innerW);
      curY += fs + Math.round(3 * scale);
    }

    if (cfg.showProductName && cfg.productTitle) {
      const fs = Math.max(12, Math.round(15 * scale));
      ctx.font = `700 ${fs}px sans-serif`;
      ctx.fillText(cfg.productTitle, centerX, curY, innerW);
      curY += fs + Math.round(3 * scale);
    }

    if (cfg.showVariant && cfg.variantName) {
      const fs = Math.max(10, Math.round(12 * scale));
      ctx.font = `600 ${fs}px sans-serif`;
      ctx.fillText(cfg.variantName, centerX, curY, innerW);
      curY += fs + Math.round(2 * scale);
    }

    if (cfg.showCategory && cfg.categoryName) {
      const fs = Math.max(9, Math.round(11 * scale));
      ctx.font = `500 ${fs}px sans-serif`;
      ctx.fillText(cfg.categoryName, centerX, curY, innerW);
      curY += fs + Math.round(2 * scale);
    }

    const hasFooterMeta =
      (cfg.showShortCode && Boolean(cfg.shortcode)) || cfg.showSalePrice || showMrpLine;
    const footerFs = Math.max(11, Math.round(14 * scale));
    const footerReserve = hasFooterMeta ? footerFs + Math.round(10 * scale) : Math.round(6 * scale);
    const digitsFs = Math.max(11, Math.round(13 * scale));
    const digitsReserve = cfg.showBarcodeDigits ? digitsFs + Math.round(5 * scale) : Math.round(4 * scale);

    const barH = Math.max(
      24,
      Math.min(
        Math.round(cfg.barcodeHeightPx * 1.45 * scale),
        canvasH - curY - footerReserve - digitsReserve
      )
    );

    // Draw integer-aligned crisp black bars
    const unitPx = Math.max(1, Math.floor((innerW - 8) / Math.max(1, encoded.totalWidth)));
    const barTotalPx = encoded.totalWidth * unitPx;
    const startBarX = ox + Math.round((slotW - barTotalPx) / 2);

    for (const bar of encoded.bars) {
      const bx = startBarX + Math.round(bar.x * unitPx);
      const bw = Math.max(1, Math.round(bar.w * unitPx));
      ctx.fillRect(bx, curY, bw, barH);
    }
    curY += barH + Math.round(3 * scale);

    if (cfg.showBarcodeDigits) {
      ctx.font = `700 ${digitsFs}px monospace`;
      ctx.fillText(cfg.barcode, centerX, curY, innerW);
      curY += digitsFs + Math.round(3 * scale);
    }

    if (hasFooterMeta) {
      const metaParts: string[] = [];
      if (cfg.showShortCode && cfg.shortcode) metaParts.push(`SC:${cfg.shortcode}`);
      if (showMrpLine) metaParts.push(`MRP ₹${cfg.mrpPrice.toFixed(0)}`);
      if (cfg.showSalePrice) metaParts.push(`₹${cfg.salePrice.toFixed(2)}`);
      ctx.font = `700 ${footerFs}px monospace`;
      const yPos = Math.min(curY, canvasH - footerFs - Math.round(6 * scale));
      ctx.fillText(metaParts.join("  "), centerX, yPos, innerW);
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

  const appendRowBitmap = (countInRow: number, printSetCount: number) => {
    const canvas = renderStickerRowCanvas(cfg, countInRow);
    // In TSPL BITMAP command: bit 0 = printed dot (black), bit 1 = unprinted (white)
    const mono = canvasToMonochromeBytes(canvas, 0);

    const header = [
      `SIZE ${totalRollWidthMm} mm, ${labelH} mm`,
      `GAP ${gap} mm, 0 mm`,
      `SPEED 4`,
      `DENSITY 10`,
      `DIRECTION 1,0`,
      `REFERENCE 0,0`,
      `SET TEAR ON`,
      `CLS`,
      `BITMAP 0,0,${mono.widthBytes},${mono.height},0,`,
    ].join("\r\n");

    pushAscii(bytes, header);
    for (let i = 0; i < mono.data.length; i++) {
      bytes.push(mono.data[i]);
    }
    pushAscii(bytes, `\r\nPRINT ${printSetCount},1\r\n`);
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
 * Renders sticker rows into crisp ESC/POS `GS v 0` monochrome raster commands
 * for thermal ESC/POS USB / Bluetooth printers (58mm / 80mm).
 */
export function buildEscPosBitmapStickers(
  cfg: StickerPrintConfig,
  paperWidth: PaperWidth = "80mm",
  autoCutter: AutoCutterAction = "full"
): Uint8Array {
  const cols = Math.max(1, Math.min(10, Math.round(cfg.columns) || 1));
  const copies = Math.max(1, Math.min(1000, Math.round(cfg.copies) || 1));
  const printerDotsW = paperWidth === "58mm" ? 384 : 576;

  const fullRows = Math.floor(copies / cols);
  const remainder = copies % cols;
  const bytes: number[] = [];

  // ESC @ (Initialize printer)
  bytes.push(0x1b, 0x40);

  const fullRowCanvas = fullRows > 0 ? renderStickerRowCanvas(cfg, cols, printerDotsW) : null;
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
    // Feed small vertical gap between sticker rows
    bytes.push(0x1b, 0x4a, Math.min(64, Math.max(8, (cfg.gapMm || 2) * 8)));
  };

  if (fullRowMono) {
    for (let r = 0; r < fullRows; r++) {
      pushRasterImage(fullRowMono);
    }
  }

  if (remainder > 0) {
    const remCanvas = renderStickerRowCanvas(cfg, remainder, printerDotsW);
    const remMono = canvasToMonochromeBytes(remCanvas, 1);
    pushRasterImage(remMono);
  }

  // Feed 3 lines and cut if configured
  bytes.push(0x1b, 0x64, 0x03);
  if (autoCutter !== "none") {
    bytes.push(0x1d, 0x56, autoCutter === "partial" ? 66 : 65, 3);
  }

  return new Uint8Array(bytes);
}
