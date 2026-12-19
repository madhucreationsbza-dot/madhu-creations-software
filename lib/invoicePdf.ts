"use client";

import { jsPDF } from "jspdf";
import { computeBillDiscountSummary } from "./invoiceSummary";
import { formatCleanNumber, type SettledBill } from "./salesTypes";
import { formatBusinessAddressLine, type StoreSettings } from "./storeSettingsTypes";

function fmtRs(amount: number): string {
  const n = Number(amount) || 0;
  return n < 0 ? `-Rs.${formatCleanNumber(Math.abs(n))}` : `Rs.${formatCleanNumber(n)}`;
}

async function normalizeLogoToPng(
  logoDataUrl: string | null | undefined
): Promise<{ pngUrl: string; width: number; height: number } | null> {
  if (!logoDataUrl || typeof document === "undefined") return null;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width || 160;
        const h = img.naturalHeight || img.height || 64;
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve({ pngUrl: canvas.toDataURL("image/png"), width: w, height: h });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = logoDataUrl;
  });
}

export function downloadA4InvoicePdf(bill: SettledBill, settings: StoreSettings): void {
  const { profile, invoice } = settings;
  const businessName = (profile.businessName || "Madhu Creations").trim();
  const addressLine = formatBusinessAddressLine(profile);
  const summary = computeBillDiscountSummary(bill);

  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  const pageW = 210;
  const margin = 14;
  const contentW = pageW - margin * 2;
  let y = 16;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > 282) {
      doc.addPage();
      y = 16;
    }
  };

  // Top Business Header
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.setTextColor(5, 150, 105);
  doc.text(businessName.toUpperCase(), margin, y);

  // Right Invoice Badge & Bill No
  const headingText = (invoice.invoiceHeading || "TAX INVOICE").toUpperCase();
  doc.setFillColor(236, 253, 245);
  doc.setDrawColor(167, 243, 208);
  doc.roundedRect(pageW - margin - 46, y - 5.5, 46, 7, 1.5, 1.5, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(6, 95, 70);
  doc.text(headingText, pageW - margin - 23, y - 0.8, { align: "center" });

  let leftY = y + 5.5;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  if (invoice.subtitle || profile.tagline) {
    doc.text(invoice.subtitle || profile.tagline, margin, leftY);
    leftY += 4.2;
  }
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  if (invoice.showAddress && addressLine) {
    const addrLines = doc.splitTextToSize(addressLine, 105) as string[];
    doc.text(addrLines, margin, leftY);
    leftY += addrLines.length * 3.8;
  }
  if (invoice.showEmailAndPhone) {
    const contactParts = [
      profile.email ? `Email: ${profile.email}` : "",
      profile.mobile ? `Contact: ${profile.mobile}` : "",
    ].filter(Boolean);
    if (contactParts.length > 0) {
      doc.text(contactParts.join(" | "), margin, leftY);
      leftY += 3.8;
    }
  }
  if (invoice.showGstNumber && profile.gstNumber) {
    doc.text(
      `GSTIN: ${profile.gstNumber} | State: ${profile.state || "Telangana"}${profile.stateCode ? ` (${profile.stateCode})` : ""}`,
      margin,
      leftY
    );
    leftY += 3.8;
  }

  let rightY = y + 6.5;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text(String(bill.billNo || ""), pageW - margin, rightY, { align: "right" });
  rightY += 4.5;

  const billDateObj = new Date(bill.timestamp || bill.date || Date.now());
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text(`Date: ${billDateObj.toLocaleDateString("en-IN")}`, pageW - margin, rightY, {
    align: "right",
  });
  rightY += 3.8;
  doc.text(`Time: ${billDateObj.toLocaleTimeString("en-IN")}`, pageW - margin, rightY, {
    align: "right",
  });
  rightY += 3.8;
  doc.text("Status: COMPLETED", pageW - margin, rightY, { align: "right" });

  y = Math.max(leftY, rightY) + 3;
  doc.setDrawColor(5, 150, 105);
  doc.setLineWidth(0.6);
  doc.line(margin, y, pageW - margin, y);
  y += 5;

  // Customer & Payment Cards
  const hasCustBox = invoice.showCustomerDetails;
  const boxGap = 6;
  const boxW = hasCustBox ? (contentW - boxGap) / 2 : contentW;
  const boxH = 26;

  doc.setLineWidth(0.25);
  if (hasCustBox) {
    doc.setFillColor(250, 250, 250);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(margin, y, boxW, boxH, 1.5, 1.5, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text("BILLED TO (CUSTOMER DETAILS)", margin + 3, y + 4.5);

    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    if (bill.customer) {
      doc.text(bill.customer.customerName || "Customer", margin + 3, y + 9.5);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(71, 85, 105);
      let cy = y + 13.8;
      if (bill.customer.mobile) {
        doc.text(`Mobile: ${bill.customer.mobile}`, margin + 3, cy);
        cy += 3.8;
      }
      if (bill.customer.customerCode) {
        doc.text(`Code: ${bill.customer.customerCode}`, margin + 3, cy);
        cy += 3.8;
      }
      if (bill.customer.address) {
        const custAddr = `${bill.customer.address}${bill.customer.city ? `, ${bill.customer.city}` : ""}`;
        doc.text(doc.splitTextToSize(custAddr, boxW - 6)[0] || "", margin + 3, cy);
      }
    } else {
      doc.text("Walk-in Customer", margin + 3, y + 9.5);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(148, 163, 184);
      doc.text("Standard Counter Retail Sale", margin + 3, y + 14);
    }
  }

  const rightBoxX = hasCustBox ? margin + boxW + boxGap : margin;
  doc.setFillColor(250, 250, 250);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(rightBoxX, y, boxW, boxH, 1.5, 1.5, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text("INVOICE & PAYMENT DETAILS", rightBoxX + 3, y + 4.5);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text("Payment Method:", rightBoxX + 3, y + 10);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(5, 150, 105);
  doc.text(String(bill.paymentMethod || "CASH").toUpperCase(), rightBoxX + 38, y + 10);

  doc.setFont("helvetica", "normal");
  doc.setTextColor(71, 85, 105);
  doc.text("Store Location:", rightBoxX + 3, y + 14.5);
  doc.setTextColor(15, 23, 42);
  doc.text(bill.store || invoice.defaultStoreLabel || "Main Branch", rightBoxX + 38, y + 14.5);

  doc.setTextColor(71, 85, 105);
  doc.text("Terminal:", rightBoxX + 3, y + 19);
  doc.setTextColor(15, 23, 42);
  doc.text(invoice.terminalName || "Counter #01", rightBoxX + 38, y + 19);

  if (bill.couponCode) {
    doc.setTextColor(71, 85, 105);
    doc.text("Coupon Applied:", rightBoxX + 3, y + 23.5);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(21, 128, 61);
    doc.text(bill.couponCode, rightBoxX + 38, y + 23.5);
  }

  y += boxH + 6;

  // Table Columns: # | Product | Qty | List | Sale | Disc | Total
  const cols = {
    sno: margin,
    title: margin + 10,
    qty: margin + 94,
    list: margin + 114,
    rate: margin + 136,
    disc: margin + 157,
    total: pageW - margin - 2,
  };

  const drawTableHeader = () => {
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.rect(margin, y, contentW, 8, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text("#", cols.sno + 4, y + 5.3, { align: "center" });
    doc.text("PRODUCT DESCRIPTION", cols.title, y + 5.3);
    doc.text("QTY", cols.qty, y + 5.3, { align: "center" });
    doc.text("LIST", cols.list, y + 5.3, { align: "right" });
    doc.text("SALE", cols.rate, y + 5.3, { align: "right" });
    doc.text("DISC", cols.disc, y + 5.3, { align: "right" });
    doc.text("AMOUNT", cols.total, y + 5.3, { align: "right" });
    y += 8;
  };

  drawTableHeader();

  for (let i = 0; i < (bill.items || []).length; i++) {
    const item = bill.items[i];
    const qty = Math.max(1, Number(item.quantity) || 1);
    const isRet = item.lineType === "return";
    const isExc = item.lineType === "exchange";
    const listUnit =
      typeof item.listPrice === "number" && item.listPrice > 0 ? item.listPrice : item.price;
    const lineDisc =
      isRet || isExc
        ? 0
        : Math.max(0, listUnit - item.price) * qty +
          (Number(item.discount) || 0) +
          (Number(item.additionalDiscount) || 0);
    const typeTag = isRet ? "[RETURN] " : isExc ? "[EXCHANGE] " : "";
    const staffPrefix = !isRet && !isExc && item.employeeId ? `[${item.employeeId}] ` : "";

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    const titleLines = doc.splitTextToSize(`${typeTag}${staffPrefix}${item.title}`, 78) as string[];

    const detailParts: string[] = [];
    if (invoice.showBarcodeAndSku) {
      const bcText =
        Array.isArray(item.scannedBarcodes) && item.scannedBarcodes.length > 0
          ? item.scannedBarcodes.join(", ")
          : item.barcode || "";
      if (bcText) detailParts.push(`BC: ${bcText}`);
      if (item.sku) detailParts.push(`SKU: ${item.sku}`);
    }
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    const detailLines =
      detailParts.length > 0
        ? (doc.splitTextToSize(detailParts.join(" | "), 78) as string[])
        : [];

    const topBaseline = 4.8;
    const titleLineH = 4.0;
    const detailLineH = 3.4;
    const bottomPad = 3.2;
    const contentBottomOffset =
      detailLines.length > 0
        ? topBaseline + titleLines.length * titleLineH + detailLines.length * detailLineH
        : topBaseline + titleLines.length * titleLineH;
    const rowH = Math.max(9.5, contentBottomOffset + bottomPad - 1.4);

    if (y + rowH > 275) {
      doc.addPage();
      y = 16;
      drawTableHeader();
    }

    // Zebra background + bordered row cell frame
    if (i % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y, contentW, rowH, "F");
    }
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(margin, y, margin, y + rowH);
    doc.line(pageW - margin, y, pageW - margin, y + rowH);
    doc.line(margin, y + rowH, pageW - margin, y + rowH);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(String(i + 1), cols.sno + 4, y + topBaseline, { align: "center" });

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text(titleLines, cols.title, y + topBaseline);

    if (detailLines.length > 0) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text(detailLines, cols.title, y + topBaseline + titleLines.length * titleLineH);
    }

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text(String(qty), cols.qty, y + topBaseline, { align: "center" });
    doc.setTextColor(100, 116, 139);
    doc.text(fmtRs(listUnit), cols.list, y + topBaseline, { align: "right" });
    doc.setTextColor(15, 23, 42);
    doc.text(fmtRs(item.price), cols.rate, y + topBaseline, { align: "right" });
    doc.setTextColor(21, 128, 61);
    doc.text(lineDisc > 0 ? `-${fmtRs(lineDisc)}` : "Rs.0", cols.disc, y + topBaseline, { align: "right" });
    doc.setFont("helvetica", "bold");
    doc.setTextColor(15, 23, 42);
    doc.text(fmtRs(item.total), cols.total, y + topBaseline, { align: "right" });

    y += rowH;
  }

  y += 6;
  const hasExchange = (bill.exchangeAmount || 0) > 0;
  const extraRows =
    (summary.returnDeduction > 0 ? 1 : 0) +
    (summary.exchangeItemDeduction > 0 ? 1 : 0) +
    (hasExchange ? 1 : 0);
  const summaryH = 56 + extraRows * 6;
  ensureSpace(summaryH + 10);

  // Totals Summary Box
  const sumW = 86;
  const sumX = pageW - margin - sumW;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(sumX, y, sumW, summaryH, 1.5, 1.5, "FD");

  let sy = y + 6;
  const drawSumRow = (label: string, val: string, bold = false, color: [number, number, number] = [15, 23, 42]) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...color);
    doc.text(label, sumX + 4, sy);
    doc.text(val, sumX + sumW - 4, sy, { align: "right" });
    sy += 5.2;
  };

  drawSumRow(`Subtotal (${bill.totalQuantity} items):`, fmtRs(summary.grossSubtotal), true);
  drawSumRow(
    "Item Discount:",
    summary.itemDiscountTotal > 0 ? `-${fmtRs(summary.itemDiscountTotal)}` : "Rs.0",
    false,
    [21, 128, 61]
  );
  drawSumRow(
    "Additional Discount:",
    summary.additionalDiscount > 0 ? `-${fmtRs(summary.additionalDiscount)}` : "Rs.0",
    false,
    [21, 128, 61]
  );
  drawSumRow(
    "Customer Discount:",
    summary.customerDiscount > 0 ? `-${fmtRs(summary.customerDiscount)}` : "Rs.0",
    false,
    [21, 128, 61]
  );
  drawSumRow(
    `Coupon Discount${bill.couponCode ? ` (${bill.couponCode})` : ""}:`,
    summary.couponDiscount > 0 ? `-${fmtRs(summary.couponDiscount)}` : "Rs.0",
    false,
    [21, 128, 61]
  );
  drawSumRow(
    "Total Discount:",
    summary.totalDiscount > 0 ? `-${fmtRs(summary.totalDiscount)}` : "Rs.0",
    true,
    [21, 128, 61]
  );

  if (summary.returnDeduction > 0) {
    drawSumRow(
      "Return Items Less:",
      `-${fmtRs(summary.returnDeduction)}`,
      false,
      [153, 27, 27]
    );
  }
  if (summary.exchangeItemDeduction > 0) {
    drawSumRow(
      "Exchange Items Less:",
      `-${fmtRs(summary.exchangeItemDeduction)}`,
      false,
      [49, 46, 129]
    );
  }

  if (hasExchange) {
    drawSumRow(
      `Exchange (${bill.exchangeNo || bill.exchangeBillNo || "Credit"}):`,
      `-${fmtRs(bill.exchangeAmount || 0)}`,
      false,
      [29, 78, 216]
    );
  }

  doc.setDrawColor(203, 213, 225);
  doc.line(sumX + 4, sy - 2, sumX + sumW - 4, sy - 2);
  sy += 3;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.setTextColor(...(bill.totalAmount < 0 ? ([153, 27, 27] as [number, number, number]) : ([5, 150, 105] as [number, number, number])));
  doc.text(bill.totalAmount < 0 ? "Refund to Cust:" : "Net Payable:", sumX + 4, sy);
  doc.text(fmtRs(bill.totalAmount), sumX + sumW - 4, sy, { align: "right" });
  sy += 4;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...(bill.totalAmount < 0 ? ([153, 27, 27] as [number, number, number]) : ([100, 116, 139] as [number, number, number])));
  doc.text(
    bill.totalAmount < 0
      ? `(Refund Paid: ${fmtRs(Math.abs(bill.totalAmount))})`
      : "(Inclusive of all taxes)",
    sumX + sumW - 4,
    sy,
    { align: "right" }
  );
  sy += 4.5;
  doc.text(`Payment Mode: ${String(bill.paymentMethod || "").toUpperCase()}`, sumX + 4, sy);

  y += summaryH + 6;

  // Bank Details
  if (
    invoice.showBankDetails &&
    (invoice.bankName || invoice.accountNumber || invoice.ifscCode || invoice.upiId)
  ) {
    ensureSpace(18);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(margin, y, contentW, 14, 1.5, 1.5, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text("BANK & PAYMENT DETAILS", margin + 3, y + 4.5);

    const bankParts = [
      invoice.bankName ? `Bank: ${invoice.bankName}` : "",
      invoice.accountNumber ? `A/C No: ${invoice.accountNumber}` : "",
      invoice.ifscCode ? `IFSC: ${invoice.ifscCode}` : "",
      invoice.upiId ? `UPI ID: ${invoice.upiId}` : "",
    ].filter(Boolean);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);
    doc.text(bankParts.join("   |   "), margin + 3, y + 10);
    y += 18;
  }

  // Terms & Signatory
  ensureSpace(26);
  doc.setDrawColor(226, 232, 240);
  doc.line(margin, y, pageW - margin, y);
  y += 5;

  const terms = (invoice.termsAndConditions || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (terms.length > 0) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text("Terms & Conditions:", margin, y);
    let ty = y + 4;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    for (const line of terms) {
      const wrapped = doc.splitTextToSize(line, 120) as string[];
      doc.text(wrapped, margin, ty);
      ty += wrapped.length * 3.5;
    }
  }

  if (invoice.showSignatory) {
    const sigX = pageW - margin - 26;
    doc.setDrawColor(148, 163, 184);
    doc.line(sigX - 24, y + 15, sigX + 24, y + 15);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text(invoice.signatoryLabel || "Authorized Signatory", sigX, y + 19.5, {
      align: "center",
    });
  }

  doc.save(`${bill.billNo || "invoice"}-A4-Invoice.pdf`);
}

export async function downloadThermalReceiptPdf(
  bill: SettledBill,
  settings: StoreSettings,
  logoDataUrl?: string | null
): Promise<void> {
  const { profile, thermal } = settings;
  const is58mm = thermal.paperWidth === "58mm";
  const pageW = is58mm ? 58 : 80;
  const margin = 4;
  const innerW = pageW - margin * 2;
  const centerX = pageW / 2;

  const summary = computeBillDiscountSummary(bill);
  const businessName = (
    thermal.headerTitle.trim() ||
    profile.businessName.trim() ||
    "Madhu Creations"
  ).toUpperCase();
  const addressLine = formatBusinessAddressLine(profile);
  const logoAsset =
    thermal.showLogo !== false ? await normalizeLogoToPng(logoDataUrl) : null;

  // Estimate dynamic roll height safely so everything renders cleanly on one receipt page
  const itemHeightEst = (bill.items || []).length * 12;
  const logoHeightEst = logoAsset ? 18 : 0;
  const totalHeightMm = Math.max(135, 108 + logoHeightEst + itemHeightEst + (bill.exchangeAmount ? 8 : 0));

  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: [pageW, totalHeightMm],
  });

  let y = 6;
  const drawDashed = () => {
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.2);
    for (let x = margin; x < pageW - margin; x += 2) {
      doc.line(x, y, Math.min(x + 1, pageW - margin), y);
    }
    y += 3.2;
  };

  if (logoAsset) {
    const maxLogoW = is58mm ? 26 : 36;
    const maxLogoH = is58mm ? 11 : 14;
    const scale = Math.min(maxLogoW / logoAsset.width, maxLogoH / logoAsset.height);
    const drawW = logoAsset.width * scale;
    const drawH = logoAsset.height * scale;
    doc.addImage(logoAsset.pngUrl, "PNG", centerX - drawW / 2, y, drawW, drawH);
    y += drawH + 3;
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(is58mm ? 10 : 12);
  doc.setTextColor(15, 23, 42);
  doc.text(businessName, centerX, y, { align: "center" });
  y += 4;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  if (thermal.showTagline && profile.tagline) {
    doc.text(profile.tagline.toUpperCase(), centerX, y, { align: "center" });
    y += 3.4;
  }
  if (thermal.showAddress && addressLine) {
    const addrLines = doc.splitTextToSize(addressLine, innerW) as string[];
    doc.text(addrLines, centerX, y, { align: "center" });
    y += addrLines.length * 3.2;
  }
  const contactParts: string[] = [];
  if (thermal.showMobile && profile.mobile) contactParts.push(`Ph: ${profile.mobile}`);
  if (thermal.showGstNumber && profile.gstNumber) contactParts.push(`GSTIN: ${profile.gstNumber}`);
  if (contactParts.length > 0) {
    const cLines = doc.splitTextToSize(contactParts.join(" | "), innerW) as string[];
    doc.text(cLines, centerX, y, { align: "center" });
    y += cLines.length * 3.2;
  }
  if (thermal.showEmail && profile.email) {
    doc.text(`Email: ${profile.email}`, centerX, y, { align: "center" });
    y += 3.2;
  }

  y += 1;
  drawDashed();

  const dt = new Date(bill.timestamp || bill.date || Date.now());
  doc.setFontSize(7.5);
  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.text(`Bill No: ${bill.billNo}`, margin, y);
  doc.setFont("helvetica", "normal");
  doc.text(`Date: ${dt.toLocaleDateString("en-IN")}`, pageW - margin, y, { align: "right" });
  y += 3.5;
  doc.text(
    `Time: ${dt.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}`,
    margin,
    y
  );
  doc.text("Lane: POS-01", pageW - margin, y, { align: "right" });
  y += 3.5;

  if (thermal.showCustomerDetails) {
    if (bill.customer) {
      doc.text(
        `Customer: ${bill.customer.customerName}${bill.customer.mobile ? ` (${bill.customer.mobile})` : ""}`,
        margin,
        y
      );
    } else {
      doc.setTextColor(100, 116, 139);
      doc.text("Customer: Walk-in Retail Buyer", margin, y);
    }
    y += 3.5;
  }

  drawDashed();

  // Items Header
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(15, 23, 42);
  doc.text("Item", margin, y);
  doc.text("Qty", pageW - margin - 26, y, { align: "center" });
  doc.text("Rate", pageW - margin - 13, y, { align: "right" });
  doc.text("Amt", pageW - margin, y, { align: "right" });
  y += 2;
  doc.setDrawColor(203, 213, 225);
  doc.line(margin, y, pageW - margin, y);
  y += 3.2;

  for (const item of bill.items || []) {
    const qty = Math.max(1, Number(item.quantity) || 1);
    const isRet = item.lineType === "return";
    const isExc = item.lineType === "exchange";
    const listUnit =
      typeof item.listPrice === "number" && item.listPrice > 0 ? item.listPrice : item.price;
    const lineDisc =
      isRet || isExc ? 0 : Math.max(0, listUnit - item.price) * qty + (Number(item.discount) || 0);
    const lineAddDisc = isRet || isExc ? 0 : Math.max(0, Number(item.additionalDiscount) || 0);
    const typeTag = isRet ? "[RET] " : isExc ? "[EXC] " : "";
    const staffPrefix = !isRet && !isExc && item.employeeId ? `[${item.employeeId}] ` : "";
    const titleStr = doc.splitTextToSize(`${typeTag}${staffPrefix}${item.title}`, innerW - 30) as string[];

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(15, 23, 42);
    doc.text(titleStr[0] || "", margin, y);
    doc.setFont("helvetica", "normal");
    doc.text(String(qty), pageW - margin - 26, y, { align: "center" });
    doc.text(fmtRs(item.price), pageW - margin - 13, y, { align: "right" });
    doc.setFont("helvetica", "bold");
    doc.text(fmtRs(item.total), pageW - margin, y, { align: "right" });
    y += 3.3;

    const meta: string[] =
      isRet || isExc ? [] : [`MRP:${fmtRs(listUnit)}`, `Disc:-${fmtRs(lineDisc)}`];
    if (lineAddDisc > 0) meta.push(`AddDis:-${fmtRs(lineAddDisc)}`);
    if (thermal.showItemBarcode && item.barcode) meta.push(`BC:${item.barcode}`);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    const metaWrapped = doc.splitTextToSize(meta.join(" | "), innerW) as string[];
    doc.text(metaWrapped, margin, y);
    y += metaWrapped.length * 2.8 + 1.2;
  }

  drawDashed();

  const drawTRow = (label: string, val: string, bold = false) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(15, 23, 42);
    doc.text(label, margin, y);
    doc.text(val, pageW - margin, y, { align: "right" });
    y += 3.5;
  };

  drawTRow(`Subtotal (${bill.totalQuantity} items):`, fmtRs(summary.grossSubtotal), true);
  drawTRow(
    "Item Discount:",
    summary.itemDiscountTotal > 0 ? `-${fmtRs(summary.itemDiscountTotal)}` : "Rs.0"
  );
  drawTRow(
    "Additional Discount:",
    summary.additionalDiscount > 0 ? `-${fmtRs(summary.additionalDiscount)}` : "Rs.0"
  );
  drawTRow(
    "Customer Discount:",
    summary.customerDiscount > 0 ? `-${fmtRs(summary.customerDiscount)}` : "Rs.0"
  );
  drawTRow(
    `Coupon Discount${bill.couponCode ? ` (${bill.couponCode})` : ""}:`,
    summary.couponDiscount > 0 ? `-${fmtRs(summary.couponDiscount)}` : "Rs.0"
  );
  drawTRow(
    "Total Discount:",
    summary.totalDiscount > 0 ? `-${fmtRs(summary.totalDiscount)}` : "Rs.0",
    true
  );

  if (summary.returnDeduction > 0) {
    drawTRow("Return Items Less:", `-${fmtRs(summary.returnDeduction)}`);
  }
  if (summary.exchangeItemDeduction > 0) {
    drawTRow("Exchange Items Less:", `-${fmtRs(summary.exchangeItemDeduction)}`);
  }

  if ((bill.exchangeAmount || 0) > 0) {
    drawTRow(
      `Exchange (${bill.exchangeNo || bill.exchangeBillNo || "Credit"}):`,
      `-${fmtRs(bill.exchangeAmount || 0)}`
    );
  }

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.4);
  doc.line(margin, y - 0.8, pageW - margin, y - 0.8);
  y += 3.2;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...(bill.totalAmount < 0 ? ([153, 27, 27] as [number, number, number]) : ([15, 23, 42] as [number, number, number])));
  doc.text(bill.totalAmount < 0 ? "REFUND DUE:" : "NET PAYABLE:", margin, y);
  doc.text(fmtRs(bill.totalAmount), pageW - margin, y, { align: "right" });
  y += 3.6;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.8);
  doc.setTextColor(71, 85, 105);
  doc.text(
    bill.totalAmount < 0
      ? `(Cash Refunded: ${fmtRs(Math.abs(bill.totalAmount))})`
      : "(Inclusive of all taxes)",
    centerX,
    y,
    { align: "center" }
  );
  y += 3.4;

  if (thermal.showPaymentMode) {
    drawDashed();
    doc.setFontSize(7.5);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `Payment Mode: ${String(bill.paymentMethod || "").toUpperCase()}`,
      centerX,
      y,
      { align: "center" }
    );
    y += 3.5;
  }

  drawDashed();
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text(thermal.footerGreeting || "THANK YOU FOR YOUR VISIT!", centerX, y, {
    align: "center",
  });
  y += 3.5;

  if (thermal.returnPolicy) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    const policyLines = doc.splitTextToSize(thermal.returnPolicy, innerW) as string[];
    doc.text(policyLines, centerX, y, { align: "center" });
    y += policyLines.length * 2.8 + 1;
  }

  if (thermal.terminalTag) {
    doc.setFontSize(6.8);
    doc.setTextColor(148, 163, 184);
    doc.text(thermal.terminalTag, centerX, y, { align: "center" });
  }

  doc.save(`${bill.billNo || "receipt"}-Thermal-Receipt.pdf`);
}
