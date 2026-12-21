"use client";

import { FileText, Printer, Receipt, X } from "lucide-react";
import { computeBillRefundBreakdown } from "@/lib/analyticsHelpers";
import { printA4Invoice, printThermalReceipt } from "@/lib/printReceipt";
import { formatCleanNumber, formatCurrency, type SettledBill } from "@/lib/salesTypes";

interface AnalyticsBillModalProps {
  bill: SettledBill | null;
  onClose: () => void;
}

export default function AnalyticsBillModal({ bill, onClose }: AnalyticsBillModalProps) {
  if (!bill) return null;

  const breakdown = computeBillRefundBreakdown(bill);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0f172a]/55 p-4 font-sans">
      <div className="w-full max-w-2xl rounded-[3px] border border-[#cbd5e1] bg-white shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="px-5 py-3 border-b border-[#96410f] flex items-center justify-between bg-[#b85418] text-white shrink-0">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-[3px] border border-[#d67a42] bg-[#9e4510] text-white">
              <Receipt className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-medium text-white">
                Bill Details — {bill.billNo}
              </h3>
              <span className="text-[10px] text-white/85 font-mono">
                {new Date(bill.timestamp || bill.date).toLocaleString("en-IN")}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-7 w-7 rounded-[3px] border border-[#d67a42] bg-[#9e4510] hover:bg-[#8a3a0c] flex items-center justify-center text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3 p-3 rounded-[3px] border border-[#cbd5e1] bg-[#f8fafc]">
            <div>
              <span className="text-[10px] font-medium text-[#991b1b] uppercase">Customer</span>
              <div className="font-medium text-[#0f172a] mt-0.5">
                {bill.customer ? bill.customer.customerName : "Walk-in Retail Buyer"}
              </div>
              {bill.customer?.mobile && (
                <div className="text-[#475569] font-mono">Mobile: {bill.customer.mobile}</div>
              )}
            </div>
            <div>
              <span className="text-[10px] font-medium text-[#991b1b] uppercase">Payment &amp; Store</span>
              <div className="font-medium text-[#0e6b4c] uppercase mt-0.5">
                Mode: {bill.paymentMethod}
              </div>
              <div className="text-[#475569]">Store: {bill.store || "Main Branch"}</div>
            </div>
          </div>

          <div>
            <h4 className="font-medium text-[#991b1b] mb-2">Line Items:</h4>
            <div className="rounded-[3px] border border-[#cbd5e1] overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-[#83c7ed] border-b border-[#60acd6] text-[10px] uppercase font-medium text-[#0f172a]">
                  <tr>
                    <th className="p-2 border-r border-[#6eb8e1]">Item</th>
                    <th className="p-2 border-r border-[#6eb8e1]">Category</th>
                    <th className="p-2 border-r border-[#6eb8e1] text-center">Qty</th>
                    <th className="p-2 border-r border-[#6eb8e1] text-right">Rate</th>
                    <th className="p-2 border-r border-[#6eb8e1] text-right">Disc</th>
                    <th className="p-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#d8e3ec]">
                  {(bill.items || []).map((item, idx) => {
                    const qty = Math.max(1, Number(item.quantity) || 1);
                    const isRet = item.lineType === "return";
                    const isExc = item.lineType === "exchange";
                    const listUnit =
                      typeof item.listPrice === "number" && item.listPrice > 0
                        ? item.listPrice
                        : item.price;
                    const itemDisc =
                      isRet || isExc
                        ? 0
                        : Math.max(0, listUnit - item.price) * qty +
                          (Number(item.discount) || 0) +
                          (Number(item.additionalDiscount) || 0);
                    return (
                      <tr
                        key={`${item.id}_${idx}`}
                        className={`${idx % 2 === 0 ? "bg-white" : "bg-[#eef7fc]"}`}
                      >
                        <td className="p-2 border-r border-[#e2e8f0]">
                          <div className={`font-medium ${isRet || isExc ? "text-[#8b1e2b]" : "text-[#0f172a]"}`}>
                            {isRet ? "[RETURN] " : isExc ? "[EXCHANGE] " : ""}
                            {item.title}
                          </div>
                          <div className="text-[10px] text-[#64748b] font-mono">
                            BC: {item.barcode || "—"} {item.shortcode ? `| SC: ${item.shortcode}` : ""}
                          </div>
                        </td>
                        <td className="p-2 border-r border-[#e2e8f0] text-[#334155]">
                          {item.categoryName || "General"}
                        </td>
                        <td className="p-2 border-r border-[#e2e8f0] text-center font-mono">
                          {item.quantity}
                        </td>
                        <td className="p-2 border-r border-[#e2e8f0] text-right font-mono">
                          ₹{formatCleanNumber(item.price)}
                        </td>
                        <td className="p-2 border-r border-[#e2e8f0] text-right font-mono text-[#0e6b4c]">
                          {itemDisc > 0 ? `-₹${formatCleanNumber(itemDisc)}` : "₹0"}
                        </td>
                        <td
                          className={`p-2 text-right font-mono font-medium ${
                            item.total < 0 ? "text-[#8b1e2b]" : "text-[#0f172a]"
                          }`}
                        >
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
          </div>

          <div className="rounded-[3px] border border-[#cbd5e1] bg-[#f8fafc] p-3 space-y-1.5 font-mono text-xs">
            <div className="flex justify-between">
              <span className="text-[#475569] font-sans">Gross Sales Subtotal</span>
              <span className="font-medium text-[#0f172a]">
                {formatCurrency(breakdown.grossSaleAmount)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#475569] font-sans">Total Discount</span>
              <span className="text-[#0e6b4c]">-₹{formatCleanNumber(breakdown.discountTotal)}</span>
            </div>
            {breakdown.exchangeCreditValue > 0 && (
              <div className="flex justify-between text-[#8b1e2b]">
                <span className="font-sans">
                  Exchange Credit / Refund {bill.exchangeNo ? `(${bill.exchangeNo})` : ""}
                </span>
                <span>
                  Credit ₹{formatCleanNumber(breakdown.exchangeCreditValue)}
                  {breakdown.exchangeRefundPaid > 0
                    ? ` (Refund Paid: ₹${formatCleanNumber(breakdown.exchangeRefundPaid)})`
                    : ""}
                </span>
              </div>
            )}
            {breakdown.returnCreditValue > 0 && (
              <div className="flex justify-between text-[#78350f]">
                <span className="font-sans">Return Value / Refund</span>
                <span>
                  Return ₹{formatCleanNumber(breakdown.returnCreditValue)}
                  {breakdown.returnRefundPaid > 0
                    ? ` (Refund Paid: ₹${formatCleanNumber(breakdown.returnRefundPaid)})`
                    : ""}
                </span>
              </div>
            )}
            <div className="flex justify-between border-t border-[#cbd5e1] pt-1.5 text-sm font-medium">
              <span className="font-sans text-[#0f172a]">
                {breakdown.netAmount < 0 ? "Net Refunded to Customer" : "Net Bill Amount"}
              </span>
              <span className={breakdown.netAmount < 0 ? "text-[#8b1e2b]" : "text-[#0e6b4c]"}>
                {breakdown.netAmount < 0
                  ? `-₹${formatCleanNumber(Math.abs(breakdown.netAmount))}`
                  : formatCurrency(breakdown.netAmount)}
              </span>
            </div>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-[#cbd5e1] bg-[#f4f5f7] flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={() => printA4Invoice(bill)}
            className="inline-flex items-center gap-1.5 rounded-[3px] border border-[#99d8b5] bg-[#eefcf3] hover:bg-[#ddf7ec] px-3 py-1.5 text-xs font-medium text-[#157444] cursor-pointer"
          >
            <FileText className="h-3.5 w-3.5" />
            <span>A4 Invoice</span>
          </button>
          <button
            type="button"
            onClick={() => printThermalReceipt(bill)}
            className="inline-flex items-center gap-1.5 rounded-[3px] border border-[#cbd5e1] bg-white hover:bg-[#eef7fc] px-3 py-1.5 text-xs font-medium text-[#0f172a] cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5 text-[#b85418]" />
            <span>Print Thermal</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-[3px] border border-[#cbd5e1] bg-white hover:bg-[#f1f5f9] px-3 py-1.5 text-xs font-medium text-[#334155] cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
