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

      // Estimate barcode module width so bars always stay comfortably within innerW quiet zones
      const tsplType = cfg.symbology === "code39" ? "39" : "128";
      const encoded = encodeBarcode(cfg.barcode, cfg.symbology);
      const barUnits = Math.max(40, encoded.totalWidth);
      const narrow = Math.max(1, Math.min(2, Math.floor((innerW - 24) / barUnits)));
      const wide = narrow * 2;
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
  const labelW = Math.max(20, Math.round(cfg.stickerWidthMm) || 50);
  const labelH = Math.max(15, Math.round(cfg.stickerHeightMm) || 25);
  const copies = Math.max(1, Math.min(1000, Math.round(cfg.copies) || 1));
  const dotsW = labelW * DOTS_PER_MM;
  const dotsH = labelH * DOTS_PER_MM;
  const showMrpLine = cfg.showMrp && cfg.mrpPrice > 0 && cfg.mrpPrice >= cfg.salePrice;

  const lines: string[] = ["^XA", `^PW${dotsW}`, `^LL${dotsH}`, "^LH0,0"];
  let y = 12;

  if (cfg.showBusinessName && cfg.businessName) {
    lines.push(`^FO12,${y}^A0N,18,18^FD${sanitizeTsplText(cfg.businessName.toUpperCase())}^FS`);
    y += 20;
  }
  if (cfg.showProductName && cfg.productTitle) {
    lines.push(`^FO12,${y}^A0N,22,20^FD${truncateToDots(cfg.productTitle, dotsW - 24, 11)}^FS`);
    y += 24;
  }
  if ((cfg.showVariant && cfg.variantName) || (cfg.showCategory && cfg.categoryName)) {
    const sub = [
      cfg.showVariant ? cfg.variantName : "",
      cfg.showCategory ? cfg.categoryName : "",
    ]
      .filter(Boolean)
      .join(" / ");
    lines.push(`^FO12,${y}^A0N,16,16^FD${truncateToDots(sub, dotsW - 24, 9)}^FS`);
    y += 18;
  }

  const barH = Math.max(32, Math.min(72, dotsH - y - 44));
  const cleanCode = sanitizeTsplText(cfg.barcode);
  const humanOpt = cfg.showBarcodeDigits ? "Y" : "N";
  if (cfg.symbology === "code39") {
    lines.push(`^FO20,${y}^BY2,2.0,${barH}^B3N,N,${barH},${humanOpt},N^FD${cleanCode}^FS`);
  } else {
    lines.push(`^FO20,${y}^BY2,2.0,${barH}^BCN,${barH},${humanOpt},N,N^FD${cleanCode}^FS`);
  }

  const footerParts: string[] = [];
  if (cfg.showShortCode && cfg.shortcode) footerParts.push(`SC:${cfg.shortcode}`);
  if (showMrpLine) footerParts.push(`MRP:${cfg.mrpPrice.toFixed(0)}`);
  if (cfg.showSalePrice) footerParts.push(`Rs.${cfg.salePrice.toFixed(2)}`);
  if (footerParts.length > 0) {
    lines.push(`^FO12,${Math.max(y + barH + 22, dotsH - 24)}^A0N,20,18^FD${truncateToDots(footerParts.join("  "), dotsW - 24, 10)}^FS`);
  }

  lines.push(`^PQ${copies},0,1,Y`, "^XZ");
  const bytes: number[] = [];
  pushAscii(bytes, lines.join("\r\n") + "\r\n");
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
  const showMrpLine = cfg.showMrp && cfg.mrpPrice > 0 && cfg.mrpPrice >= cfg.salePrice;

  const lines: string[] = [`! 0 200 200 ${dotsH} ${copies}`, `PW ${dotsW}`, "GAP-SENSE"];
  let y = 10;

  if (cfg.showBusinessName && cfg.businessName) {
    lines.push(`TEXT 7 0 14 ${y} ${truncateToDots(cfg.businessName.toUpperCase(), dotsW - 28, 9)}`);
    y += 18;
  }
  if (cfg.showProductName && cfg.productTitle) {
    lines.push(`TEXT 7 0 14 ${y} ${truncateToDots(cfg.productTitle, dotsW - 28, 10)}`);
    y += 22;
  }
  const barH = Math.max(30, Math.min(64, dotsH - y - 42));
  const bcType = cfg.symbology === "code39" ? "39" : "128";
  lines.push(`BARCODE ${bcType} 1 1 ${barH} 20 ${y} ${sanitizeTsplText(cfg.barcode)}`);
  y += barH + 4;
  if (cfg.showBarcodeDigits) {
    lines.push(`TEXT 7 0 20 ${y} ${sanitizeTsplText(cfg.barcode)}`);
    y += 18;
  }
  const footerParts: string[] = [];
  if (cfg.showShortCode && cfg.shortcode) footerParts.push(`SC:${cfg.shortcode}`);
  if (showMrpLine) footerParts.push(`MRP:${cfg.mrpPrice.toFixed(0)}`);
  if (cfg.showSalePrice) footerParts.push(`Rs.${cfg.salePrice.toFixed(2)}`);
  if (footerParts.length > 0) {
    lines.push(`TEXT 7 0 14 ${Math.min(y, dotsH - 22)} ${truncateToDots(footerParts.join(" "), dotsW - 28, 10)}`);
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
      const padX = 14;
      const innerW = Math.max(100, slotDotsW - padX * 2);
      let curY = 10;

      if (cfg.showBusinessName && cfg.businessName) {
        const txt = truncateToDots(cfg.businessName.toUpperCase(), innerW, 9);
        lines.push(`AB,${originX + padX},${curY},1,1,0,0,${txt}`);
        curY += 16;
      }

      if (cfg.showProductName && cfg.productTitle) {
        const txt = truncateToDots(cfg.productTitle, innerW, 11);
        lines.push(`AC,${originX + padX},${curY},1,1,0,0,${txt}`);
        curY += 20;
      }

      const subParts: string[] = [];
      if (cfg.showVariant && cfg.variantName) subParts.push(cfg.variantName);
      if (cfg.showCategory && cfg.categoryName) subParts.push(cfg.categoryName);
      if (subParts.length > 0) {
        const txt = truncateToDots(subParts.join(" | "), innerW, 8);
        lines.push(`AA,${originX + padX},${curY},1,1,0,0,${txt}`);
        curY += 14;
      }

      const hasFooterMeta =
        (cfg.showShortCode && Boolean(cfg.shortcode)) || cfg.showSalePrice || showMrpLine;
      const footerReserve = hasFooterMeta ? 26 : 6;
      const digitReserve = cfg.showBarcodeDigits ? 22 : 6;
      const barH = Math.max(
        28,
        Math.min(
          Math.round(cfg.barcodeHeightPx * 1.35),
          slotDotsH - curY - footerReserve - digitReserve
        )
      );

      // BQ = Code 128 Auto, BA = Code 39 Standard (narrow: 1..10, wide: 2..30)
      const ezplBarType = cfg.symbology === "code39" ? "BA" : "BQ";
      const encoded = encodeBarcode(cfg.barcode, cfg.symbology);
      const barUnits = Math.max(40, encoded.totalWidth);
      const narrow = Math.max(1, Math.min(2, Math.floor((innerW - 24) / barUnits)));
      const wide = Math.max(2, narrow * 2);
      const estBarW = barUnits * narrow;
      const barX = originX + padX + Math.max(0, Math.floor((innerW - estBarW) / 2));
      const cleanCode = sanitizeTsplText(cfg.barcode);
      const readableFlag = cfg.showBarcodeDigits ? 1 : 0;

      lines.push(
        `${ezplBarType},${barX},${curY},${narrow},${wide},${barH},0,${readableFlag},${cleanCode}`
      );

      if (hasFooterMeta) {
        const footerY = Math.max(curY + barH + digitReserve, slotDotsH - 24);
        const footerParts: string[] = [];
        if (cfg.showShortCode && cfg.shortcode) footerParts.push(`SC:${cfg.shortcode}`);
        if (showMrpLine) footerParts.push(`MRP:${cfg.mrpPrice.toFixed(0)}`);
        if (cfg.showSalePrice) footerParts.push(`Rs.${cfg.salePrice.toFixed(2)}`);
        const footerText = truncateToDots(footerParts.join("  "), innerW, 9);
        lines.push(`AB,${originX + padX},${footerY},1,1,0,0,${footerText}`);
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
