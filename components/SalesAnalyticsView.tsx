"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Banknote,
  BarChart3,
  CreditCard,
  Eye,
  FileText,
  Printer,
  Receipt,
  Search,
  Smartphone,
  Split,
} from "lucide-react";
import Toast, { type ToastMessage } from "@/components/Toast";
import SearchableDropdown from "@/components/SearchableDropdown";
import CustomDateTimePicker from "@/components/CustomDateTimePicker";
import AnalyticsSubNav from "@/components/AnalyticsSubNav";
import AnalyticsBillModal from "@/components/AnalyticsBillModal";
import {
  DATE_PRESET_OPTIONS,
  formatLocalIsoDate,
  getDatePresetDisplayLabel,
  getDateRangeForPreset,
  type AnalyticsDatePreset,
} from "@/lib/dateFilter";
import {
  computeBillRefundBreakdown,
  exportRowsToCsv,
  fetchAnalyticsDataset,
  getBillTimestampMs,
  isBillInDateRange,
  type AnalyticsDataset,
  type BillRefundBreakdown,
} from "@/lib/analyticsHelpers";
import { printA4Invoice, printThermalReceipt } from "@/lib/printReceipt";
import { formatCleanNumber, formatCurrency, type SettledBill } from "@/lib/salesTypes";

interface SalesBillRow {
  bill: SettledBill;
  breakdown: BillRefundBreakdown;
}

export default function SalesAnalyticsView() {
  const [dataset, setDataset] = useState<AnalyticsDataset | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [datePreset, setDatePreset] = useState<AnalyticsDatePreset>("today");
  const [customStartDate, setCustomStartDate] = useState<string>(() =>
    formatLocalIsoDate(new Date())
  );
  const [customEndDate, setCustomEndDate] = useState<string>(() =>
    formatLocalIsoDate(new Date())
  );
  const [paymentFilter, setPaymentFilter] = useState<string>("all");
  const [refundFilter, setRefundFilter] = useState<"all" | "with_refunds" | "sale_only">("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [viewingBill, setViewingBill] = useState<SettledBill | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const next = await fetchAnalyticsDataset();
      setDataset(next);
    } catch (err) {
      console.error("Failed to load sales analytics:", err);
      setToast({ type: "error", message: "Failed to load sales analytics data." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetchAnalyticsDataset()
      .then((next) => {
        if (active) setDataset(next);
      })
      .catch((err) => {
        console.error("Failed to load sales analytics:", err);
        if (active) {
          setToast({ type: "error", message: "Failed to load sales analytics data." });
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const activeRange = useMemo(
    () => getDateRangeForPreset(datePreset, customStartDate, customEndDate),
    [datePreset, customStartDate, customEndDate]
  );

  const matchedRows: SalesBillRow[] = useMemo(() => {
    if (!dataset) return [];
    const q = searchQuery.trim().toLowerCase();
    const rows: SalesBillRow[] = [];

    for (const bill of dataset.bills) {
      if (!isBillInDateRange(bill, activeRange.startMs, activeRange.endMs)) continue;
      if (paymentFilter !== "all" && bill.paymentMethod !== paymentFilter) continue;

      const breakdown = computeBillRefundBreakdown(bill);
      const hasAnyRefundOrCredit =
        breakdown.exchangeRefundPaid > 0 ||
        breakdown.returnRefundPaid > 0 ||
        breakdown.exchangeCreditValue > 0 ||
        breakdown.returnCreditValue > 0;

      if (refundFilter === "with_refunds" && !hasAnyRefundOrCredit) continue;
      if (refundFilter === "sale_only" && hasAnyRefundOrCredit) continue;

      if (q) {
        const matchBillNo = bill.billNo?.toLowerCase().includes(q);
        const matchCust =
          bill.customer?.customerName?.toLowerCase().includes(q) ||
          bill.customer?.mobile?.includes(q);
        const matchItem = bill.items?.some(
          (it) =>
            it.title?.toLowerCase().includes(q) ||
            it.barcode?.toLowerCase().includes(q) ||
            it.shortcode?.toLowerCase().includes(q)
        );
        if (!matchBillNo && !matchCust && !matchItem) continue;
      }

      rows.push({ bill, breakdown });
    }

    return rows;
  }, [dataset, activeRange, paymentFilter, refundFilter, searchQuery]);

  const totals = useMemo(() => {
    return matchedRows.reduce(
      (acc, { bill, breakdown }) => {
        acc.totalUnits += Number(bill.totalQuantity) || 0;
        acc.grossSales += breakdown.grossSaleAmount;
        acc.discountTotal += breakdown.discountTotal;
        acc.exchangeRefundPaid += breakdown.exchangeRefundPaid;
        acc.exchangeCreditValue += breakdown.exchangeCreditValue;
        acc.returnRefundPaid += breakdown.returnRefundPaid;
        acc.returnCreditValue += breakdown.returnCreditValue;
        acc.netAmount += breakdown.netAmount;
        return acc;
      },
      {
        totalUnits: 0,
        grossSales: 0,
        discountTotal: 0,
        exchangeRefundPaid: 0,
        exchangeCreditValue: 0,
        returnRefundPaid: 0,
        returnCreditValue: 0,
        netAmount: 0,
      }
    );
  }, [matchedRows]);

  const handleExportCsv = () => {
    if (matchedRows.length === 0) return;
    const rangeLabel = getDatePresetDisplayLabel(datePreset, customStartDate, customEndDate);
    const headers = [
      "Bill No",
      "Date",
      "Customer",
      "Mobile",
      "Items",
      "Qty",
      "Payment Mode",
      "Gross Sale",
      "Discount",
      "Exchanged Refund",
      "Exchange Credit Adjusted",
      "Return Refunded",
      "Return Credit Adjusted",
      "Net Amount",
    ];
    const rows = matchedRows.map(({ bill, breakdown }) => [
      bill.billNo,
      new Date(getBillTimestampMs(bill)).toLocaleString("en-IN"),
      bill.customer?.customerName || "Walk-in Retail Buyer",
      bill.customer?.mobile || "",
      bill.itemCount,
      bill.totalQuantity,
      bill.paymentMethod,
      breakdown.grossSaleAmount,
      breakdown.discountTotal,
      breakdown.exchangeRefundPaid,
      breakdown.exchangeCreditValue,
      breakdown.returnRefundPaid,
      breakdown.returnCreditValue,
      breakdown.netAmount,
    ]);
    exportRowsToCsv(
      `sales-analytics-${formatLocalIsoDate(new Date())}.csv`,
      headers,
      rows
    );
    setToast({
      type: "success",
      message: `Exported ${matchedRows.length} bills (${rangeLabel}) to CSV.`,
    });
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 md:h-full md:overflow-hidden bg-[#f3f5f8] text-[#0f172a] select-none">
      <Toast toast={toast} onClose={() => setToast(null)} />
      <AnalyticsBillModal bill={viewingBill} onClose={() => setViewingBill(null)} />

      <AnalyticsSubNav
        activeSection="sales"
        title="Sales Analytics"
        subtitleCountLabel={`${matchedRows.length} ${matchedRows.length === 1 ? "bill" : "bills"}`}
        loading={loading}
        onRefresh={loadData}
        onExportCsv={handleExportCsv}
        disableExport={matchedRows.length === 0}
      />

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#cbd5e1] px-4 py-2 bg-[#f4f5f7] text-xs shrink-0">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
          <div className="w-40">
            <SearchableDropdown
              size="sm"
              value={datePreset}
              onChange={(val) => setDatePreset((val || "today") as AnalyticsDatePreset)}
              searchPlaceholder="Date range..."
              options={DATE_PRESET_OPTIONS}
            />
          </div>

          {datePreset === "custom" && (
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="w-36">
                <CustomDateTimePicker
                  mode="date"
                  size="sm"
                  value={customStartDate}
                  onChange={setCustomStartDate}
                  placeholder="From date..."
                />
              </div>
              <span className="text-[11px] text-[#475569]">to</span>
              <div className="w-36">
                <CustomDateTimePicker
                  mode="date"
                  size="sm"
                  value={customEndDate}
                  onChange={setCustomEndDate}
                  placeholder="To date..."
                />
              </div>
            </div>
          )}

          <div className="w-40">
            <SearchableDropdown
              size="sm"
              value={paymentFilter}
              onChange={(val) => setPaymentFilter(val || "all")}
              searchPlaceholder="Payment mode..."
              options={[
                { value: "all", label: "All Payment Modes" },
                { value: "cash", label: "Cash Only" },
                { value: "upi", label: "UPI Only" },
                { value: "card", label: "Card Only" },
                { value: "split", label: "Split Tender" },
              ]}
            />
          </div>

          <div className="w-44">
            <SearchableDropdown
              size="sm"
              value={refundFilter}
              onChange={(val) =>
                setRefundFilter((val || "all") as "all" | "with_refunds" | "sale_only")
              }
              searchPlaceholder="Bill filter..."
              options={[
                { value: "all", label: "All Bills" },
                { value: "with_refunds", label: "With Exchange / Return" },
                { value: "sale_only", label: "Sale Bills Only" },
              ]}
            />
          </div>

          <div className="relative flex-1 min-w-[180px] max-w-xs">
            <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-[#475569]" />
            <input
              type="text"
              placeholder="Search bill no, customer, item..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-[3px] border border-[#cbd5e1] bg-white pl-8 pr-3 py-1.5 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
            />
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs text-[#475569] font-mono">
          <span>
            Range:{" "}
            <span className="text-[#0f172a] font-medium">
              {getDatePresetDisplayLabel(datePreset, customStartDate, customEndDate)}
            </span>
          </span>
        </div>
      </div>

      {/* Bills List Container */}
      <div className="flex-1 md:overflow-auto bg-[#f3f5f8] p-3 sm:p-4">
        {loading ? (
          <div className="flex flex-col items-center justify-center h-64 gap-3 text-[#475569] rounded-[3px] border border-[#cbd5e1] bg-white">
            <BarChart3 className="h-6 w-6 animate-pulse text-[#b85418]" />
            <span className="text-xs font-mono">Loading sales analytics...</span>
          </div>
        ) : matchedRows.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-72 text-center p-6 rounded-[3px] border border-[#cbd5e1] bg-white">
            <div className="flex h-12 w-12 items-center justify-center rounded-[3px] bg-[#eef7fc] text-[#b85418] mb-3 border border-[#cbd5e1]">
              <BarChart3 className="h-6 w-6" />
            </div>
            <h3 className="text-sm font-medium text-[#0f172a]">No Sales Bills Found</h3>
            <p className="text-xs text-[#475569] max-w-sm mt-1">
              No settled bills match the selected date range and filters.
            </p>
          </div>
        ) : (
          <>
            {/* Mobile Card List */}
            <div className="md:hidden space-y-2.5">
              {matchedRows.map(({ bill, breakdown }) => (
                <div
                  key={bill.id}
                  className="rounded-[3px] border border-[#cbd5e1] bg-white p-3.5 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <button
                        type="button"
                        onClick={() => setViewingBill(bill)}
                        className="font-mono text-sm font-medium text-[#0f172a] hover:text-[#15803d] cursor-pointer"
                      >
                        {bill.billNo}
                      </button>
                      <div className="text-[10.5px] font-mono text-[#475569]">
                        {new Date(getBillTimestampMs(bill)).toLocaleString("en-IN")}
                      </div>
                    </div>
                    <div className="text-right">
                      <div
                        className={`font-mono text-sm font-medium ${
                          breakdown.netAmount < 0 ? "text-[#8b1e2b]" : "text-[#0e6b4c]"
                        }`}
                      >
                        {breakdown.netAmount < 0
                          ? `-₹${formatCleanNumber(Math.abs(breakdown.netAmount))}`
                          : formatCurrency(breakdown.netAmount)}
                      </div>
                      <span className="text-[10px] font-mono uppercase text-[#475569]">
                        {bill.paymentMethod}
                      </span>
                    </div>
                  </div>

                  {(breakdown.exchangeRefundPaid > 0 ||
                    breakdown.exchangeCreditValue > 0 ||
                    breakdown.returnRefundPaid > 0 ||
                    breakdown.returnCreditValue > 0) && (
                    <div className="flex flex-wrap gap-1.5 text-[10.5px] font-mono">
                      {(breakdown.exchangeRefundPaid > 0 ||
                        breakdown.exchangeCreditValue > 0) && (
                        <span className="rounded-[3px] border border-[#e2b4b4] bg-[#f6dfe1] px-2 py-0.5 text-[#8b1e2b]">
                          Exch Refund:{" "}
                          {breakdown.exchangeRefundPaid > 0
                            ? `-₹${formatCleanNumber(breakdown.exchangeRefundPaid)}`
                            : `Credit ₹${formatCleanNumber(breakdown.exchangeCreditValue)}`}
                        </span>
                      )}
                      {(breakdown.returnRefundPaid > 0 || breakdown.returnCreditValue > 0) && (
                        <span className="rounded-[3px] border border-[#e7ce7e] bg-[#fcf3cf] px-2 py-0.5 text-[#78350f]">
                          Return Refund:{" "}
                          {breakdown.returnRefundPaid > 0
                            ? `-₹${formatCleanNumber(breakdown.returnRefundPaid)}`
                            : `Adj ₹${formatCleanNumber(breakdown.returnCreditValue)}`}
                        </span>
                      )}
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-2 border-t border-[#dbe6f0] text-xs">
                    <span className="text-[#475569] truncate">
                      {bill.customer?.customerName || "Walk-in Retail Buyer"}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => printA4Invoice(bill)}
                        className="rounded-[3px] border border-[#99d8b5] bg-[#eefcf3] px-2 py-1 text-[11px] font-medium text-[#157444] cursor-pointer"
                      >
                        A4
                      </button>
                      <button
                        type="button"
                        onClick={() => printThermalReceipt(bill)}
                        className="rounded-[3px] border border-[#cbd5e1] bg-white px-2 py-1 text-[11px] font-medium text-[#0f172a] cursor-pointer"
                      >
                        Print
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewingBill(bill)}
                        className="rounded-[3px] border border-[#cbd5e1] bg-[#eef7fc] px-2 py-1 text-[11px] font-medium text-[#b85418] cursor-pointer"
                      >
                        View
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Spreadsheet Table */}
            <div className="hidden md:block rounded-[3px] border border-[#cbd5e1] bg-white overflow-x-auto shadow-xs">
              <table className="w-full min-w-[1160px] text-left text-xs border-collapse">
                <thead className="sticky top-0 bg-[#83c7ed] text-[#0f172a] border-b border-[#60acd6] font-medium whitespace-nowrap z-10">
                  <tr>
                    <th className="w-12 px-2 py-2 text-center border-r border-[#6eb8e1] font-mono text-[11px] uppercase tracking-wider">
                      #
                    </th>
                    <th className="px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] uppercase tracking-wider">
                      bill_no <span className="text-[10px] text-[#416a82] font-sans lowercase font-normal">invoice</span>
                    </th>
                    <th className="px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] uppercase tracking-wider">
                      date_time <span className="text-[10px] text-[#416a82] font-sans lowercase font-normal">stamp</span>
                    </th>
                    <th className="px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] uppercase tracking-wider">
                      customer <span className="text-[10px] text-[#416a82] font-sans lowercase font-normal">buyer</span>
                    </th>
                    <th className="px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] uppercase tracking-wider">
                      items <span className="text-[10px] text-[#416a82] font-sans lowercase font-normal">pcs</span>
                    </th>
                    <th className="px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] uppercase tracking-wider">
                      payment
                    </th>
                    <th className="px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] text-right uppercase tracking-wider">
                      gross_sale <span className="text-[10px] text-[#416a82] font-sans lowercase font-normal">inr</span>
                    </th>
                    <th className="px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] text-right uppercase tracking-wider">
                      discount <span className="text-[10px] text-[#416a82] font-sans lowercase font-normal">inr</span>
                    </th>
                    <th className="px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] text-right uppercase tracking-wider">
                      exchanged_refund <span className="text-[10px] text-[#416a82] font-sans lowercase font-normal">inr</span>
                    </th>
                    <th className="px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] text-right uppercase tracking-wider">
                      return_refunded <span className="text-[10px] text-[#416a82] font-sans lowercase font-normal">inr</span>
                    </th>
                    <th className="px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] text-right uppercase tracking-wider">
                      net_amount <span className="text-[10px] text-[#416a82] font-sans lowercase font-normal">inr</span>
                    </th>
                    <th className="px-3.5 py-2 font-mono text-[11px] text-right uppercase tracking-wider">
                      actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#dbe6f0] font-mono text-[11px] text-[#334155]">
                  {matchedRows.map(({ bill, breakdown }, idx) => (
                    <tr
                      key={bill.id}
                      className={`${idx % 2 === 0 ? "bg-white" : "bg-[#f7fbfe]"} hover:bg-[#eef7fc] transition-colors`}
                    >
                      <td className="px-2 py-1.5 border-r border-[#dbe6f0] text-center text-[#475569]">
                        {idx + 1}
                      </td>
                      <td className="px-3.5 py-2 border-r border-[#dbe6f0]">
                        <button
                          type="button"
                          onClick={() => setViewingBill(bill)}
                          className="inline-flex items-center gap-1.5 font-mono font-medium text-[#0f172a] hover:text-[#15803d] cursor-pointer"
                        >
                          <Receipt className="h-3.5 w-3.5 text-[#b85418] shrink-0" />
                          <span>{bill.billNo}</span>
                        </button>
                      </td>
                      <td className="px-3.5 py-2 border-r border-[#dbe6f0]">
                        <div className="text-[#0f172a] font-medium">
                          {new Date(getBillTimestampMs(bill)).toLocaleDateString("en-IN")}
                        </div>
                        <div className="text-[10px] text-[#475569]">
                          {new Date(getBillTimestampMs(bill)).toLocaleTimeString("en-IN", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </div>
                      </td>
                      <td className="px-3.5 py-2 border-r border-[#dbe6f0] font-sans">
                        <div className="font-medium text-[#0f172a]">
                          {bill.customer?.customerName || "Walk-in Retail Buyer"}
                        </div>
                        <div className="text-[10px] font-mono text-[#475569]">
                          {bill.customer?.mobile || "—"}
                        </div>
                      </td>
                      <td className="px-3.5 py-2 border-r border-[#dbe6f0] font-sans">
                        <div className="font-medium text-[#0f172a]">
                          {bill.itemCount} lines ({bill.totalQuantity} pcs)
                        </div>
                        <div className="text-[10px] text-[#475569] truncate max-w-[180px]">
                          {bill.items?.map((i) => i.title).join(", ") || "—"}
                        </div>
                      </td>
                      <td className="px-3.5 py-2 border-r border-[#dbe6f0] font-sans">
                        <span
                          className={`inline-flex items-center gap-1 rounded-[3px] border px-1.5 py-0.5 text-[10px] font-medium uppercase ${
                            bill.paymentMethod === "cash"
                              ? "bg-[#fcf3cf] text-[#78350f] border-[#ead387]"
                              : bill.paymentMethod === "upi"
                                ? "bg-[#e6e8fa] text-[#312e81] border-[#c5caf2]"
                                : bill.paymentMethod === "card"
                                  ? "bg-[#f6dfe1] text-[#8b1e2b] border-[#e2b4b4]"
                                  : "bg-[#ddf7ec] text-[#0e6b4c] border-[#99d8b5]"
                          }`}
                        >
                          {bill.paymentMethod === "cash" && <Banknote className="h-3 w-3" />}
                          {bill.paymentMethod === "upi" && <Smartphone className="h-3 w-3" />}
                          {bill.paymentMethod === "card" && <CreditCard className="h-3 w-3" />}
                          {bill.paymentMethod === "split" && <Split className="h-3 w-3" />}
                          <span>{bill.paymentMethod}</span>
                        </span>
                      </td>
                      <td className="px-3.5 py-2 border-r border-[#dbe6f0] text-right text-[#0f172a]">
                        {formatCurrency(breakdown.grossSaleAmount)}
                      </td>
                      <td className="px-3.5 py-2 border-r border-[#dbe6f0] text-right">
                        {breakdown.discountTotal > 0 ? (
                          <span className="rounded-[3px] border border-[#c7cbe8] bg-[#e6e8fa] px-1.5 py-0.5 text-[10px] text-[#312e81]">
                            -₹{formatCleanNumber(breakdown.discountTotal)}
                          </span>
                        ) : (
                          <span className="text-[#64748b]">₹0</span>
                        )}
                      </td>

                      {/* Exchanged Refund Column */}
                      <td className="px-3.5 py-2 border-r border-[#dbe6f0] text-right">
                        {breakdown.exchangeRefundPaid > 0 ? (
                          <div>
                            <span className="inline-block rounded-[3px] border border-[#e2b4b4] bg-[#f6dfe1] px-1.5 py-0.5 text-[10.5px] font-medium text-[#8b1e2b]">
                              -₹{formatCleanNumber(breakdown.exchangeRefundPaid)}
                            </span>
                            {breakdown.exchangeCreditValue > breakdown.exchangeRefundPaid && (
                              <div className="mt-0.5 text-[9.5px] font-sans text-[#475569]">
                                Exch Credit: ₹{formatCleanNumber(breakdown.exchangeCreditValue)}
                              </div>
                            )}
                          </div>
                        ) : breakdown.exchangeCreditValue > 0 ? (
                          <span className="inline-block rounded-[3px] border border-[#cbd5e1] bg-[#eef7fc] px-1.5 py-0.5 text-[10px] text-[#b85418]">
                            Adj: ₹{formatCleanNumber(breakdown.exchangeCreditValue)}
                          </span>
                        ) : (
                          <span className="text-[#64748b]">—</span>
                        )}
                      </td>

                      {/* Return Refunded Column */}
                      <td className="px-3.5 py-2 border-r border-[#dbe6f0] text-right">
                        {breakdown.returnRefundPaid > 0 ? (
                          <div>
                            <span className="inline-block rounded-[3px] border border-[#e7ce7e] bg-[#fcf3cf] px-1.5 py-0.5 text-[10.5px] font-medium text-[#78350f]">
                              -₹{formatCleanNumber(breakdown.returnRefundPaid)}
                            </span>
                            {breakdown.returnCreditValue > breakdown.returnRefundPaid && (
                              <div className="mt-0.5 text-[9.5px] font-sans text-[#475569]">
                                Ret Credit: ₹{formatCleanNumber(breakdown.returnCreditValue)}
                              </div>
                            )}
                          </div>
                        ) : breakdown.returnCreditValue > 0 ? (
                          <span className="inline-block rounded-[3px] border border-[#e7ce7e] bg-[#fcf3cf]/60 px-1.5 py-0.5 text-[10px] text-[#78350f]">
                            Adj: ₹{formatCleanNumber(breakdown.returnCreditValue)}
                          </span>
                        ) : (
                          <span className="text-[#64748b]">—</span>
                        )}
                      </td>

                      <td
                        className={`px-3.5 py-2 border-r border-[#dbe6f0] text-right font-medium ${
                          breakdown.netAmount < 0 ? "text-[#8b1e2b]" : "text-[#0e6b4c]"
                        }`}
                      >
                        {breakdown.netAmount < 0
                          ? `-₹${formatCleanNumber(Math.abs(breakdown.netAmount))}`
                          : formatCurrency(breakdown.netAmount)}
                      </td>
                      <td className="px-3.5 py-2 text-right font-sans">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => printA4Invoice(bill)}
                            className="inline-flex items-center gap-1 rounded-[3px] border border-[#99d8b5] bg-[#eefcf3] hover:bg-[#ddf7ec] px-2 py-1 text-[10.5px] font-medium text-[#157444] cursor-pointer"
                            title="Print A4 Invoice"
                          >
                            <FileText className="h-3 w-3" />
                            <span>A4</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => printThermalReceipt(bill)}
                            className="inline-flex items-center gap-1 rounded-[3px] border border-[#cbd5e1] bg-white hover:bg-[#eef7fc] px-2 py-1 text-[10.5px] font-medium text-[#0f172a] cursor-pointer"
                            title="Print Thermal Receipt"
                          >
                            <Printer className="h-3 w-3 text-[#475569]" />
                            <span>Print</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setViewingBill(bill)}
                            className="rounded-[3px] p-1 text-[#475569] hover:text-[#b85418] hover:bg-[#eef7fc] cursor-pointer"
                            title="View Bill Details"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Bottom Total Amounts Strip (Below the List) */}
      <div className="border-t border-[#cbd5e1] px-4 py-2.5 bg-[#f4f5f7] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="text-xs text-[#475569] font-mono">
          <span>
            Bills: <span className="font-medium text-[#0f172a]">{matchedRows.length}</span>
          </span>
          <span className="mx-2 text-[#cbd5e1]">|</span>
          <span>
            Units: <span className="font-medium text-[#0f172a]">{totals.totalUnits} pcs</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono">
          <div className="rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-right">
            <div className="text-[9.5px] font-sans uppercase text-[#475569]">Gross Sales</div>
            <div className="text-xs font-medium text-[#0f172a]">
              {formatCurrency(totals.grossSales)}
            </div>
          </div>

          <div className="rounded-[3px] border border-[#c7cbe8] bg-[#e6e8fa] px-3 py-1.5 text-right">
            <div className="text-[9.5px] font-sans uppercase text-[#312e81]">Total Discount</div>
            <div className="text-xs font-medium text-[#312e81]">
              {formatCurrency(totals.discountTotal)}
            </div>
          </div>

          <div className="rounded-[3px] border border-[#e2b4b4] bg-[#f6dfe1] px-3 py-1.5 text-right">
            <div className="text-[9.5px] font-sans uppercase text-[#8b1e2b]">
              Exchanged Refund
            </div>
            <div className="text-xs font-medium text-[#8b1e2b]">
              {totals.exchangeRefundPaid > 0
                ? `-₹${formatCleanNumber(totals.exchangeRefundPaid)}`
                : "₹0"}
            </div>
            {totals.exchangeCreditValue > totals.exchangeRefundPaid && (
              <div className="text-[9px] font-sans text-[#8b1e2b]/80">
                Credit Adj: ₹{formatCleanNumber(totals.exchangeCreditValue)}
              </div>
            )}
          </div>

          <div className="rounded-[3px] border border-[#e7ce7e] bg-[#fcf3cf] px-3 py-1.5 text-right">
            <div className="text-[9.5px] font-sans uppercase text-[#78350f]">
              Return Refunded
            </div>
            <div className="text-xs font-medium text-[#78350f]">
              {totals.returnRefundPaid > 0
                ? `-₹${formatCleanNumber(totals.returnRefundPaid)}`
                : "₹0"}
            </div>
            {totals.returnCreditValue > totals.returnRefundPaid && (
              <div className="text-[9px] font-sans text-[#78350f]/80">
                Credit Adj: ₹{formatCleanNumber(totals.returnCreditValue)}
              </div>
            )}
          </div>

          <div className="rounded-[3px] border border-[#99d8b5] bg-[#ddf7ec] px-3.5 py-1.5 text-right">
            <div className="text-[9.5px] font-sans uppercase text-[#0e6b4c]">
              Total Net Sales
            </div>
            <div
              className={`text-sm font-medium ${
                totals.netAmount < 0 ? "text-[#8b1e2b]" : "text-[#0e6b4c]"
              }`}
            >
              {totals.netAmount < 0
                ? `-₹${formatCleanNumber(Math.abs(totals.netAmount))}`
                : formatCurrency(totals.netAmount)}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
