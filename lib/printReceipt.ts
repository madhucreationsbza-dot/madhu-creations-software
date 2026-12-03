import { SettledBill } from "./salesTypes";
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

export async function printThermalReceipt(bill: SettledBill): Promise<void> {
  const hardwareConnected = isHardwarePrinterConnected();
  // Open browser print popup synchronously before awaits so browsers never block the user gesture
  const preOpenedWindow = !hardwareConnected
    ? window.open("", "_blank", "width=420,height=650")
    : null;

  if (!hardwareConnected && !preOpenedWindow) {
    alert("Please allow popups to print receipt");
    return;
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

  const itemsHtml = bill.items
    .map((item) => {
      const metaParts: string[] = [];
      if (thermal.showItemBarcode && item.barcode) metaParts.push(`BC: ${escapeHtml(item.barcode)}`);
      if (thermal.showStaffName) {
        metaParts.push(`Staff: ${escapeHtml(item.employeeName || "General")} (${escapeHtml(item.employeeId || "—")})`);
      }

      return `
      <tr style="border-bottom: 1px dashed #e2e8f0;">
        <td style="padding: 4px 0; font-weight: 600; font-size: 11px;">
          ${escapeHtml(item.title)}
          ${
            metaParts.length > 0
              ? `<div style="font-size: 9px; color: #64748b; font-weight: 400;">${metaParts.join(" • ")}</div>`
              : ""
          }
        </td>
        <td style="padding: 4px 0; text-align: center; font-size: 11px;">${item.quantity}</td>
        <td style="padding: 4px 0; text-align: right; font-size: 11px;">₹${item.price.toFixed(2)}</td>
        <td style="padding: 4px 0; text-align: right; font-size: 11px; font-weight: 600;">₹${item.total.toFixed(2)}</td>
      </tr>
    `;
    })
    .join("");

  const paymentBreakdown =
    bill.paymentMethod === "split" && bill.paymentSplit
      ? `
      <div style="margin-top: 4px; font-size: 10px; color: #475569; padding-left: 8px;">
        <div>Cash: ₹${(bill.paymentSplit.cash || 0).toFixed(2)}</div>
        <div>UPI: ₹${(bill.paymentSplit.upi || 0).toFixed(2)}</div>
        <div>Card: ₹${(bill.paymentSplit.card || 0).toFixed(2)}</div>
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
            <td>Subtotal:</td>
            <td class="text-right">₹${bill.subtotal.toFixed(2)}</td>
          </tr>
          ${
            bill.discountAmount > 0
              ? `
            <tr style="color: #15803d;">
              <td>Discount (${escapeHtml(bill.couponCode || "Applied")}):</td>
              <td class="text-right">-₹${bill.discountAmount.toFixed(2)}</td>
            </tr>
          `
              : ""
          }
          ${
            (bill.exchangeAmount || 0) > 0
              ? `
            <tr style="color: #1d4ed8;">
              <td>Exchange (${escapeHtml(bill.exchangeNo || bill.exchangeBillNo || "Credit")}):</td>
              <td class="text-right">-₹${(bill.exchangeAmount || 0).toFixed(2)}</td>
            </tr>
          `
              : ""
          }
          ${
            thermal.showTaxBreakdown
              ? `
          <tr>
            <td>GST (Included):</td>
            <td class="text-right">₹${bill.taxAmount.toFixed(2)}</td>
          </tr>`
              : ""
          }
        </table>

        <div class="double-line"></div>

        <div style="display: flex; justify-content: space-between; align-items: baseline; font-size: 15px; font-weight: 800;">
          <span>NET PAYABLE:</span>
          <span>₹${bill.totalAmount.toFixed(2)}</span>
        </div>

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

  const itemsRows = bill.items
    .map((item, idx) => {
      const detailParts: string[] = [];
      if (invoice.showBarcodeAndSku) {
        detailParts.push(`Barcode: ${escapeHtml(item.barcode || "—")}`);
        detailParts.push(`SKU: ${escapeHtml(item.sku || "—")}`);
      }
      if (invoice.showStaffAttribution) {
        detailParts.push(
          `Attributed Staff: ${escapeHtml(item.employeeName || "General")} (${escapeHtml(item.employeeId || "—")})`
        );
      }

      return `
      <tr style="border-bottom: 1px solid #e2e8f0;">
        <td style="padding: 8px; text-align: center;">${idx + 1}</td>
        <td style="padding: 8px;">
          <div style="font-weight: 600; color: #0f172a;">${escapeHtml(item.title)}</div>
          ${
            detailParts.length > 0
              ? `<div style="font-size: 11px; color: #64748b;">${detailParts.join(" | ")}</div>`
              : ""
          }
        </td>
        <td style="padding: 8px; text-align: center;">${item.quantity}</td>
        <td style="padding: 8px; text-align: right;">₹${item.price.toFixed(2)}</td>
        ${
          invoice.showDiscountColumn
            ? `<td style="padding: 8px; text-align: right;">${item.discount > 0 ? `₹${item.discount.toFixed(2)}` : "—"}</td>`
            : ""
        }
        <td style="padding: 8px; text-align: right; font-weight: 600;">₹${item.total.toFixed(2)}</td>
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
                <th style="width: 60px; text-align: center;">Qty</th>
                <th style="width: 90px; text-align: right;">Unit Price</th>
                ${invoice.showDiscountColumn ? `<th style="width: 80px; text-align: right;">Discount</th>` : ""}
                <th style="width: 100px; text-align: right;">Total Amount</th>
              </tr>
            </thead>
            <tbody>
              ${itemsRows}
            </tbody>
          </table>

          <!-- Totals Calculation -->
          <div style="display: flex; justify-content: flex-end; margin-top: 16px;">
            <div style="width: 320px;" class="summary-card">
              <div style="display: flex; justify-content: space-between; padding: 4px 0;">
                <span style="color: #64748b;">Subtotal (${bill.totalQuantity} items):</span>
                <span style="font-weight: 600;">₹${bill.subtotal.toFixed(2)}</span>
              </div>
              ${
                bill.discountAmount > 0
                  ? `
                <div style="display: flex; justify-content: space-between; padding: 4px 0; color: #15803d;">
                  <span>Discount (${escapeHtml(bill.couponCode || "Coupon")}):</span>
                  <span style="font-weight: 600;">-₹${bill.discountAmount.toFixed(2)}</span>
                </div>
              `
                  : ""
              }
              ${
                (bill.exchangeAmount || 0) > 0
                  ? `
                <div style="display: flex; justify-content: space-between; padding: 4px 0; color: #1d4ed8;">
                  <span>Exchange (${escapeHtml(bill.exchangeNo || bill.exchangeBillNo || "Credit")}):</span>
                  <span style="font-weight: 600;">-₹${(bill.exchangeAmount || 0).toFixed(2)}</span>
                </div>
              `
                  : ""
              }
              <div style="display: flex; justify-content: space-between; padding: 4px 0;">
                <span style="color: #64748b;">${escapeHtml(invoice.gstLabel || "GST (CGST 9% + SGST 9%)")}:</span>
                <span>₹${bill.taxAmount.toFixed(2)}</span>
              </div>
              <div style="border-top: 2px solid #cbd5e1; margin-top: 6px; padding-top: 6px; display: flex; justify-content: space-between; font-size: 16px; font-weight: 800; color: #059669;">
                <span>Total Amount:</span>
                <span>₹${bill.totalAmount.toFixed(2)}</span>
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
