/**
 * Pure TypeScript Code 128B & Code 39 Barcode Encoder -> Scannable SVG Generator
 * Zero external runtime dependencies; safe on both client preview & HTML print sheets.
 */

// Standard ISO/IEC 15417 Code 128 bar/space module widths (codes 0..106)
// Codes 0..105 have 6 alternating bar/space widths summing to 11 modules.
// Code 106 (STOP) has 7 alternating bar/space widths summing to 13 modules.
const CODE128_PATTERNS: readonly string[] = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312",
  "132212", "221213", "221312", "231212", "112232", "122132", "122231", "113222",
  "123122", "123221", "223211", "221132", "221231", "213212", "223112", "312131",
  "311222", "321122", "321221", "312212", "322112", "322211", "212123", "212321",
  "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121",
  "313121", "211331", "231131", "213113", "213311", "213131", "311123", "311321",
  "331121", "312113", "312311", "332111", "314111", "221411", "431111", "111224",
  "111422", "121124", "121421", "141122", "141221", "112214", "112412", "122114",
  "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112",
  "421211", "212141", "214121", "412121", "111143", "111341", "131141", "114113",
  "114311", "411113", "411311", "113141", "114131", "311141", "411131", "211412",
  "211214", "211232", "2331112",
];

const CODE39_MAP: Record<string, string> = {
  "0": "nnnwwnwnn", "1": "wnnwnnnnw", "2": "nnwwnnnnw", "3": "wnwwnnnnn",
  "4": "nnnwwnnnw", "5": "wnnwwnnnn", "6": "nnwwwnnnn", "7": "nnnwnnwnw",
  "8": "wnnwnnwnn", "9": "nnwwnnwnn", "A": "wnnnnwnnw", "B": "nnwnnwnnw",
  "C": "wnwnnwnnn", "D": "nnnnwwnnw", "E": "wnnnwwnnn", "F": "nnwnwwnnn",
  "G": "nnnnnwwnw", "H": "wnnnnwwnn", "I": "nnwnnwwnn", "J": "nnnnwwwnn",
  "K": "wnnnnnnww", "L": "nnwnnnnww", "M": "wnwnnnnwn", "N": "nnnnwnnww",
  "O": "wnnnwnnwn", "P": "nnwnwnnwn", "Q": "nnnnnnwww", "R": "wnnnnnwwn",
  "S": "nnwnnnwwn", "T": "nnnnwnwwn", "U": "wwnnnnnnw", "V": "nwwnnnnnw",
  "W": "wwwnnnnnn", "X": "nwnnwnnnw", "Y": "wwnnwnnnn", "Z": "nwwnwnnnn",
  "-": "nwnnnnwnw", ".": "wwnnnnwnn", " ": "nwwnnnwnn", "$": "nwnwnwnnn",
  "/": "nwnwnnnwn", "+": "nwnnnwnwn", "%": "nnnwnwnwn", "*": "nwnnwnwnn",
};

export type BarcodeSymbology = "code128" | "code39";

export interface EncodedBarcode {
  bars: Array<{ x: number; w: number }>;
  totalWidth: number;
  normalizedText: string;
}

export function encodeCode128B(rawText: string): EncodedBarcode {
  const safeChars: string[] = [];
  for (const ch of rawText) {
    const code = ch.charCodeAt(0);
    if (code >= 32 && code <= 126) {
      safeChars.push(ch);
    }
  }
  const text = safeChars.length > 0 ? safeChars.join("") : "00000000";

  const values: number[] = [104]; // Start Code B
  let checksum = 104;
  for (let i = 0; i < text.length; i++) {
    const val = text.charCodeAt(i) - 32;
    values.push(val);
    checksum += val * (i + 1);
  }
  values.push(checksum % 103); // Check digit
  values.push(106); // Stop

  const quietZone = 10;
  let cursor = quietZone;
  const bars: Array<{ x: number; w: number }> = [];

  for (const symIdx of values) {
    const pattern = CODE128_PATTERNS[symIdx];
    for (let j = 0; j < pattern.length; j++) {
      const width = Number(pattern[j]);
      if (j % 2 === 0) {
        bars.push({ x: cursor, w: width });
      }
      cursor += width;
    }
  }

  return {
    bars,
    totalWidth: cursor + quietZone,
    normalizedText: text,
  };
}

export function encodeCode39(rawText: string): EncodedBarcode {
  const cleaned = rawText
    .toUpperCase()
    .split("")
    .filter((c) => Boolean(CODE39_MAP[c]) && c !== "*")
    .join("");
  const text = cleaned || "00000000";
  const sequence = `*${text}*`;

  const quietZone = 10;
  const narrow = 1;
  const wide = 2.5;
  let cursor = quietZone;
  const bars: Array<{ x: number; w: number }> = [];

  for (let i = 0; i < sequence.length; i++) {
    const pattern = CODE39_MAP[sequence[i]];
    for (let j = 0; j < pattern.length; j++) {
      const width = pattern[j] === "w" ? wide : narrow;
      if (j % 2 === 0) {
        bars.push({ x: cursor, w: width });
      }
      cursor += width;
    }
    if (i < sequence.length - 1) {
      cursor += narrow; // Inter-character gap
    }
  }

  return {
    bars,
    totalWidth: cursor + quietZone,
    normalizedText: text,
  };
}

function countConsecutiveDigits(text: string, start: number): number {
  let count = 0;
  while (start + count < text.length) {
    const code = text.charCodeAt(start + count);
    if (code < 48 || code > 57) break;
    count++;
  }
  return count;
}

/**
 * Code 128 Auto encoder: uses double-density Subset C for 4+ consecutive numeric
 * digits (2 digits per symbol) and Subset B for non-numeric characters, matching
 * hardware thermal barcode printers and keeping numeric barcodes wide & scannable.
 */
export function encodeCode128Auto(rawText: string): EncodedBarcode {
  const safeChars: string[] = [];
  for (const ch of rawText) {
    const code = ch.charCodeAt(0);
    if (code >= 32 && code <= 126) {
      safeChars.push(ch);
    }
  }
  const text = safeChars.length > 0 ? safeChars.join("") : "00000000";

  const values: number[] = [];
  let i = 0;
  const initDigits = countConsecutiveDigits(text, 0);
  let inSubsetC =
    initDigits >= 4 ||
    (initDigits === text.length && initDigits >= 2 && initDigits % 2 === 0);

  values.push(inSubsetC ? 105 : 104); // Start C or Start B

  while (i < text.length) {
    if (inSubsetC) {
      const d = countConsecutiveDigits(text, i);
      if (d >= 2) {
        values.push(Number(text.slice(i, i + 2)));
        i += 2;
      } else {
        values.push(100); // Code B latch
        inSubsetC = false;
      }
    } else {
      const d = countConsecutiveDigits(text, i);
      if (d >= 4) {
        values.push(99); // Code C latch
        inSubsetC = true;
      } else {
        values.push(text.charCodeAt(i) - 32);
        i += 1;
      }
    }
  }

  let checksum = values[0];
  for (let k = 1; k < values.length; k++) {
    checksum += values[k] * k;
  }
  values.push(checksum % 103); // Check digit
  values.push(106); // Stop

  const quietZone = 10;
  let cursor = quietZone;
  const bars: Array<{ x: number; w: number }> = [];

  for (const symIdx of values) {
    const pattern = CODE128_PATTERNS[symIdx];
    for (let j = 0; j < pattern.length; j++) {
      const width = Number(pattern[j]);
      if (j % 2 === 0) {
        bars.push({ x: cursor, w: width });
      }
      cursor += width;
    }
  }

  return {
    bars,
    totalWidth: cursor + quietZone,
    normalizedText: text,
  };
}

export function encodeBarcode(
  value: string,
  symbology: BarcodeSymbology = "code128"
): EncodedBarcode {
  return symbology === "code39" ? encodeCode39(value) : encodeCode128Auto(value);
}

export function buildBarcodeSvgMarkup(
  value: string,
  options?: {
    symbology?: BarcodeSymbology;
    height?: number;
    color?: string;
    className?: string;
  }
): string {
  const symbology = options?.symbology ?? "code128";
  const height = options?.height ?? 44;
  const color = options?.color ?? "#09090b";
  const encoded = encodeBarcode(value, symbology);

  const rects = encoded.bars
    .map((b) => `<rect x="${b.x}" y="0" width="${b.w}" height="${height}" fill="${color}" />`)
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${encoded.totalWidth} ${height}" preserveAspectRatio="none" style="width:100%;height:${height}px;display:block;shape-rendering:crispEdges;"${options?.className ? ` class="${options.className}"` : ""}>${rects}</svg>`;
}
