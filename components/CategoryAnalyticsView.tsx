"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Eye, FileText, FolderTree, Printer, Receipt, Search } from "lucide-react";
import Toast, { type ToastMessage } from "@/components/Toast";
import SearchableDropdown, { type DropdownOption } from "@/components/SearchableDropdown";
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
  aggregateBillItems,
  doesItemMatchCategory,
  exportRowsToCsv,
  fetchAnalyticsDataset,
  getBillTimestampMs,
  isBillInDateRange,
  resolveItemCategoryName,
  type AnalyticsDataset,
  type BillLineAggregation,
} from "@/lib/analyticsHelpers";
import { printA4Invoice, printThermalReceipt } from "@/lib/printReceipt";
import { formatCleanNumber, formatCurrency, type SettledBill } from "@/lib/salesTypes";

interface MatchedCategoryBillRow {
  bill: SettledBill;
  agg: BillLineAggregation;
  matchedCategories: string[];
}

export default function CategoryAnalyticsView() {
  const [dataset, setDataset] = useState<AnalyticsDataset | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [datePreset, setDatePreset] = useState<AnalyticsDatePreset>("today");
  const [customStartDate, setCustomStartDate] = useState<string>(() =>
    formatLocalIsoDate(new Date())
  );
  const [customEndDate, setCustomEndDate] = useState<string>(() =>
    formatLocalIsoDate(new Date())
  );
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [viewingBill, setViewingBill] = useState<SettledBill | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const next = await fetchAnalyticsDataset();
      setDataset(next);
    } catch (err) {
      console.error("Failed to load category analytics:", err);
      setToast({ type: "error", message: "Failed to load category analytics data." });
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
        console.error("Failed to load category analytics:", err);
        if (active) {
          setToast({ type: "error", message: "Failed to load category analytics data." });
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const categoryOptions: DropdownOption[] = useMemo(() => {
    const base: DropdownOption[] = [
      { value: "all", label: "All Categories", sublabel: "All categories in date range" },
    ];
    if (!dataset) return base;

    const seen = new Set<string>();
    for (const cat of dataset.categories) {
      const key = cat.name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      base.push({ value: cat.name, label: cat.name });
    }

    // Include any ad-hoc category names present on settled bills
    for (const bill of dataset.bills) {
      for (const item of bill.items || []) {
        const resolved = resolveItemCategoryName(item, dataset.productById);
        if (resolved && !seen.has(resolved.toLowerCase())) {
          seen.add(resolved.toLowerCase());
          base.push({ value: resolved, label: resolved });
        }
      }
    }

    return base;
  }, [dataset]);

  const activeRange = useMemo(
    () => getDateRangeForPreset(datePreset, customStartDate, customEndDate),
    [datePreset, customStartDate, customEndDate]
  );

  const matchedRows: MatchedCategoryBillRow[] = useMemo(() => {
    if (!dataset) return [];
    const q = searchQuery.trim().toLowerCase();
    const rows: MatchedCategoryBillRow[] = [];

    for (const bill of dataset.bills) {
      if (!isBillInDateRange(bill, activeRange.startMs, activeRange.endMs)) continue;
      const matchingItems = (bill.items || []).filter((item) =>
        doesItemMatchCategory(item, selectedCategory, dataset.productById)
      );
      if (matchingItems.length === 0) continue;

      const matchedCategories = Array.from(
        new Set(
          matchingItems.map((it) => resolveItemCategoryName(it, dataset.productById))
        )
      );

      if (q) {
        const matchBillNo = bill.billNo?.toLowerCase().includes(q);
        const matchCust =
          bill.customer?.customerName?.toLowerCase().includes(q) ||
          bill.customer?.mobile?.includes(q);
        const matchItem = matchingItems.some(
          (it) =>
            it.title?.toLowerCase().includes(q) ||
            it.barcode?.toLowerCase().includes(q) ||
            it.shortcode?.toLowerCase().includes(q)
        );
        const matchCat = matchedCategories.some((c) => c.toLowerCase().includes(q));
        if (!matchBillNo && !matchCust && !matchItem && !matchCat) continue;
      }

      const agg = aggregateBillItems(matchingItems);
      rows.push({ bill, agg, matchedCategories });
    }

    return rows;
  }, [dataset, selectedCategory, activeRange, searchQuery]);

  const totals = useMemo(() => {
    return matchedRows.reduce(
      (acc, row) => {
        acc.soldQty += row.agg.soldQty;
        acc.returnExchangeQty += row.agg.returnExchangeQty;
        acc.netQty += row.agg.netQty;
        acc.discount += row.agg.discountTotal;
        acc.totalValue += row.agg.netValue;
        return acc;
      },
      { soldQty: 0, returnExchangeQty: 0, netQty: 0, discount: 0, totalValue: 0 }
    );
  }, [matchedRows]);

  const handleExportCsv = () => {
    if (matchedRows.length === 0) return;
    const rangeLabel = getDatePresetDisplayLabel(datePreset, customStartDate, customEndDate);
    const catLabel = selectedCategory === "all" ? "All Categories" : selectedCategory;
    const headers = [
      "Bill No",
      "Date",
      "Customer",
      "Mobile",
      "Category",
      "Matched Products",
      "Sold Qty",
      "Return/Exch Qty",
      "Net Qty",
      "Discount",
      "Category Value",
      "Bill Net Amount",
      "Payment Mode",
    ];
    const rows = matchedRows.map(({ bill, agg, matchedCategories }) => [
      bill.billNo,
      new Date(getBillTimestampMs(bill)).toLocaleString("en-IN"),
      bill.customer?.customerName || "Walk-in Retail Buyer",
      bill.customer?.mobile || "",
      matchedCategories.join("; "),
      agg.matchedTitles.join("; "),
      agg.soldQty,
      agg.returnExchangeQty,
      agg.netQty,
      agg.discountTotal,
      agg.netValue,
      bill.totalAmount,
      bill.paymentMethod,
    ]);
    exportRowsToCsv(
      `category-analytics-${catLabel.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-${formatLocalIsoDate(new Date())}.csv`,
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
        activeSection="categories"
        title="Category Analytics"
        subtitleCountLabel={`${matchedRows.length} ${matchedRows.length === 1 ? "bill" : "bills"}`}
        loading={loading}
        onRefresh={loadData}
        onExportCsv={handleExportCsv}
        disableExport={matchedRows.length === 0}
      />

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#cbd5e1] px-4 py-2 bg-[#f4f5f7] text-xs shrink-0">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
          <div className="w-60 sm:w-64">
            <SearchableDropdown
              size="sm"
              minMenuWidth={250}
              value={selectedCategory}
              onChange={(val) => setSelectedCategory(val || "all")}
              placeholder="Select Category..."
              searchPlaceholder="Search category..."
              options={categoryOptions}
            />
          </div>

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

          <div className="relative flex-1 min-w-[180px] max-w-xs">
            <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-[#475569]" />
            <input
              type="text"
              placeholder="Search bill no, item, customer..."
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
            <FolderTree className="h-6 w-6 animate-pulse text-[#b85418]" />
            <span className="text-xs font-mono">Loading category bills...</span>
          </div>
        ) : matchedRows.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-72 text-center p-6 rounded-[3px] border border-[#cbd5e1] bg-white">
            <div className="flex h-12 w-12 items-center justify-center rounded-[3px] bg-[#eef7fc] text-[#b85418] mb-3 border border-[#cbd5e1]">
              <FolderTree className="h-6 w-6" />
            </div>
            <h3 className="text-sm font-medium text-[#0f172a]">No Bills Found for Category</h3>
            <p className="text-xs text-[#475569] max-w-sm mt-1">
              {selectedCategory !== "all"
                ? `No bills include items from "${selectedCategory}" in the selected date range.`
                : "No bills found in the selected date range."}
            </p>
          </div>
        ) : (
          <>
            {/* Mobile Card List */}
            <div className="md:hidden space-y-2.5">
              {matchedRows.map(({ bill, agg, matchedCategories }) => (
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
                          agg.netValue < 0 ? "text-[#8b1e2b]" : "text-[#0e6b4c]"
                        }`}
                      >
                        {agg.netValue < 0
                          ? `-₹${formatCleanNumber(Math.abs(agg.netValue))}`
                          : formatCurrency(agg.netValue)}
                      </div>
                      <span className="text-[10px] text-[#475569] font-mono">
                        Qty: {agg.netQty} pcs
                      </span>
                    </div>
                  </div>
                  <div className="text-xs text-[#334155]">
                    <span className="rounded-[3px] border border-[#cbd5e1] bg-[#eef7fc] px-1.5 py-0.5 text-[10px] font-medium text-[#b85418] mr-1.5">
                      {matchedCategories.join(", ")}
                    </span>
                    <span className="truncate">{agg.matchedTitles.join(", ")}</span>
                  </div>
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
              <table className="w-full min-w-[1040px] text-left text-xs border-collapse">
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
                      category <span className="text-[10px] text-[#416a82] font-sans lowercase font-normal">group</span>
                    </th>
                    <th className="px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] uppercase tracking-wider">
                      matched_products <span className="text-[10px] text-[#416a82] font-sans lowercase font-normal">items</span>
                    </th>
                    <th className="px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] text-center uppercase tracking-wider">
                      qty
                    </th>
                    <th className="px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] text-right uppercase tracking-wider">
                      discount <span className="text-[10px] text-[#416a82] font-sans lowercase font-normal">inr</span>
                    </th>
                    <th className="px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] text-right uppercase tracking-wider">
                      category_value <span className="text-[10px] text-[#416a82] font-sans lowercase font-normal">inr</span>
                    </th>
                    <th className="px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] text-right uppercase tracking-wider">
                      bill_net <span className="text-[10px] text-[#416a82] font-sans lowercase font-normal">inr</span>
                    </th>
                    <th className="px-3.5 py-2 font-mono text-[11px] text-right uppercase tracking-wider">
                      actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#dbe6f0] font-mono text-[11px] text-[#334155]">
                  {matchedRows.map(({ bill, agg, matchedCategories }, idx) => (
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
                        <span className="inline-flex items-center rounded-[3px] border border-[#cbd5e1] bg-[#eef7fc] px-2 py-0.5 text-[10px] font-medium text-[#b85418]">
                          {matchedCategories.join(", ")}
                        </span>
                      </td>
                      <td className="px-3.5 py-2 border-r border-[#dbe6f0] font-sans max-w-[240px]">
                        <div className="truncate font-medium text-[#0f172a]">
                          {agg.matchedTitles.join(", ")}
                        </div>
                        <div className="text-[10px] font-mono text-[#475569]">
                          {agg.matchingItems.length}{" "}
                          {agg.matchingItems.length === 1 ? "line" : "lines"}
                        </div>
                      </td>
                      <td className="px-3.5 py-2 border-r border-[#dbe6f0] text-center">
                        <span className="font-medium text-[#0f172a]">{agg.soldQty}</span>
                        {agg.returnExchangeQty > 0 && (
                          <span className="ml-1 rounded-[3px] border border-[#e2b4b4] bg-[#f6dfe1] px-1 py-0.5 text-[9.5px] text-[#8b1e2b]">
                            -{agg.returnExchangeQty} Ret
                          </span>
                        )}
                      </td>
                      <td className="px-3.5 py-2 border-r border-[#dbe6f0] text-right">
                        {agg.discountTotal > 0 ? (
                          <span className="rounded-[3px] border border-[#e2b4b4] bg-[#f6dfe1] px-1.5 py-0.5 text-[10px] text-[#8b1e2b]">
                            -₹{formatCleanNumber(agg.discountTotal)}
                          </span>
                        ) : (
                          <span className="text-[#64748b]">₹0</span>
                        )}
                      </td>
                      <td
                        className={`px-3.5 py-2 border-r border-[#dbe6f0] text-right font-medium ${
                          agg.netValue < 0 ? "text-[#8b1e2b]" : "text-[#0e6b4c]"
                        }`}
                      >
                        {agg.netValue < 0
                          ? `-₹${formatCleanNumber(Math.abs(agg.netValue))}`
                          : formatCurrency(agg.netValue)}
                      </td>
                      <td
                        className={`px-3.5 py-2 border-r border-[#dbe6f0] text-right ${
                          bill.totalAmount < 0 ? "text-[#8b1e2b]" : "text-[#334155]"
                        }`}
                      >
                        {bill.totalAmount < 0
                          ? `-₹${formatCleanNumber(Math.abs(bill.totalAmount))}`
                          : formatCurrency(bill.totalAmount)}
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

      {/* Bottom Total Value Strip (Below the List) */}
      <div className="border-t border-[#cbd5e1] px-4 py-2.5 bg-[#f4f5f7] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="text-xs text-[#475569]">
          Category:{" "}
          <span className="font-medium text-[#0f172a]">
            {selectedCategory === "all" ? "All Categories" : selectedCategory}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono">
          <div className="rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-right">
            <div className="text-[9.5px] font-sans uppercase text-[#475569]">Bills Count</div>
            <div className="text-xs font-medium text-[#0f172a]">{matchedRows.length}</div>
          </div>

          <div className="rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-right">
            <div className="text-[9.5px] font-sans uppercase text-[#475569]">Sold Qty</div>
            <div className="text-xs font-medium text-[#0f172a]">{totals.soldQty} pcs</div>
          </div>

          {totals.returnExchangeQty > 0 && (
            <div className="rounded-[3px] border border-[#e2b4b4] bg-[#f6dfe1] px-3 py-1.5 text-right">
              <div className="text-[9.5px] font-sans uppercase text-[#8b1e2b]">Ret / Exch Qty</div>
              <div className="text-xs font-medium text-[#8b1e2b]">
                -{totals.returnExchangeQty} pcs
              </div>
            </div>
          )}

          <div className="rounded-[3px] border border-[#c7cbe8] bg-[#e6e8fa] px-3 py-1.5 text-right">
            <div className="text-[9.5px] font-sans uppercase text-[#312e81]">Item Discount</div>
            <div className="text-xs font-medium text-[#312e81]">
              {formatCurrency(totals.discount)}
            </div>
          </div>

          <div className="rounded-[3px] border border-[#99d8b5] bg-[#ddf7ec] px-3.5 py-1.5 text-right">
            <div className="text-[9.5px] font-sans uppercase text-[#0e6b4c]">Total Value</div>
            <div
              className={`text-sm font-medium ${
                totals.totalValue < 0 ? "text-[#8b1e2b]" : "text-[#0e6b4c]"
              }`}
            >
              {totals.totalValue < 0
                ? `-₹${formatCleanNumber(Math.abs(totals.totalValue))}`
                : formatCurrency(totals.totalValue)}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
