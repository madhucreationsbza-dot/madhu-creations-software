"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { computeBillDiscountSummary } from "@/lib/invoiceSummary";
import { downloadA4InvoicePdf, downloadThermalReceiptPdf } from "@/lib/invoicePdf";
import { formatCleanNumber, type SettledBill } from "@/lib/salesTypes";
import {
  DEFAULT_STORE_SETTINGS,
  formatBusinessAddressLine,
  type StoreSettings,
} from "@/lib/storeSettingsTypes";
import {
  AlertCircle,
  Download,
  FileText,
  Printer,
  Receipt,
  RefreshCw,
} from "lucide-react";

type InvoiceFormat = "a4" | "thermal";

export default function PublicClientInvoicePage() {
  const params = useParams<{ invoiceid: string }>();
  const invoiceId = decodeURIComponent(String(params?.invoiceid || "")).trim();

  const [format, setFormat] = useState<InvoiceFormat>("a4");
  const [bill, setBill] = useState<SettledBill | null>(null);
  const [settings, setSettings] = useState<StoreSettings>(DEFAULT_STORE_SETTINGS);
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [downloading, setDownloading] = useState<InvoiceFormat | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function fetchInvoice() {
      if (!invoiceId) {
        setErrorMsg("Missing invoice number in URL.");
        setLoading(false);
        return;
      }

      setLoading(true);
      setErrorMsg("");
      try {
        const res = await fetch(`/api/public/invoice/${encodeURIComponent(invoiceId)}`, {
          cache: "no-store",
        });
        const data = (await res.json().catch(() => ({}))) as {
          bill?: SettledBill;
          settings?: StoreSettings;
          logoDataUrl?: string | null;
          error?: string;
        };

        if (!res.ok || !data.bill) {
          if (!cancelled) {
            setErrorMsg(data.error || `Invoice "${invoiceId}" was not found.`);
            setBill(null);
          }
          return;
        }

        if (!cancelled) {
          setBill(data.bill);
          if (data.settings) setSettings(data.settings);
          setLogoDataUrl(data.logoDataUrl || null);
        }
      } catch {
        if (!cancelled) {
          setErrorMsg("Unable to fetch invoice right now. Please try again.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void fetchInvoice();
    return () => {
      cancelled = true;
    };
  }, [invoiceId]);

  const handleDownloadPdf = async (targetFormat: InvoiceFormat) => {
    if (!bill || downloading) return;
    setDownloading(targetFormat);
    try {
      if (targetFormat === "a4") {
        downloadA4InvoicePdf(bill, settings);
      } else {
        await downloadThermalReceiptPdf(bill, settings, logoDataUrl);
      }
    } finally {
      setDownloading(null);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#f3f5f8] flex flex-col items-center justify-center p-6 text-[#334155]">
        <div className="rounded-[3px] border border-[#cbd5e1] bg-white px-6 py-5 flex items-center gap-3 shadow-xs">
          <RefreshCw className="h-4 w-4 animate-spin text-[#15803d]" />
          <span className="text-xs font-medium">Loading invoice #{invoiceId}...</span>
        </div>
      </div>
    );
  }

  if (errorMsg || !bill) {
    return (
      <div className="min-h-screen bg-[#f3f5f8] flex flex-col items-center justify-center p-6">
        <div className="w-full max-w-md rounded-[3px] border border-[#cbd5e1] bg-white overflow-hidden shadow-sm">
          <div className="border-b border-[#96410f] bg-[#b85418] px-4 py-2.5 text-white flex items-center gap-2">
            <Receipt className="h-4 w-4" />
            <span className="text-sm font-medium">Customer Invoice Portal</span>
          </div>
          <div className="p-6 text-center space-y-3">
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-[3px] bg-[#f6dfe1] border border-[#e2b4b4] text-[#8b1e2b]">
              <AlertCircle className="h-5 w-5" />
            </div>
            <h1 className="text-sm font-medium text-[#0f172a]">Invoice Not Found</h1>
            <p className="text-xs text-[#475569]">
              {errorMsg || `No bill matching "${invoiceId}" could be loaded.`}
            </p>
          </div>
        </div>
      </div>
    );
  }

  const { profile, thermal, invoice } = settings;
  const businessName = (profile.businessName || "Madhu Creations").trim();
  const thermalHeaderName = (thermal.headerTitle || businessName).trim();
  const addressLine = formatBusinessAddressLine(profile);
  const summary = computeBillDiscountSummary(bill);
  const billDateObj = new Date(bill.timestamp || bill.date || bill.createdAt || 0);
  const termsLines = (invoice.termsAndConditions || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const is58mm = thermal.paperWidth === "58mm";

  return (
    <div className="min-h-screen bg-[#f3f5f8] text-[#0f172a] flex flex-col print:bg-white">
      {/* Sticky Top Classic Control Header */}
      <header className="sticky top-0 z-30 border-b border-[#96410f] bg-[#b85418] text-white px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 items-center justify-center rounded-[3px] border border-[#cbd5e1] bg-white text-[#b85418] shrink-0">
            <Receipt className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-sm sm:text-base font-medium text-white truncate">
                {businessName}
              </h1>
              <span className="rounded-[3px] border border-[#d67a42] bg-[#9e4510] px-2 py-0.5 text-[10px] font-mono text-white">
                Bill #{bill.billNo}
              </span>
            </div>
            <p className="text-[11px] text-white/80">
              View &amp; download your invoice in A4 or Thermal Receipt format
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Format Toggle */}
          <div className="inline-flex rounded-[3px] border border-[#d67a42] bg-[#9e4510] p-0.5">
            <button
              type="button"
              onClick={() => setFormat("a4")}
              className={`flex items-center gap-1.5 rounded-[2px] px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                format === "a4"
                  ? "bg-white text-[#0f172a]"
                  : "text-white hover:bg-white/15"
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              <span>A4 Invoice</span>
            </button>
            <button
              type="button"
              onClick={() => setFormat("thermal")}
              className={`flex items-center gap-1.5 rounded-[2px] px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                format === "thermal"
                  ? "bg-white text-[#0f172a]"
                  : "text-white hover:bg-white/15"
              }`}
            >
              <Receipt className="h-3.5 w-3.5" />
              <span>Thermal Receipt</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => window.print()}
            className="flex items-center gap-1.5 rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs font-medium text-[#0f172a] hover:bg-[#f1f5f9] cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5 text-[#b85418]" />
            <span>Print</span>
          </button>

          <button
            type="button"
            disabled={downloading !== null}
            onClick={() => void handleDownloadPdf(format)}
            className="flex items-center gap-1.5 rounded-[3px] border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-3.5 py-1.5 text-xs font-medium text-white cursor-pointer disabled:opacity-60"
          >
            <Download className="h-3.5 w-3.5" />
            <span>
              {downloading === format
                ? "Generating PDF..."
                : `Download ${format === "a4" ? "A4" : "Thermal"} PDF`}
            </span>
          </button>
        </div>
      </header>

      {/* Main Preview Canvas */}
      <main className="flex-1 p-4 sm:p-6 flex flex-col items-center print:p-0">
        {/* Quick Dual Download Bar for Customer Convenience */}
        <div className="w-full max-w-[820px] mb-3 flex flex-wrap items-center justify-between gap-2 text-xs print:hidden">
          <span className="text-[#475569]">
            Viewing:{" "}
            <span className="font-medium text-[#0f172a]">
              {format === "a4" ? "A4 Tax Invoice" : `${thermal.paperWidth} Thermal Receipt`}
            </span>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={downloading !== null}
              onClick={() => void handleDownloadPdf("a4")}
              className="inline-flex items-center gap-1 rounded-[3px] border border-[#cbd5e1] bg-white hover:bg-[#eef7fc] px-2.5 py-1 text-[11px] font-medium text-[#0f172a] cursor-pointer"
            >
              <Download className="h-3 w-3 text-[#15803d]" />
              <span>A4 PDF</span>
            </button>
            <button
              type="button"
              disabled={downloading !== null}
              onClick={() => void handleDownloadPdf("thermal")}
              className="inline-flex items-center gap-1 rounded-[3px] border border-[#cbd5e1] bg-white hover:bg-[#eef7fc] px-2.5 py-1 text-[11px] font-medium text-[#0f172a] cursor-pointer"
            >
              <Download className="h-3 w-3 text-[#b85418]" />
              <span>Thermal PDF</span>
            </button>
          </div>
        </div>

        {/* ================= VIEW 1: A4 TAX INVOICE ================= */}
        {format === "a4" ? (
          <div className="w-full max-w-[820px] rounded-[3px] border border-[#cbd5e1] bg-white p-6 sm:p-8 shadow-sm text-xs text-[#0f172a] print:border-0 print:shadow-none print:p-0">
            {/* Business & Bill Header */}
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b-2 border-[#059669] pb-4 mb-5">
              <div>
                <div className="text-xl sm:text-2xl font-medium text-[#059669] tracking-tight">
                  {businessName.toUpperCase()}
                </div>
                {(invoice.subtitle || profile.tagline) && (
                  <div className="text-xs font-medium text-[#334155] mt-0.5">
                    {invoice.subtitle || profile.tagline}
                  </div>
                )}
                <div className="text-[11px] text-[#64748b] mt-1.5 space-y-0.5">
                  {invoice.showAddress && addressLine && <div>{addressLine}</div>}
                  {invoice.showEmailAndPhone && (profile.email || profile.mobile) && (
                    <div>
                      {profile.email ? `Email: ${profile.email}` : ""}
                      {profile.email && profile.mobile ? " • " : ""}
                      {profile.mobile ? `Contact: ${profile.mobile}` : ""}
                    </div>
                  )}
                  {invoice.showGstNumber && profile.gstNumber && (
                    <div>
                      GSTIN: {profile.gstNumber} • State: {profile.state || "Telangana"}
                      {profile.stateCode ? ` (${profile.stateCode})` : ""}
                    </div>
                  )}
                </div>
              </div>

              <div className="sm:text-right shrink-0">
                <span className="inline-block rounded-[3px] border border-[#99d8b5] bg-[#ddf7ec] px-2.5 py-1 text-[11px] font-medium uppercase text-[#0e6b4c]">
                  {invoice.invoiceHeading || "TAX INVOICE"}
                </span>
                <div className="mt-2 font-mono text-lg font-medium text-[#0f172a]">
                  {bill.billNo}
                </div>
                <div className="text-[11px] text-[#64748b] mt-1 space-y-0.5 font-mono">
                  <div>Date: {billDateObj.toLocaleDateString("en-IN")}</div>
                  <div>Time: {billDateObj.toLocaleTimeString("en-IN")}</div>
                  <div>Status: COMPLETED</div>
                </div>
              </div>
            </div>

            {/* Customer & Payment Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-5">
              {invoice.showCustomerDetails && (
                <div className="rounded-[3px] border border-[#cbd5e1] bg-[#f8fafc] p-3.5 space-y-1">
                  <div className="text-[10px] font-medium uppercase text-[#991b1b]">
                    Billed To (Customer Details)
                  </div>
                  {bill.customer ? (
                    <>
                      <div className="text-sm font-medium text-[#0f172a]">
                        {bill.customer.customerName}
                      </div>
                      <div className="text-[11px] text-[#475569] space-y-0.5 font-mono">
                        {bill.customer.mobile && <div>Mobile: {bill.customer.mobile}</div>}
                        {bill.customer.customerCode && <div>Code: {bill.customer.customerCode}</div>}
                        {bill.customer.address && (
                          <div>
                            Address: {bill.customer.address}
                            {bill.customer.city ? `, ${bill.customer.city}` : ""}
                          </div>
                        )}
                        {bill.customer.email && <div>Email: {bill.customer.email}</div>}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="text-xs font-medium text-[#334155]">Walk-in Customer</div>
                      <div className="text-[11px] text-[#64748b]">Standard Counter Retail Sale</div>
                    </>
                  )}
                </div>
              )}

              <div className="rounded-[3px] border border-[#cbd5e1] bg-[#f8fafc] p-3.5 space-y-1">
                <div className="text-[10px] font-medium uppercase text-[#991b1b]">
                  Invoice &amp; Payment Details
                </div>
                <div className="grid grid-cols-2 gap-y-1 text-[11px] pt-1">
                  <span className="text-[#475569]">Payment Method:</span>
                  <span className="font-medium uppercase text-[#0e6b4c]">
                    {bill.paymentMethod}
                  </span>
                  <span className="text-[#475569]">Store Location:</span>
                  <span className="font-medium text-[#0f172a]">
                    {bill.store || invoice.defaultStoreLabel || "Main Branch"}
                  </span>
                  <span className="text-[#475569]">Terminal:</span>
                  <span className="font-medium text-[#0f172a]">
                    {invoice.terminalName || "Counter #01"}
                  </span>
                  {bill.couponCode && (
                    <>
                      <span className="text-[#475569]">Coupon Applied:</span>
                      <span className="font-medium text-[#15803d]">{bill.couponCode}</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Line Items Table */}
            <div className="overflow-x-auto rounded-[3px] border border-[#cbd5e1]">
              <table className="w-full min-w-[600px] border-collapse text-left">
                <thead className="bg-[#83c7ed] border-b border-[#60acd6] text-[10.5px] uppercase text-[#0f172a]">
                  <tr>
                    <th className="w-10 px-2.5 py-2 text-center border-r border-[#6eb8e1]">#</th>
                    <th className="px-3 py-2 border-r border-[#6eb8e1]">Product Description</th>
                    <th className="w-16 px-2.5 py-2 text-center border-r border-[#6eb8e1]">Qty</th>
                    <th className="w-24 px-2.5 py-2 text-right border-r border-[#6eb8e1]">List Price</th>
                    <th className="w-24 px-2.5 py-2 text-right border-r border-[#6eb8e1]">Sale Price</th>
                    <th className="w-24 px-2.5 py-2 text-right border-r border-[#6eb8e1]">Discount</th>
                    <th className="w-28 px-3 py-2 text-right">Total Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#dbe6f0]">
                  {bill.items.map((item, idx) => {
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
                    return (
                      <tr key={item.id || idx} className={idx % 2 === 0 ? "bg-white" : "bg-[#f8fafc]"}>
                        <td className="px-2.5 py-2.5 align-top text-center font-mono border-r border-[#dbe6f0]">
                          {idx + 1}
                        </td>
                        <td className="px-3 py-2.5 align-top min-w-[180px] border-r border-[#dbe6f0]">
                          <div className={`font-medium break-words ${isRet || isExc ? "text-[#8b1e2b]" : "text-[#0f172a]"}`}>
                            {isRet ? "[RETURN] " : isExc ? "[EXCHANGE] " : ""}
                            {!isRet && !isExc && item.employeeId ? `[${item.employeeId}] ` : ""}
                            {item.title}
                          </div>
                          {invoice.showBarcodeAndSku && (item.barcode || item.sku) && (
                            <div className="mt-0.5 text-[10px] text-[#64748b] font-mono break-all">
                              {Array.isArray(item.scannedBarcodes) && item.scannedBarcodes.length > 0
                                ? `Barcode: ${item.scannedBarcodes.join(", ")}`
                                : item.barcode
                                ? `Barcode: ${item.barcode}`
                                : ""}
                              {(item.barcode || (Array.isArray(item.scannedBarcodes) && item.scannedBarcodes.length > 0)) && item.sku
                                ? " | "
                                : ""}
                              {item.sku ? `SKU: ${item.sku}` : ""}
                            </div>
                          )}
                        </td>
                        <td className="px-2.5 py-2.5 align-top text-center font-mono border-r border-[#dbe6f0]">
                          {qty}
                        </td>
                        <td className="px-2.5 py-2.5 align-top text-right font-mono text-[#64748b] border-r border-[#dbe6f0]">
                          ₹{formatCleanNumber(listUnit)}
                        </td>
                        <td className="px-2.5 py-2.5 align-top text-right font-mono border-r border-[#dbe6f0]">
                          ₹{formatCleanNumber(item.price)}
                        </td>
                        <td className="px-2.5 py-2.5 align-top text-right font-mono text-[#0e6b4c] border-r border-[#dbe6f0]">
                          {lineDisc > 0 ? `-₹${formatCleanNumber(lineDisc)}` : "₹0"}
                        </td>
                        <td className={`px-3 py-2.5 align-top text-right font-mono font-medium ${isRet || isExc ? "text-[#8b1e2b]" : "text-[#0f172a]"}`}>
                          {item.total < 0
                            ? `-₹${formatCleanNumber(Math.abs(item.total))}`
                            : `₹${formatCleanNumber(item.total)}`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Totals Breakdown */}
            <div className="mt-5 flex justify-end">
              <div className="w-full sm:w-80 rounded-[3px] border border-[#cbd5e1] bg-[#f8fafc] p-3.5 space-y-1.5 text-xs">
                <div className="flex justify-between font-medium text-[#0f172a]">
                  <span>Subtotal ({bill.totalQuantity} items):</span>
                  <span className="font-mono">₹{formatCleanNumber(summary.grossSubtotal)}</span>
                </div>
                <div className="flex justify-between text-[#0e6b4c]">
                  <span>Item Discount:</span>
                  <span className="font-mono">
                    {summary.itemDiscountTotal > 0
                      ? `-₹${formatCleanNumber(summary.itemDiscountTotal)}`
                      : "₹0"}
                  </span>
                </div>
                <div className="flex justify-between text-[#0e6b4c]">
                  <span>Additional Discount:</span>
                  <span className="font-mono">
                    {summary.additionalDiscount > 0
                      ? `-₹${formatCleanNumber(summary.additionalDiscount)}`
                      : "₹0"}
                  </span>
                </div>
                <div className="flex justify-between text-[#0e6b4c]">
                  <span>Customer Discount:</span>
                  <span className="font-mono">
                    {summary.customerDiscount > 0
                      ? `-₹${formatCleanNumber(summary.customerDiscount)}`
                      : "₹0"}
                  </span>
                </div>
                <div className="flex justify-between text-[#0e6b4c]">
                  <span>Coupon Discount{bill.couponCode ? ` (${bill.couponCode})` : ""}:</span>
                  <span className="font-mono">
                    {summary.couponDiscount > 0
                      ? `-₹${formatCleanNumber(summary.couponDiscount)}`
                      : "₹0"}
                  </span>
                </div>
                <div className="flex justify-between text-[#0e6b4c] font-medium pt-1 border-t border-dashed border-[#99d8b5]">
                  <span>Total Discount:</span>
                  <span className="font-mono">
                    {summary.totalDiscount > 0
                      ? `-₹${formatCleanNumber(summary.totalDiscount)}`
                      : "₹0"}
                  </span>
                </div>
                {summary.returnDeduction > 0 && (
                  <div className="flex justify-between text-[#8b1e2b]">
                    <span>Return Items Less:</span>
                    <span className="font-mono">-₹{formatCleanNumber(summary.returnDeduction)}</span>
                  </div>
                )}
                {summary.exchangeItemDeduction > 0 && (
                  <div className="flex justify-between text-[#312e81]">
                    <span>Exchange Items Less:</span>
                    <span className="font-mono">-₹{formatCleanNumber(summary.exchangeItemDeduction)}</span>
                  </div>
                )}
                {(bill.exchangeAmount || 0) > 0 && (
                  <div className="flex justify-between text-[#312e81]">
                    <span>Exchange ({bill.exchangeNo || bill.exchangeBillNo || "Credit"}):</span>
                    <span className="font-mono">
                      -₹{formatCleanNumber(bill.exchangeAmount || 0)}
                    </span>
                  </div>
                )}
                <div className={`border-t-2 border-[#cbd5e1] pt-2 mt-1 flex justify-between text-base font-medium ${bill.totalAmount < 0 ? "text-[#8b1e2b]" : "text-[#0e6b4c]"}`}>
                  <span>{bill.totalAmount < 0 ? "Refund to Customer:" : "Net Payable:"}</span>
                  <span className="font-mono">
                    {bill.totalAmount < 0
                      ? `-₹${formatCleanNumber(Math.abs(bill.totalAmount))}`
                      : `₹${formatCleanNumber(bill.totalAmount)}`}
                  </span>
                </div>
                <div className={`text-right text-[10px] ${bill.totalAmount < 0 ? "text-[#8b1e2b]" : "text-[#64748b]"}`}>
                  {bill.totalAmount < 0
                    ? `(Cash Refunded to Customer: ₹${formatCleanNumber(Math.abs(bill.totalAmount))})`
                    : "(Inclusive of all taxes)"}
                </div>
                <div className="border-t border-dashed border-[#cbd5e1] pt-1.5 flex justify-between text-[11px]">
                  <span className="text-[#64748b]">Payment Mode:</span>
                  <span className="font-medium uppercase">{bill.paymentMethod}</span>
                </div>
              </div>
            </div>

            {/* Bank Details */}
            {invoice.showBankDetails &&
              (invoice.bankName || invoice.accountNumber || invoice.ifscCode || invoice.upiId) && (
                <div className="mt-4 rounded-[3px] border border-[#cbd5e1] bg-[#f8fafc] px-3.5 py-2.5 text-[11px]">
                  <div className="text-[10px] font-medium uppercase text-[#991b1b] mb-1">
                    Bank &amp; Payment Details
                  </div>
                  <div className="flex flex-wrap gap-x-5 gap-y-1 text-[#334155]">
                    {invoice.bankName && <span>Bank: {invoice.bankName}</span>}
                    {invoice.accountNumber && <span>A/C No: {invoice.accountNumber}</span>}
                    {invoice.ifscCode && <span>IFSC: {invoice.ifscCode}</span>}
                    {invoice.upiId && <span>UPI ID: {invoice.upiId}</span>}
                  </div>
                </div>
              )}

            {/* Terms & Signatory */}
            <div className="mt-6 border-t border-[#cbd5e1] pt-4 flex flex-col sm:flex-row justify-between items-start sm:items-end gap-6">
              <div className="text-[10px] text-[#64748b] max-w-md space-y-0.5">
                {termsLines.length > 0 && (
                  <>
                    <div className="font-medium text-[#334155]">Terms &amp; Conditions:</div>
                    {termsLines.map((line, i) => (
                      <div key={i}>{line}</div>
                    ))}
                  </>
                )}
              </div>
              {invoice.showSignatory && (
                <div className="text-center shrink-0 self-end">
                  <div className="h-9" />
                  <div className="border-t border-[#94a3b8] w-40 pt-1 text-[11px] font-medium text-[#0f172a]">
                    {invoice.signatoryLabel || "Authorized Signatory"}
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : (
          /* ================= VIEW 2: 80MM / 58MM THERMAL RECEIPT ================= */
          <div
            className={`rounded-[3px] border border-dashed border-[#94a3b8] bg-white p-5 shadow-sm text-[#0f172a] font-mono text-[11px] leading-relaxed print:border-0 print:shadow-none ${
              is58mm ? "w-full max-w-[240px]" : "w-full max-w-[330px]"
            }`}
          >
            <div className="text-center space-y-0.5">
              {thermal.showLogo !== false && logoDataUrl && (
                <div className="pb-2 flex justify-center">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={logoDataUrl}
                    alt="Store Logo"
                    className={`object-contain max-w-full ${
                      is58mm ? "max-h-14 w-36" : "max-h-18 w-48"
                    }`}
                  />
                </div>
              )}
              <div className="text-sm font-medium tracking-wide uppercase">
                {thermalHeaderName}
              </div>
              {thermal.showTagline && profile.tagline && (
                <div className="text-[10px] text-[#475569] uppercase">{profile.tagline}</div>
              )}
              {thermal.showAddress && addressLine && (
                <div className="text-[10px] text-[#475569]">{addressLine}</div>
              )}
              {(thermal.showMobile && profile.mobile) || (thermal.showGstNumber && profile.gstNumber) ? (
                <div className="text-[10px]">
                  {thermal.showMobile && profile.mobile ? `Ph: ${profile.mobile}` : ""}
                  {thermal.showMobile && profile.mobile && thermal.showGstNumber && profile.gstNumber
                    ? " | "
                    : ""}
                  {thermal.showGstNumber && profile.gstNumber ? `GSTIN: ${profile.gstNumber}` : ""}
                </div>
              ) : null}
              {thermal.showEmail && profile.email && (
                <div className="text-[10px]">Email: {profile.email}</div>
              )}
            </div>

            <div className="border-t border-dashed border-[#94a3b8] my-2.5" />

            <div className="flex justify-between text-[10px]">
              <span>Bill No: {bill.billNo}</span>
              <span>Date: {billDateObj.toLocaleDateString("en-IN")}</span>
            </div>
            <div className="flex justify-between text-[10px]">
              <span>
                Time:{" "}
                {billDateObj.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
              </span>
              <span>Lane: POS-01</span>
            </div>

            {thermal.showCustomerDetails && (
              <div className="mt-1.5 rounded-[3px] bg-[#f8fafc] border border-[#cbd5e1] px-2 py-1 text-[10px]">
                {bill.customer
                  ? `Customer: ${bill.customer.customerName}${bill.customer.mobile ? ` (${bill.customer.mobile})` : ""}`
                  : "Customer: Walk-in Retail Buyer"}
              </div>
            )}

            <div className="border-t border-dashed border-[#94a3b8] my-2.5" />

            <table className="w-full border-collapse text-[10.5px]">
              <thead>
                <tr className="border-b border-[#cbd5e1]">
                  <th className="py-1 text-left">Item</th>
                  <th className="py-1 text-center w-8">Qty</th>
                  <th className="py-1 text-right w-14">Rate</th>
                  <th className="py-1 text-right w-16">Amt</th>
                </tr>
              </thead>
              <tbody>
                {bill.items.map((item, idx) => {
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
                  const lineAddDisc =
                    isRet || isExc ? 0 : Math.max(0, Number(item.additionalDiscount) || 0);
                  return (
                    <tr key={item.id || idx} className="border-b border-dashed border-[#e2e8f0]">
                      <td className="py-1.5 pr-1">
                        <div className={`font-medium ${isRet || isExc ? "text-[#8b1e2b]" : "text-[#0f172a]"}`}>
                          {isRet ? "[RETURN] " : isExc ? "[EXCHANGE] " : ""}
                          {!isRet && !isExc && item.employeeId ? `[${item.employeeId}] ` : ""}
                          {item.title}
                        </div>
                        <div className="text-[9px] text-[#64748b]">
                          {!isRet && !isExc
                            ? `MRP: ₹${formatCleanNumber(listUnit)} • Disc: -₹${formatCleanNumber(lineDisc)}`
                            : ""}
                          {lineAddDisc > 0 ? ` • Add.Dis: -₹${formatCleanNumber(lineAddDisc)}` : ""}
                          {thermal.showItemBarcode && item.barcode
                            ? `${!isRet && !isExc ? " • " : ""}BC: ${item.barcode}`
                            : ""}
                        </div>
                      </td>
                      <td className="py-1.5 text-center align-top">{qty}</td>
                      <td className="py-1.5 text-right align-top">
                        ₹{formatCleanNumber(item.price)}
                      </td>
                      <td className={`py-1.5 text-right align-top font-medium ${item.total < 0 ? "text-[#8b1e2b]" : ""}`}>
                        {item.total < 0
                          ? `-₹${formatCleanNumber(Math.abs(item.total))}`
                          : `₹${formatCleanNumber(item.total)}`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <div className="border-t border-dashed border-[#94a3b8] my-2.5" />

            <div className="space-y-1 text-[10.5px]">
              <div className="flex justify-between font-medium">
                <span>Subtotal ({bill.totalQuantity} items):</span>
                <span>₹{formatCleanNumber(summary.grossSubtotal)}</span>
              </div>
              <div className="flex justify-between text-[#0e6b4c]">
                <span>Item Discount:</span>
                <span>
                  {summary.itemDiscountTotal > 0
                    ? `-₹${formatCleanNumber(summary.itemDiscountTotal)}`
                    : "₹0"}
                </span>
              </div>
              <div className="flex justify-between text-[#0e6b4c]">
                <span>Additional Discount:</span>
                <span>
                  {summary.additionalDiscount > 0
                    ? `-₹${formatCleanNumber(summary.additionalDiscount)}`
                    : "₹0"}
                </span>
              </div>
              <div className="flex justify-between text-[#0e6b4c]">
                <span>Customer Discount:</span>
                <span>
                  {summary.customerDiscount > 0
                    ? `-₹${formatCleanNumber(summary.customerDiscount)}`
                    : "₹0"}
                </span>
              </div>
              <div className="flex justify-between text-[#0e6b4c]">
                <span>Coupon Discount{bill.couponCode ? ` (${bill.couponCode})` : ""}:</span>
                <span>
                  {summary.couponDiscount > 0
                    ? `-₹${formatCleanNumber(summary.couponDiscount)}`
                    : "₹0"}
                </span>
              </div>
              <div className="flex justify-between font-medium text-[#0e6b4c]">
                <span>Total Discount:</span>
                <span>
                  {summary.totalDiscount > 0
                    ? `-₹${formatCleanNumber(summary.totalDiscount)}`
                    : "₹0"}
                </span>
              </div>
              {summary.returnDeduction > 0 && (
                <div className="flex justify-between text-[#8b1e2b]">
                  <span>Return Items Less:</span>
                  <span>-₹{formatCleanNumber(summary.returnDeduction)}</span>
                </div>
              )}
              {summary.exchangeItemDeduction > 0 && (
                <div className="flex justify-between text-[#312e81]">
                  <span>Exchange Items Less:</span>
                  <span>-₹{formatCleanNumber(summary.exchangeItemDeduction)}</span>
                </div>
              )}
              {(bill.exchangeAmount || 0) > 0 && (
                <div className="flex justify-between text-[#312e81]">
                  <span>Exchange ({bill.exchangeNo || bill.exchangeBillNo || "Credit"}):</span>
                  <span>-₹{formatCleanNumber(bill.exchangeAmount || 0)}</span>
                </div>
              )}
            </div>

            <div className={`border-t-2 border-[#0f172a] mt-2 pt-1.5 flex justify-between text-sm font-medium ${bill.totalAmount < 0 ? "text-[#8b1e2b]" : ""}`}>
              <span>{bill.totalAmount < 0 ? "REFUND TO CUST:" : "NET PAYABLE:"}</span>
              <span>
                {bill.totalAmount < 0
                  ? `-₹${formatCleanNumber(Math.abs(bill.totalAmount))}`
                  : `₹${formatCleanNumber(bill.totalAmount)}`}
              </span>
            </div>
            <div className={`text-center text-[9.5px] mt-0.5 ${bill.totalAmount < 0 ? "text-[#8b1e2b] font-medium" : "text-[#64748b]"}`}>
              {bill.totalAmount < 0
                ? `(Cash Refunded to Customer: ₹${formatCleanNumber(Math.abs(bill.totalAmount))})`
                : "(Inclusive of all taxes)"}
            </div>

            {thermal.showPaymentMode && (
              <>
                <div className="border-t border-dashed border-[#94a3b8] my-2.5" />
                <div className="text-center text-[10px]">
                  Payment Mode: <span className="uppercase">{bill.paymentMethod}</span>
                </div>
                {bill.paymentMethod === "split" && bill.paymentSplit && (
                  <div className="text-center text-[9.5px] text-[#475569]">
                    Cash: ₹{formatCleanNumber(bill.paymentSplit.cash || 0)} | UPI: ₹
                    {formatCleanNumber(bill.paymentSplit.upi || 0)} | Card: ₹
                    {formatCleanNumber(bill.paymentSplit.card || 0)}
                  </div>
                )}
              </>
            )}

            <div className="border-t border-dashed border-[#94a3b8] my-2.5" />
            <div className="text-center space-y-1">
              <div className="text-[10.5px] font-medium">
                {thermal.footerGreeting || "THANK YOU FOR YOUR VISIT!"}
              </div>
              {thermal.returnPolicy && (
                <div className="text-[9px] text-[#64748b]">{thermal.returnPolicy}</div>
              )}
              {thermal.terminalTag && (
                <div className="text-[9.5px] text-[#94a3b8] pt-1">{thermal.terminalTag}</div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
