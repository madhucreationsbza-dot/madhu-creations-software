import { SettledBill, formatCleanNumber } from "./salesTypes";
import { computeBillDiscountSummary as getBillDiscountSummary } from "./invoiceSummary";
import {
  formatBusinessAddressLine,
  getStoreSettings,
  loadStoreSettingsFromFirestore,
} from "./storeSettings";
import {
  EscPosReceiptConfig,
  PaperWidth,
  buildEscPosReceipt,
  getPrinterState,
  isHardwarePrinterConnected,
  notifyPrintStatus,
  sendRawBytes,
} from "./thermalPrinter";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function fmtBillPrice(amount: number): string {
  return formatCleanNumber(amount);
}

function fmtSignedRupees(amount: number): string {
  const n = Number(amount) || 0;
  return n < 0 ? `-₹${formatCleanNumber(Math.abs(n))}` : `₹${formatCleanNumber(n)}`;
}

interface ThermalLogoAssets {
  dataUrl: string | null;
  logoRaster: { widthBytes: number; height: number; data: Uint8Array } | null;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Invalid image data"));
    };
    reader.onerror = () => reject(new Error("Failed to read image blob"));
    reader.readAsDataURL(blob);
  });
}

async function fetchLogoBlob(logoUrl: string): Promise<Blob | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    // Use same-origin proxy for ImageKit URLs to bypass Chrome's cached CORS mismatch
    if (logoUrl.startsWith("https://")) {
      try {
        const parsed = new URL(logoUrl);
        const host = parsed.hostname.toLowerCase();
        if (host === "ik.imagekit.io" || host.endsWith(".imagekit.io")) {
          const proxyRes = await fetch(`/api/image-proxy?url=${encodeURIComponent(logoUrl)}`, {
            signal: controller.signal,
          });
          if (proxyRes.ok) {
            return await proxyRes.blob();
          }
        }
      } catch {
        // Fall through to direct fetch
      }
    }

    const directRes = await fetch(logoUrl, { mode: "cors", cache: "no-store", signal: controller.signal });
    if (directRes.ok) {
      return await directRes.blob();
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function renderDataUrlToEscPosRaster(
  dataUrl: string,
  paperWidth: PaperWidth
): Promise<{ widthBytes: number; height: number; data: Uint8Array } | null> {
  if (typeof document === "undefined") return null;

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const maxWidth = paperWidth === "58mm" ? 352 : 512;
        const maxHeight = paperWidth === "58mm" ? 150 : 200;
        const naturalW = img.naturalWidth || img.width || 160;
        const naturalH = img.naturalHeight || img.height || 64;
        const scale = Math.min(maxWidth / naturalW, maxHeight / naturalH, 3);

        const drawW = Math.max(32, Math.round(naturalW * scale));
        const drawH = Math.max(32, Math.round(naturalH * scale));
        // ESC/POS raster line width must be a multiple of 8 dots
        const alignedW = Math.ceil(drawW / 8) * 8;

        const canvas = document.createElement("canvas");
        canvas.width = alignedW;
        canvas.height = drawH;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) {
          resolve(null);
          return;
        }

        // Composite transparent logos onto solid white thermal background
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, alignedW, drawH);
        const offsetX = Math.floor((alignedW - drawW) / 2);
        ctx.drawImage(img, offsetX, 0, drawW, drawH);

        const widthBytes = alignedW / 8;
        const imgData = ctx.getImageData(0, 0, alignedW, drawH).data;
        const out = new Uint8Array(widthBytes * drawH);

        for (let y = 0; y < drawH; y++) {
          for (let x = 0; x < alignedW; x++) {
            const idx = (y * alignedW + x) * 4;
            const lum = imgData[idx] * 0.299 + imgData[idx + 1] * 0.587 + imgData[idx + 2] * 0.114;
            if (lum < 170) {
              out[y * widthBytes + (x >> 3)] |= 0x80 >> (x & 7);
            }
          }
        }

        resolve({ widthBytes, height: drawH, data: out });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

async function loadThermalLogoAssets(
  logoUrl: string,
  paperWidth: PaperWidth
): Promise<ThermalLogoAssets> {
  if (!logoUrl) return { dataUrl: null, logoRaster: null };

  if (logoUrl.startsWith("data:")) {
    const logoRaster = await renderDataUrlToEscPosRaster(logoUrl, paperWidth);
    return { dataUrl: logoUrl, logoRaster };
  }

  const blob = await fetchLogoBlob(logoUrl);
  if (!blob) return { dataUrl: null, logoRaster: null };

  try {
    const dataUrl = await blobToDataUrl(blob);
    const logoRaster = await renderDataUrlToEscPosRaster(dataUrl, paperWidth);
    return { dataUrl, logoRaster };
  } catch {
    return { dataUrl: null, logoRaster: null };
  }
}

export async function printThermalReceipt(
  bill: SettledBill,
  existingWindow: Window | null = null
): Promise<void> {
  const hardwareConnected = isHardwarePrinterConnected();
  // Open browser print popup synchronously before awaits so browsers never block the user gesture
  const preOpenedWindow = existingWindow
    ? existingWindow
    : !hardwareConnected
      ? window.open("", "_blank", "width=420,height=650")
      : null;

  if (!hardwareConnected && !preOpenedWindow) {
    alert("Please allow popups to print receipt");
    return;
  }

  if (hardwareConnected && existingWindow && !existingWindow.closed) {
    existingWindow.close();
  }

  if (preOpenedWindow) {
    preOpenedWindow.document.open();
    preOpenedWindow.document.write(
      "<!DOCTYPE html><html><body style='font-family:monospace;padding:16px;font-size:12px;'>Preparing receipt...</body></html>"
    );
  }

  await loadStoreSettingsFromFirestore();

  const printerState = getPrinterState();
  const settings = getStoreSettings();
  const { profile, thermal } = settings;

  const receiptHeaderName = thermal.headerTitle.trim() || profile.businessName.trim() || "Madhu Creations";
  const addressLine = formatBusinessAddressLine(profile);
  const paperWidth = thermal.paperWidth || printerState.paperWidth;
  const autoCutter = thermal.autoCutter || printerState.autoCutter;

  const activeLogoUrl = thermal.showLogo !== false ? thermal.logoUrl?.trim() || "" : "";
  const logoAssets = activeLogoUrl
    ? await loadThermalLogoAssets(activeLogoUrl, paperWidth)
    : { dataUrl: null, logoRaster: null };

  const escConfig: EscPosReceiptConfig = {
    businessName: receiptHeaderName,
    tagline: profile.tagline,
    address: addressLine,
    mobile: profile.mobile,
    email: profile.email,
    gstNumber: profile.gstNumber,
    showTagline: thermal.showTagline,
    showAddress: thermal.showAddress,
    showMobile: thermal.showMobile,
    showEmail: thermal.showEmail,
    showGstNumber: thermal.showGstNumber,
    showCustomerDetails: thermal.showCustomerDetails,
    showItemBarcode: thermal.showItemBarcode,
    showStaffName: thermal.showStaffName,
    showTaxBreakdown: thermal.showTaxBreakdown,
    showPaymentMode: thermal.showPaymentMode,
    footerGreeting: thermal.footerGreeting,
    returnPolicy: thermal.returnPolicy,
    terminalTag: thermal.terminalTag,
    logoRaster: logoAssets.logoRaster,
  };

  if (hardwareConnected) {
    try {
      const escPosBytes = buildEscPosReceipt(bill, paperWidth, autoCutter, escConfig);
      await sendRawBytes(escPosBytes);
      notifyPrintStatus({
        type: "success",
        message: `Printed ${bill.billNo} on ${printerState.deviceName} (${
          printerState.method === "bluetooth" ? "Web Bluetooth" : "WebUSB"
        })`,
      });
      return;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to print to connected printer";
      notifyPrintStatus({
        type: "error",
        message: `Hardware print failed: ${msg}. Falling back to browser print.`,
      });
    }
  }

  const is58mm = paperWidth === "58mm";
  const printWindow = preOpenedWindow || window.open("", "_blank", "width=420,height=650");
  if (!printWindow) {
    alert("Please allow popups to print receipt");
    return;
  }

  const billSummary = getBillDiscountSummary(bill);

  const itemsHtml = bill.items
    .map((item) => {
      const qty = Math.max(1, Number(item.quantity) || 1);
      const isRet = item.lineType === "return";
      const isExc = item.lineType === "exchange";
      const listUnit =
        typeof item.listPrice === "number" && item.listPrice > 0
          ? item.listPrice
          : item.price;
      const lineDisc =
        isRet || isExc
          ? 0
          : Math.max(0, listUnit - item.price) * qty + (Number(item.discount) || 0);
      const lineAddDisc = isRet || isExc ? 0 : Math.max(0, Number(item.additionalDiscount) || 0);
      const typeTag = isRet ? "[RETURN] " : isExc ? "[EXCHANGE] " : "";
      const staffPrefix = !isRet && !isExc && item.employeeId ? `[${escapeHtml(item.employeeId)}] ` : "";

      const metaParts: string[] = [];
      if (!isRet && !isExc) {
        metaParts.push(`MRP: ₹${fmtBillPrice(listUnit)}`);
        metaParts.push(`Disc: -₹${fmtBillPrice(lineDisc)}`);
        if (lineAddDisc > 0) metaParts.push(`Add.Dis: -₹${fmtBillPrice(lineAddDisc)}`);
      }
      if (thermal.showItemBarcode && item.barcode) metaParts.push(`BC: ${escapeHtml(item.barcode)}`);

      return `
      <tr style="border-bottom: 1px dashed #e2e8f0;">
        <td style="padding: 4px 0; font-weight: 600; font-size: 11px; ${isRet || isExc ? "color: #991b1b;" : ""}">
          ${typeTag}${staffPrefix}${escapeHtml(item.title)}
          <div style="font-size: 9px; color: #64748b; font-weight: 400;">${metaParts.join(" • ")}</div>
        </td>
        <td style="padding: 4px 0; text-align: center; font-size: 11px;">${item.quantity}</td>
        <td style="padding: 4px 0; text-align: right; font-size: 11px;">₹${fmtBillPrice(item.price)}</td>
        <td style="padding: 4px 0; text-align: right; font-size: 11px; font-weight: 600; ${isRet || isExc ? "color: #991b1b;" : ""}">${fmtSignedRupees(item.total)}</td>
      </tr>
    `;
    })
    .join("");

  const paymentBreakdown =
    bill.paymentMethod === "split" && bill.paymentSplit
      ? `
      <div style="margin-top: 4px; font-size: 10px; color: #475569; padding-left: 8px;">
        <div>Cash: ₹${fmtBillPrice(bill.paymentSplit.cash || 0)}</div>
        <div>UPI: ₹${fmtBillPrice(bill.paymentSplit.upi || 0)}</div>
        <div>Card: ₹${fmtBillPrice(bill.paymentSplit.card || 0)}</div>
      </div>
    `
      : "";

  const contactParts: string[] = [];
  if (thermal.showMobile && profile.mobile) contactParts.push(`Ph: ${escapeHtml(profile.mobile)}`);
  if (thermal.showGstNumber && profile.gstNumber) contactParts.push(`GSTIN: ${escapeHtml(profile.gstNumber)}`);

  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <title>Receipt - ${escapeHtml(bill.billNo)}</title>
        <meta charset="utf-8" />
        <style>
          @page {
            size: ${is58mm ? "58mm" : "80mm"} auto;
            margin: 0;
          }
          body {
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", monospace;
            width: ${is58mm ? "54mm" : "76mm"};
            margin: 0 auto;
            padding: 8px 4px;
            color: #0f172a;
            font-size: 11px;
            line-height: 1.35;
          }
          .text-center { text-align: center; }
          .text-right { text-align: right; }
          .bold { font-weight: 700; }
          .dashed-line {
            border-top: 1px dashed #94a3b8;
            margin: 6px 0;
          }
          .double-line {
            border-top: 2px solid #0f172a;
            margin: 6px 0;
          }
          table { width: 100%; border-collapse: collapse; }
          th { font-size: 10px; text-transform: uppercase; color: #475569; padding-bottom: 4px; }
          @media print {
            body { width: 100%; }
          }
        </style>
      </head>
      <body>
        <div class="text-center">
          ${
            activeLogoUrl
              ? `<div style="margin-bottom: 8px;"><img src="${escapeHtml(
                  logoAssets.dataUrl || activeLogoUrl
                )}" alt="Store Logo" onerror="this.style.display='none'" style="width: ${
                  is58mm ? "48mm" : "66mm"
                }; max-width: 100%; height: auto; max-height: ${
                  is58mm ? "84px" : "112px"
                }; object-fit: contain; display: block; margin: 0 auto; -webkit-print-color-adjust: exact; print-color-adjust: exact;" /></div>`
              : ""
          }
          <div style="font-size: 16px; font-weight: 800; letter-spacing: 0.5px;">${escapeHtml(
            receiptHeaderName.toUpperCase()
          )}</div>
          ${
            thermal.showTagline && profile.tagline
              ? `<div style="font-size: 10px; color: #475569;">${escapeHtml(profile.tagline.toUpperCase())}</div>`
              : ""
          }
          ${
            thermal.showAddress && addressLine
              ? `<div style="font-size: 9px; margin-top: 2px;">${escapeHtml(addressLine)}</div>`
              : ""
          }
          ${
            contactParts.length > 0
              ? `<div style="font-size: 9px;">${contactParts.join(" • ")}</div>`
              : ""
          }
          ${
            thermal.showEmail && profile.email
              ? `<div style="font-size: 9px;">Email: ${escapeHtml(profile.email)}</div>`
              : ""
          }
        </div>

        <div class="dashed-line"></div>

        ${
          bill.billType === "return" || bill.billType === "exchange"
            ? `<div class="text-center bold" style="font-size: 12px; letter-spacing: 0.6px; margin-bottom: 4px; padding: 2px 0; border-bottom: 1px dashed #94a3b8;">
                ${bill.billType === "exchange" ? "EXCHANGE CREDIT BILL" : "RETURN BILL"}
              </div>`
            : ""
        }

        <div style="display: flex; justify-content: space-between; font-size: 10px;">
          <span><strong>Bill No:</strong> ${escapeHtml(bill.billNo)}</span>
          <span><strong>Date:</strong> ${new Date(bill.timestamp || Date.now()).toLocaleDateString("en-IN")}</span>
        </div>
        <div style="display: flex; justify-content: space-between; font-size: 10px; margin-top: 2px;">
          <span><strong>Time:</strong> ${new Date(bill.timestamp || Date.now()).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</span>
          <span><strong>Lane:</strong> POS-01</span>
        </div>

        ${
          thermal.showCustomerDetails
            ? bill.customer
              ? `
          <div style="margin-top: 4px; padding: 4px; background: #f8fafc; border-radius: 4px; font-size: 10px;">
            <strong>Customer:</strong> ${escapeHtml(bill.customer.customerName)} (${escapeHtml(bill.customer.mobile)})
          </div>
        `
              : `<div style="font-size: 10px; color: #64748b; margin-top: 2px;">Customer: Walk-in Retail Buyer</div>`
            : ""
        }

        <div class="dashed-line"></div>

        <table>
          <thead>
            <tr style="border-bottom: 1px solid #cbd5e1;">
              <th style="text-align: left;">Item</th>
              <th style="text-align: center;">Qty</th>
              <th style="text-align: right;">Rate</th>
              <th style="text-align: right;">Amount</th>
            </tr>
          </thead>
          <tbody>
            ${itemsHtml}
          </tbody>
        </table>

        <div class="dashed-line"></div>

        <table style="font-size: 11px;">
          <tr>
            <td>Items Count / Total Qty:</td>
            <td class="text-right bold">${bill.itemCount} Items / ${bill.totalQuantity} Pcs</td>
          </tr>
          <tr>
            <td class="bold">Subtotal:</td>
            <td class="text-right bold">₹${fmtBillPrice(billSummary.grossSubtotal)}</td>
          </tr>
          <tr style="color: #15803d;">
            <td>Item Discount:</td>
            <td class="text-right">${billSummary.itemDiscountTotal > 0 ? `-₹${fmtBillPrice(billSummary.itemDiscountTotal)}` : "₹0"}</td>
          </tr>
          <tr style="color: #15803d;">
            <td>Additional Discount:</td>
            <td class="text-right">${billSummary.additionalDiscount > 0 ? `-₹${fmtBillPrice(billSummary.additionalDiscount)}` : "₹0"}</td>
          </tr>
          <tr style="color: #15803d;">
            <td>Customer Discount:</td>
            <td class="text-right">${billSummary.customerDiscount > 0 ? `-₹${fmtBillPrice(billSummary.customerDiscount)}` : "₹0"}</td>
          </tr>
          <tr style="color: #15803d;">
            <td>Coupon Discount${bill.couponCode ? ` (${escapeHtml(bill.couponCode)})` : ""}:</td>
            <td class="text-right">${billSummary.couponDiscount > 0 ? `-₹${fmtBillPrice(billSummary.couponDiscount)}` : "₹0"}</td>
          </tr>
          <tr style="color: #15803d; font-weight: 700;">
            <td>Total Discount:</td>
            <td class="text-right">${billSummary.totalDiscount > 0 ? `-₹${fmtBillPrice(billSummary.totalDiscount)}` : "₹0"}</td>
          </tr>
          ${
            billSummary.returnDeduction > 0
              ? `
            <tr style="color: #991b1b;">
              <td>Return Items Less:</td>
              <td class="text-right">-₹${fmtBillPrice(billSummary.returnDeduction)}</td>
            </tr>
          `
              : ""
          }
          ${
            billSummary.exchangeItemDeduction > 0
              ? `
            <tr style="color: #312e81;">
              <td>Exchange Items Less:</td>
              <td class="text-right">-₹${fmtBillPrice(billSummary.exchangeItemDeduction)}</td>
            </tr>
          `
              : ""
          }
          ${
            (bill.exchangeAmount || 0) > 0
              ? `
            <tr style="color: #1d4ed8;">
              <td>Exchange (${escapeHtml(bill.exchangeNo || bill.exchangeBillNo || "Credit")}):</td>
              <td class="text-right">-₹${fmtBillPrice(bill.exchangeAmount || 0)}</td>
            </tr>
          `
              : ""
          }
        </table>

        <div class="double-line"></div>

        <div style="display: flex; justify-content: space-between; align-items: baseline; font-size: 15px; font-weight: 800; ${bill.totalAmount < 0 ? "color: #991b1b;" : ""}">
          <span>${bill.billType === "exchange" ? "EXCHANGE VALUE:" : bill.billType === "return" ? "RETURN TOTAL:" : bill.totalAmount < 0 ? "REFUND TO CUSTOMER:" : "NET PAYABLE:"}</span>
          <span>${fmtSignedRupees(bill.totalAmount)}</span>
        </div>
        ${
          bill.billType === "exchange"
            ? `<div class="text-center" style="font-size: 9.5px; color: #1d4ed8; font-weight: 600; margin-top: 2px;">
                Redeemable on next bill via Customer Mobile${bill.customer?.mobile ? `: ${escapeHtml(bill.customer.mobile)}` : ""}
              </div>`
            : bill.billType === "return"
              ? `<div class="text-center" style="font-size: 9.5px; color: #475569; margin-top: 2px;">
                  ${bill.reason ? `Reason: ${escapeHtml(bill.reason)}` : "(Stock & Barcode Restored)"}
                </div>`
              : bill.totalAmount < 0
                ? `<div class="text-center" style="font-size: 9.5px; color: #991b1b; font-weight: 600; margin-top: 2px;">
                    Refund Paid to Customer: ₹${fmtBillPrice(Math.abs(bill.totalAmount))}
                  </div>`
                : `<div class="text-center" style="font-size: 9.5px; color: #475569; margin-top: 2px;">
                    (Inclusive of all taxes)
                  </div>`
        }

        ${
          thermal.showPaymentMode
            ? `
        <div class="dashed-line"></div>
        <div style="font-size: 10px;">
          <div><strong>Payment Mode:</strong> <span style="text-transform: uppercase; font-weight: 700;">${escapeHtml(bill.paymentMethod)}</span></div>
          ${paymentBreakdown}
        </div>`
            : ""
        }

        <div class="dashed-line"></div>

        <div class="text-center" style="font-size: 9px; color: #475569; margin-top: 8px;">
          <div class="bold" style="font-size: 10px; color: #0f172a;">${escapeHtml(thermal.footerGreeting)}</div>
          <div>${escapeHtml(thermal.returnPolicy)}</div>
          <div style="margin-top: 4px; font-family: monospace;">${escapeHtml(thermal.terminalTag)}</div>
        </div>

        <script>
          (function() {
            var printed = false;
            function triggerPrint() {
              if (printed) return;
              printed = true;
              window.focus();
              window.print();
            }
            window.onload = function() {
              var imgs = Array.prototype.slice.call(document.images || []);
              if (imgs.length === 0) {
                triggerPrint();
                return;
              }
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
                new Promise(function(res) { setTimeout(res, 2500); })
              ]).then(function() {
                setTimeout(triggerPrint, 60);
              });
            };
          })();
        </script>
      </body>
    </html>
  `;

  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
}

export function printA4Invoice(bill: SettledBill) {
  const settings = getStoreSettings();
  const { profile, invoice } = settings;
  const businessName = profile.businessName.trim() || "Madhu Creations";
  const addressLine = formatBusinessAddressLine(profile);

  const printWindow = window.open("", "_blank", "width=850,height=900");
  if (!printWindow) {
    alert("Please allow popups to print invoice");
    return;
  }

  const a4Summary = getBillDiscountSummary(bill);

  const itemsRows = bill.items
    .map((item, idx) => {
      const qty = Math.max(1, Number(item.quantity) || 1);
      const isRet = item.lineType === "return";
      const isExc = item.lineType === "exchange";
      const listUnit =
        typeof item.listPrice === "number" && item.listPrice > 0
          ? item.listPrice
          : item.price;
      const lineDisc =
        isRet || isExc
          ? 0
          : Math.max(0, listUnit - item.price) * qty +
            (Number(item.discount) || 0) +
            (Number(item.additionalDiscount) || 0);
      const typeTag = isRet ? "[RETURN] " : isExc ? "[EXCHANGE] " : "";
      const staffPrefix = !isRet && !isExc && item.employeeId ? `[${escapeHtml(item.employeeId)}] ` : "";

      const detailParts: string[] = [];
      if (invoice.showBarcodeAndSku) {
        detailParts.push(`Barcode: ${escapeHtml(item.barcode || "—")}`);
        detailParts.push(`SKU: ${escapeHtml(item.sku || "—")}`);
      }

      return `
      <tr style="border-bottom: 1px solid #e2e8f0;">
        <td style="padding: 8px; text-align: center;">${idx + 1}</td>
        <td style="padding: 8px;">
          <div style="font-weight: 600; color: ${isRet || isExc ? "#991b1b" : "#0f172a"};">${typeTag}${staffPrefix}${escapeHtml(item.title)}</div>
          ${
            detailParts.length > 0
              ? `<div style="font-size: 11px; color: #64748b;">${detailParts.join(" | ")}</div>`
              : ""
          }
        </td>
        <td style="padding: 8px; text-align: center;">${item.quantity}</td>
        <td style="padding: 8px; text-align: right; color: #64748b;">₹${fmtBillPrice(listUnit)}</td>
        <td style="padding: 8px; text-align: right;">₹${fmtBillPrice(item.price)}</td>
        <td style="padding: 8px; text-align: right; color: #15803d;">${lineDisc > 0 ? `-₹${fmtBillPrice(lineDisc)}` : "₹0"}</td>
        <td style="padding: 8px; text-align: right; font-weight: 600; ${isRet || isExc ? "color: #991b1b;" : ""}">${fmtSignedRupees(item.total)}</td>
      </tr>
    `;
    })
    .join("");

  const termsLines = (invoice.termsAndConditions || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => `${escapeHtml(l)}<br />`)
    .join("");

  const bankBlock =
    invoice.showBankDetails && (invoice.bankName || invoice.accountNumber || invoice.ifscCode || invoice.upiId)
      ? `
        <div style="margin-top: 14px; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 12px; background: #f8fafc; font-size: 11px;">
          <div style="font-size: 10px; font-weight: 700; text-transform: uppercase; color: #64748b; margin-bottom: 4px;">
            Bank & Payment Details
          </div>
          <div style="display: flex; flex-wrap: wrap; gap: 16px; color: #334155;">
            ${invoice.bankName ? `<span><strong>Bank:</strong> ${escapeHtml(invoice.bankName)}</span>` : ""}
            ${invoice.accountNumber ? `<span><strong>A/C No:</strong> ${escapeHtml(invoice.accountNumber)}</span>` : ""}
            ${invoice.ifscCode ? `<span><strong>IFSC:</strong> ${escapeHtml(invoice.ifscCode)}</span>` : ""}
            ${invoice.upiId ? `<span><strong>UPI ID:</strong> ${escapeHtml(invoice.upiId)}</span>` : ""}
          </div>
        </div>
      `
      : "";

  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <title>${escapeHtml(invoice.invoiceHeading || "Tax Invoice")} - ${escapeHtml(bill.billNo)}</title>
        <meta charset="utf-8" />
        <style>
          @page {
            size: A4 portrait;
            margin: 12mm 15mm;
          }
          body {
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", sans-serif;
            color: #0f172a;
            font-size: 12px;
            line-height: 1.5;
            margin: 0;
            padding: 0;
          }
          .container {
            max-width: 800px;
            margin: 0 auto;
          }
          .header-box {
            display: flex;
            justify-content: space-between;
            align-items: flex-start;
            border-bottom: 2px solid #059669;
            padding-bottom: 12px;
            margin-bottom: 16px;
          }
          .company-title {
            font-size: 24px;
            font-weight: 800;
            color: #059669;
            letter-spacing: -0.5px;
          }
          .tax-badge {
            background: #ecfdf5;
            color: #065f46;
            border: 1px solid #a7f3d0;
            padding: 4px 10px;
            border-radius: 6px;
            font-size: 11px;
            font-weight: 700;
            text-transform: uppercase;
            display: inline-block;
          }
          table { width: 100%; border-collapse: collapse; }
          th {
            background: #f8fafc;
            border-bottom: 2px solid #cbd5e1;
            padding: 8px;
            font-size: 11px;
            font-weight: 700;
            text-transform: uppercase;
            color: #475569;
          }
          .summary-card {
            background: #f8fafc;
            border: 1px solid #e2e8f0;
            border-radius: 8px;
            padding: 12px;
          }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header-box">
            <div>
              <div class="company-title">${escapeHtml(businessName.toUpperCase())}</div>
              ${
                invoice.subtitle || profile.tagline
                  ? `<div style="font-weight: 600; font-size: 13px;">${escapeHtml(
                      invoice.subtitle || profile.tagline
                    )}</div>`
                  : ""
              }
              <div style="color: #64748b; font-size: 11px; margin-top: 2px;">
                ${invoice.showAddress && addressLine ? `${escapeHtml(addressLine)}<br />` : ""}
                ${
                  invoice.showEmailAndPhone
                    ? `${profile.email ? `Email: ${escapeHtml(profile.email)}` : ""}${
                        profile.email && profile.mobile ? " • " : ""
                      }${profile.mobile ? `Contact: ${escapeHtml(profile.mobile)}` : ""}<br />`
                    : ""
                }
                ${
                  invoice.showGstNumber && profile.gstNumber
                    ? `<strong>GSTIN:</strong> ${escapeHtml(profile.gstNumber)} • <strong>State:</strong> ${escapeHtml(
                        profile.state || "Telangana"
                      )}${profile.stateCode ? ` (${escapeHtml(profile.stateCode)})` : ""}`
                    : ""
                }
              </div>
            </div>
            <div style="text-align: right;">
              <div class="tax-badge">${escapeHtml(invoice.invoiceHeading || "TAX INVOICE")}</div>
              <div style="font-size: 18px; font-weight: 800; margin-top: 6px; font-family: monospace;">${escapeHtml(
                bill.billNo
              )}</div>
              <div style="font-size: 11px; color: #64748b;">
                <strong>Date:</strong> ${new Date(bill.timestamp || Date.now()).toLocaleDateString("en-IN")}<br />
                <strong>Time:</strong> ${new Date(bill.timestamp || Date.now()).toLocaleTimeString("en-IN")}<br />
                <strong>Status:</strong> COMPLETED
              </div>
            </div>
          </div>

          <!-- Bill To Details -->
          <div style="display: flex; gap: 24px; margin-bottom: 16px;">
            ${
              invoice.showCustomerDetails
                ? `
            <div style="flex: 1; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; background: #fafafa;">
              <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #64748b; margin-bottom: 4px;">
                Billed To (Customer Details)
              </div>
              ${
                bill.customer
                  ? `
                <div style="font-size: 14px; font-weight: 700; color: #0f172a;">${escapeHtml(bill.customer.customerName)}</div>
                <div style="color: #475569; font-size: 12px; margin-top: 2px;">
                  Mobile: <strong>${escapeHtml(bill.customer.mobile)}</strong><br />
                  ${bill.customer.customerCode ? `Code: ${escapeHtml(bill.customer.customerCode)}<br />` : ""}
                  ${bill.customer.address ? `Address: ${escapeHtml(bill.customer.address)}${bill.customer.city ? `, ${escapeHtml(bill.customer.city)}` : ""}<br />` : ""}
                  ${bill.customer.email ? `Email: ${escapeHtml(bill.customer.email)}<br />` : ""}
                </div>
              `
                  : `
                <div style="font-size: 13px; font-weight: 700; color: #475569;">Walk-in Customer</div>
                <div style="font-size: 11px; color: #94a3b8;">Standard Counter Retail Sale</div>
              `
              }
            </div>`
                : ""
            }

            <div style="flex: 1; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; background: #fafafa;">
              <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #64748b; margin-bottom: 4px;">
                Invoice & Payment Details
              </div>
              <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 4px; font-size: 11px;">
                <div>Payment Method:</div>
                <div style="font-weight: 700; text-transform: uppercase; color: #059669;">${escapeHtml(
                  bill.paymentMethod
                )}</div>
                <div>Store Location:</div>
                <div style="font-weight: 600;">${escapeHtml(bill.store || invoice.defaultStoreLabel || "Main Branch")}</div>
                <div>Terminal:</div>
                <div style="font-weight: 600;">${escapeHtml(invoice.terminalName || "Counter #01")}</div>
                ${
                  bill.couponCode
                    ? `<div>Coupon Applied:</div><div style="font-weight: 700; color: #15803d;">${escapeHtml(
                        bill.couponCode
                      )}</div>`
                    : ""
                }
              </div>
            </div>
          </div>

          <!-- Items Table -->
          <table>
            <thead>
              <tr>
                <th style="width: 40px; text-align: center;">#</th>
                <th style="text-align: left;">Product Description</th>
                <th style="width: 55px; text-align: center;">Qty</th>
                <th style="width: 85px; text-align: right;">List Price</th>
                <th style="width: 85px; text-align: right;">Sale Price</th>
                <th style="width: 85px; text-align: right;">Discount</th>
                <th style="width: 100px; text-align: right;">Total Amount</th>
              </tr>
            </thead>
            <tbody>
              ${itemsRows}
            </tbody>
          </table>

          <!-- Totals Calculation -->
          <div style="display: flex; justify-content: flex-end; margin-top: 16px;">
            <div style="width: 340px;" class="summary-card">
              <div style="display: flex; justify-content: space-between; padding: 4px 0;">
                <span style="font-weight: 600; color: #0f172a;">Subtotal (${bill.totalQuantity} items):</span>
                <span style="font-weight: 700;">₹${fmtBillPrice(a4Summary.grossSubtotal)}</span>
              </div>
              <div style="display: flex; justify-content: space-between; padding: 4px 0; color: #15803d;">
                <span>Item Discount:</span>
                <span style="font-weight: 600;">${a4Summary.itemDiscountTotal > 0 ? `-₹${fmtBillPrice(a4Summary.itemDiscountTotal)}` : "₹0"}</span>
              </div>
              <div style="display: flex; justify-content: space-between; padding: 4px 0; color: #15803d;">
                <span>Additional Discount:</span>
                <span style="font-weight: 600;">${a4Summary.additionalDiscount > 0 ? `-₹${fmtBillPrice(a4Summary.additionalDiscount)}` : "₹0"}</span>
              </div>
              <div style="display: flex; justify-content: space-between; padding: 4px 0; color: #15803d;">
                <span>Customer Discount:</span>
                <span style="font-weight: 600;">${a4Summary.customerDiscount > 0 ? `-₹${fmtBillPrice(a4Summary.customerDiscount)}` : "₹0"}</span>
              </div>
              <div style="display: flex; justify-content: space-between; padding: 4px 0; color: #15803d;">
                <span>Coupon Discount${bill.couponCode ? ` (${escapeHtml(bill.couponCode)})` : ""}:</span>
                <span style="font-weight: 600;">${a4Summary.couponDiscount > 0 ? `-₹${fmtBillPrice(a4Summary.couponDiscount)}` : "₹0"}</span>
              </div>
              <div style="display: flex; justify-content: space-between; padding: 4px 0; color: #15803d; font-weight: 700; border-top: 1px dashed #bbf7d0; margin-top: 2px;">
                <span>Total Discount:</span>
                <span>${a4Summary.totalDiscount > 0 ? `-₹${fmtBillPrice(a4Summary.totalDiscount)}` : "₹0"}</span>
              </div>
              ${
                a4Summary.returnDeduction > 0
                  ? `
                <div style="display: flex; justify-content: space-between; padding: 4px 0; color: #991b1b;">
                  <span>Return Items Less:</span>
                  <span style="font-weight: 600;">-₹${fmtBillPrice(a4Summary.returnDeduction)}</span>
                </div>
              `
                  : ""
              }
              ${
                a4Summary.exchangeItemDeduction > 0
                  ? `
                <div style="display: flex; justify-content: space-between; padding: 4px 0; color: #312e81;">
                  <span>Exchange Items Less:</span>
                  <span style="font-weight: 600;">-₹${fmtBillPrice(a4Summary.exchangeItemDeduction)}</span>
                </div>
              `
                  : ""
              }
              ${
                (bill.exchangeAmount || 0) > 0
                  ? `
                <div style="display: flex; justify-content: space-between; padding: 4px 0; color: #1d4ed8;">
                  <span>Exchange (${escapeHtml(bill.exchangeNo || bill.exchangeBillNo || "Credit")}):</span>
                  <span style="font-weight: 600;">-₹${fmtBillPrice(bill.exchangeAmount || 0)}</span>
                </div>
              `
                  : ""
              }
              <div style="border-top: 2px solid #cbd5e1; margin-top: 6px; padding-top: 6px; display: flex; justify-content: space-between; font-size: 16px; font-weight: 800; color: ${bill.totalAmount < 0 ? "#991b1b" : "#059669"};">
                <span>${bill.totalAmount < 0 ? "Refund to Customer:" : "Net Payable:"}</span>
                <span>${fmtSignedRupees(bill.totalAmount)}</span>
              </div>
              <div style="text-align: right; font-size: 10px; color: ${bill.totalAmount < 0 ? "#991b1b" : "#64748b"}; margin-top: 2px;">
                ${bill.totalAmount < 0 ? `(Cash Refunded: ₹${fmtBillPrice(Math.abs(bill.totalAmount))})` : "(Inclusive of all taxes)"}
              </div>
              <div style="border-top: 1px dashed #cbd5e1; margin-top: 6px; padding-top: 6px; display: flex; justify-content: space-between; font-size: 11px;">
                <span style="color: #64748b;">Payment Mode:</span>
                <span style="font-weight: 700; text-transform: uppercase;">${escapeHtml(bill.paymentMethod)}</span>
              </div>
            </div>
          </div>

          ${bankBlock}

          <!-- Terms & Footer -->
          <div style="margin-top: 28px; border-top: 1px solid #e2e8f0; padding-top: 12px; display: flex; justify-content: space-between; align-items: flex-end;">
            <div style="font-size: 10px; color: #64748b; max-width: 450px;">
              ${
                termsLines
                  ? `<strong>Terms & Conditions:</strong><br />${termsLines}`
                  : ""
              }
            </div>
            ${
              invoice.showSignatory
                ? `
            <div style="text-align: center;">
              <div style="height: 40px;"></div>
              <div style="border-top: 1px solid #94a3b8; width: 160px; font-size: 11px; font-weight: 700; padding-top: 4px;">
                ${escapeHtml(invoice.signatoryLabel || "Authorized Signatory")}
              </div>
            </div>`
                : ""
            }
          </div>
        </div>

        <script>
          (function() {
            var printed = false;
            function triggerPrint() {
              if (printed) return;
              printed = true;
              window.focus();
              window.print();
            }
            window.onload = function() {
              var imgs = Array.prototype.slice.call(document.images || []);
              if (imgs.length === 0) {
                triggerPrint();
                return;
              }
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
                new Promise(function(res) { setTimeout(res, 2500); })
              ]).then(function() {
                setTimeout(triggerPrint, 60);
              });
            };
          })();
        </script>
      </body>
    </html>
  `;

  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
}
