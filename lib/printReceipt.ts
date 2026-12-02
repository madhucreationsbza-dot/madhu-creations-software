import { SettledBill } from "./salesTypes";
import {
  buildEscPosReceipt,
  getPrinterState,
  isHardwarePrinterConnected,
  notifyPrintStatus,
  sendRawBytes,
} from "./thermalPrinter";

export async function printThermalReceipt(bill: SettledBill): Promise<void> {
  const printerState = getPrinterState();

  if (isHardwarePrinterConnected()) {
    try {
      const escPosBytes = buildEscPosReceipt(bill, printerState.paperWidth, printerState.autoCutter);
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

  const is58mm = printerState.paperWidth === "58mm";
  const printWindow = window.open("", "_blank", "width=420,height=650");
  if (!printWindow) {
    alert("Please allow popups to print receipt");
    return;
  }

  const itemsHtml = bill.items
    .map(
      (item) => `
      <tr style="border-bottom: 1px dashed #e2e8f0;">
        <td style="padding: 4px 0; font-weight: 600; font-size: 11px;">
          ${item.title}
          <div style="font-size: 9px; color: #64748b; font-weight: 400;">
            ${item.barcode ? `BC: ${item.barcode}` : ""} • Staff: ${item.employeeName || "General"} (${item.employeeId || "—"})
          </div>
        </td>
        <td style="padding: 4px 0; text-align: center; font-size: 11px;">${item.quantity}</td>
        <td style="padding: 4px 0; text-align: right; font-size: 11px;">₹${item.price.toFixed(2)}</td>
        <td style="padding: 4px 0; text-align: right; font-size: 11px; font-weight: 600;">₹${item.total.toFixed(2)}</td>
      </tr>
    `
    )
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

  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <title>Receipt - ${bill.billNo}</title>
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
          <div style="font-size: 16px; font-weight: 800; letter-spacing: 0.5px;">SRK RETAIL STORE</div>
          <div style="font-size: 10px; color: #475569;">FASHION & APPAREL SUPERSTORE</div>
          <div style="font-size: 9px; margin-top: 2px;">Main Road, Retail Outlet, Secunderabad - 500003</div>
          <div style="font-size: 9px;">Ph: +91 9618123450 • GSTIN: 36ABCDE1234F1Z5</div>
        </div>

        <div class="dashed-line"></div>

        <div style="display: flex; justify-content: space-between; font-size: 10px;">
          <span><strong>Bill No:</strong> ${bill.billNo}</span>
          <span><strong>Date:</strong> ${new Date(bill.timestamp || Date.now()).toLocaleDateString("en-IN")}</span>
        </div>
        <div style="display: flex; justify-content: space-between; font-size: 10px; margin-top: 2px;">
          <span><strong>Time:</strong> ${new Date(bill.timestamp || Date.now()).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</span>
          <span><strong>Lane:</strong> POS-01</span>
        </div>

        ${
          bill.customer
            ? `
          <div style="margin-top: 4px; padding: 4px; background: #f8fafc; border-radius: 4px; font-size: 10px;">
            <strong>Customer:</strong> ${bill.customer.customerName} (${bill.customer.mobile})
          </div>
        `
            : `<div style="font-size: 10px; color: #64748b; margin-top: 2px;">Customer: Walk-in Retail Buyer</div>`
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
              <td>Discount (${bill.couponCode || "Applied"}):</td>
              <td class="text-right">-₹${bill.discountAmount.toFixed(2)}</td>
            </tr>
          `
              : ""
          }
          <tr>
            <td>GST (Included):</td>
            <td class="text-right">₹${bill.taxAmount.toFixed(2)}</td>
          </tr>
        </table>

        <div class="double-line"></div>

        <div style="display: flex; justify-content: space-between; align-items: baseline; font-size: 15px; font-weight: 800;">
          <span>NET PAYABLE:</span>
          <span>₹${bill.totalAmount.toFixed(2)}</span>
        </div>

        <div class="dashed-line"></div>

        <div style="font-size: 10px;">
          <div><strong>Payment Mode:</strong> <span style="text-transform: uppercase; font-weight: 700;">${bill.paymentMethod}</span></div>
          ${paymentBreakdown}
        </div>

        <div class="dashed-line"></div>

        <div class="text-center" style="font-size: 9px; color: #475569; margin-top: 8px;">
          <div class="bold" style="font-size: 10px; color: #0f172a;">THANK YOU FOR YOUR VISIT!</div>
          <div>Goods once sold can be exchanged within 7 days with original receipt.</div>
          <div style="margin-top: 4px; font-family: monospace;">*** SRK POS TERMINAL ***</div>
        </div>

        <script>
          window.onload = function() {
            window.print();
          };
        </script>
      </body>
    </html>
  `;

  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
}

export function printA4Invoice(bill: SettledBill) {
  const printWindow = window.open("", "_blank", "width=850,height=900");
  if (!printWindow) {
    alert("Please allow popups to print invoice");
    return;
  }

  const itemsRows = bill.items
    .map(
      (item, idx) => `
      <tr style="border-bottom: 1px solid #e2e8f0;">
        <td style="padding: 8px; text-align: center;">${idx + 1}</td>
        <td style="padding: 8px;">
          <div style="font-weight: 600; color: #0f172a;">${item.title}</div>
          <div style="font-size: 11px; color: #64748b;">
            Barcode: ${item.barcode || "—"} | SKU: ${item.sku || "—"} | Attributed Staff: ${item.employeeName || "General"} (${item.employeeId || "—"})
          </div>
        </td>
        <td style="padding: 8px; text-align: center;">${item.quantity}</td>
        <td style="padding: 8px; text-align: right;">₹${item.price.toFixed(2)}</td>
        <td style="padding: 8px; text-align: right;">${item.discount > 0 ? `₹${item.discount.toFixed(2)}` : "—"}</td>
        <td style="padding: 8px; text-align: right; font-weight: 600;">₹${item.total.toFixed(2)}</td>
      </tr>
    `
    )
    .join("");

  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <title>Tax Invoice - ${bill.billNo}</title>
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
              <div class="company-title">SRK RETAIL SOFTWARE</div>
              <div style="font-weight: 600; font-size: 13px;">Premium Retail Solutions & Fashion Hub</div>
              <div style="color: #64748b; font-size: 11px; margin-top: 2px;">
                Main Retail Outlet, Secunderabad, Telangana - 500003<br />
                Email: support@srkretail.com • Contact: +91 9618123450<br />
                <strong>GSTIN:</strong> 36ABCDE1234F1Z5 • <strong>State:</strong> Telangana (36)
              </div>
            </div>
            <div style="text-align: right;">
              <div class="tax-badge">TAX INVOICE</div>
              <div style="font-size: 18px; font-weight: 800; margin-top: 6px; font-family: monospace;">${bill.billNo}</div>
              <div style="font-size: 11px; color: #64748b;">
                <strong>Date:</strong> ${new Date(bill.timestamp || Date.now()).toLocaleDateString("en-IN")}<br />
                <strong>Time:</strong> ${new Date(bill.timestamp || Date.now()).toLocaleTimeString("en-IN")}<br />
                <strong>Status:</strong> COMPLETED
              </div>
            </div>
          </div>

          <!-- Bill To Details -->
          <div style="display: flex; gap: 24px; margin-bottom: 16px;">
            <div style="flex: 1; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; background: #fafafa;">
              <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #64748b; margin-bottom: 4px;">
                Billed To (Customer Details)
              </div>
              ${
                bill.customer
                  ? `
                <div style="font-size: 14px; font-weight: 700; color: #0f172a;">${bill.customer.customerName}</div>
                <div style="color: #475569; font-size: 12px; margin-top: 2px;">
                  Mobile: <strong>${bill.customer.mobile}</strong><br />
                  ${bill.customer.customerCode ? `Code: ${bill.customer.customerCode}<br />` : ""}
                  ${bill.customer.address ? `Address: ${bill.customer.address}, ${bill.customer.city || ""}<br />` : ""}
                  ${bill.customer.email ? `Email: ${bill.customer.email}<br />` : ""}
                </div>
              `
                  : `
                <div style="font-size: 13px; font-weight: 700; color: #475569;">Walk-in Customer</div>
                <div style="font-size: 11px; color: #94a3b8;">Standard Counter Retail Sale</div>
              `
              }
            </div>

            <div style="flex: 1; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; background: #fafafa;">
              <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #64748b; margin-bottom: 4px;">
                Invoice & Payment Details
              </div>
              <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 4px; font-size: 11px;">
                <div>Payment Method:</div>
                <div style="font-weight: 700; text-transform: uppercase; color: #059669;">${bill.paymentMethod}</div>
                <div>Store Location:</div>
                <div style="font-weight: 600;">${bill.store || "Main Branch"}</div>
                <div>Terminal:</div>
                <div style="font-weight: 600;">Counter #01</div>
                ${bill.couponCode ? `<div>Coupon Applied:</div><div style="font-weight: 700; color: #15803d;">${bill.couponCode}</div>` : ""}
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
                <th style="width: 80px; text-align: right;">Discount</th>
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
                  <span>Discount (${bill.couponCode || "Coupon"}):</span>
                  <span style="font-weight: 600;">-₹${bill.discountAmount.toFixed(2)}</span>
                </div>
              `
                  : ""
              }
              <div style="display: flex; justify-content: space-between; padding: 4px 0;">
                <span style="color: #64748b;">GST (CGST 9% + SGST 9%):</span>
                <span>₹${bill.taxAmount.toFixed(2)}</span>
              </div>
              <div style="border-top: 2px solid #cbd5e1; margin-top: 6px; padding-top: 6px; display: flex; justify-content: space-between; font-size: 16px; font-weight: 800; color: #059669;">
                <span>Total Amount:</span>
                <span>₹${bill.totalAmount.toFixed(2)}</span>
              </div>
            </div>
          </div>

          <!-- Terms & Footer -->
          <div style="margin-top: 32px; border-top: 1px solid #e2e8f0; padding-top: 12px; display: flex; justify-content: space-between; align-items: flex-end;">
            <div style="font-size: 10px; color: #64748b; max-width: 450px;">
              <strong>Terms & Conditions:</strong><br />
              1. Goods once sold can be exchanged within 7 days in original condition.<br />
              2. Please preserve this tax invoice for warranty and exchange purposes.<br />
              3. All disputes subject to Secunderabad / Hyderabad jurisdiction.
            </div>
            <div style="text-align: center;">
              <div style="height: 40px;"></div>
              <div style="border-top: 1px solid #94a3b8; width: 160px; font-size: 11px; font-weight: 700; padding-top: 4px;">
                Authorized Signatory
              </div>
            </div>
          </div>
        </div>

        <script>
          window.onload = function() {
            window.print();
          };
        </script>
      </body>
    </html>
  `;

  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
}
