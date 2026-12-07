"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import * as XLSX from "xlsx";
import { collection, getDocs, limit, orderBy, query } from "firebase/firestore";
import { db } from "@/lib/firebase";
import Toast, { type ToastMessage } from "@/components/Toast";
import SearchableDropdown from "@/components/SearchableDropdown";
import { formatCurrency } from "@/lib/salesTypes";
import type { ExchangeRecord, ReturnRecord } from "@/lib/returnsExchanges";
import {
  ArrowLeft,
  ArrowLeftRight,
  BarChart3,
  Barcode,
  Calendar,
  Download,
  Package,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  X,
} from "lucide-react";

interface CombinedReportRow {
  id: string;
  kind: "return" | "exchange";
  refNo: string;
  billNo: string;
  customerName: string;
  customerMobile: string;
  hasBarcode: boolean;
  barcode: string;
  itemsSummary: string;
  totalQuantity: number;
  amount: number;
  reason: string;
  notes: string;
  status?: "available" | "redeemed";
  redeemedBillNo?: string;
  createdAt: string;
  timestamp: number;
  dateYmd: string;
}

function toYmdLocal(ts: number, iso?: string): string {
  const d = ts ? new Date(ts) : iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return "";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export default function ReturnExchangeReportView() {
  const [rows, setRows] = useState<CombinedReportRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Filters
  const [typeFilter, setTypeFilter] = useState<"all" | "return" | "exchange">("all");
  const [entryFilter, setEntryFilter] = useState<"all" | "barcode" | "no_barcode">("all");
  const [reasonFilter, setReasonFilter] = useState<string>("all");
  const [datePreset, setDatePreset] = useState<"all" | "today" | "7d" | "month" | "custom">("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [search, setSearch] = useState("");

  const loadRowsFromFirestore = useCallback(async (): Promise<CombinedReportRow[]> => {
    const [retSnap, excSnap] = await Promise.all([
      getDocs(query(collection(db, "returns"), orderBy("timestamp", "desc"), limit(500))),
      getDocs(query(collection(db, "exchanges"), orderBy("timestamp", "desc"), limit(500))),
    ]);

    const combined: CombinedReportRow[] = [];

    retSnap.docs.forEach((d) => {
      const r = { ...(d.data() as ReturnRecord), id: d.id };
      const firstBarcode =
        r.barcode ||
        (Array.isArray(r.items) ? r.items.map((i) => i.barcode).filter(Boolean).join(", ") : "");
      const hasBc = r.hasBarcode !== undefined ? Boolean(r.hasBarcode) : Boolean(firstBarcode);
      const itemsText =
        Array.isArray(r.items) && r.items.length > 0
          ? r.items.map((i) => `${i.title} × ${i.quantity}`).join(", ")
          : r.productName || "Item";
      combined.push({
        id: `ret_${d.id}`,
        kind: "return",
        refNo: r.returnNo || d.id,
        billNo: r.billNo || "Direct",
        customerName: r.customerName || "Walk-in Retail Buyer",
        customerMobile: r.customerMobile || "",
        hasBarcode: hasBc,
        barcode: firstBarcode,
        itemsSummary: itemsText,
        totalQuantity: Number(r.totalQuantity) || 0,
        amount: Number(r.totalAmount) || 0,
        reason: r.reason || "—",
        notes: r.notes || "",
        createdAt: r.createdAt || "",
        timestamp: Number(r.timestamp) || new Date(r.createdAt || 0).getTime() || 0,
        dateYmd: toYmdLocal(Number(r.timestamp) || 0, r.createdAt),
      });
    });

    excSnap.docs.forEach((d) => {
      const ex = { ...(d.data() as ExchangeRecord), id: d.id };
      const firstBarcode =
        ex.barcode ||
        (Array.isArray(ex.items) ? ex.items.map((i) => i.barcode).filter(Boolean).join(", ") : "");
      const hasBc = ex.hasBarcode !== undefined ? Boolean(ex.hasBarcode) : Boolean(firstBarcode);
      const itemsText =
        Array.isArray(ex.items) && ex.items.length > 0
          ? ex.items.map((i) => `${i.title} × ${i.quantity}`).join(", ")
          : ex.productName || "Item";
      combined.push({
        id: `exc_${d.id}`,
        kind: "exchange",
        refNo: ex.exchangeNo || d.id,
        billNo: ex.billNo || "Direct",
        customerName: ex.customerName || "Walk-in Retail Buyer",
        customerMobile: ex.customerMobile || "",
        hasBarcode: hasBc,
        barcode: firstBarcode,
        itemsSummary: itemsText,
        totalQuantity: Number(ex.totalQuantity) || 0,
        amount: Number(ex.exchangeValue) || 0,
        reason: ex.reason || "—",
        notes: ex.notes || "",
        status: ex.status,
        redeemedBillNo: ex.redeemedBillNo,
        createdAt: ex.createdAt || "",
        timestamp: Number(ex.timestamp) || new Date(ex.createdAt || 0).getTime() || 0,
        dateYmd: toYmdLocal(Number(ex.timestamp) || 0, ex.createdAt),
      });
    });

    combined.sort((a, b) => b.timestamp - a.timestamp);
    return combined;
  }, []);

  const fetchReport = useCallback(async () => {
    setLoading(true);
    try {
      const combined = await loadRowsFromFirestore();
      setRows(combined);
    } catch (err) {
      console.error("Failed loading return/exchange report:", err);
      setToast({ type: "error", message: "Failed to load Return & Exchange report." });
    } finally {
      setLoading(false);
    }
  }, [loadRowsFromFirestore]);

  useEffect(() => {
    let active = true;
    loadRowsFromFirestore()
      .then((combined) => {
        if (active) setRows(combined);
      })
      .catch((err) => {
        console.error("Failed loading return/exchange report:", err);
        if (active) {
          setToast({ type: "error", message: "Failed to load Return & Exchange report." });
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadRowsFromFirestore]);

  const reasonOptions = useMemo(() => {
    const set = new Set<string>();
    rows.forEach((r) => {
      if (r.reason && r.reason !== "—") set.add(r.reason);
    });
    return [
      { value: "all", label: "All Reasons" },
      ...Array.from(set)
        .sort()
        .map((r) => ({ value: r, label: r })),
    ];
  }, [rows]);

  const filteredRows = useMemo(() => {
    const now = new Date();
    const todayYmd = toYmdLocal(now.getTime());
    const sevenDaysAgo = new Date(now.getTime() - 6 * 86400000);
    const sevenDaysYmd = toYmdLocal(sevenDaysAgo.getTime());
    const monthPrefix = todayYmd.slice(0, 7);
    const q = search.trim().toLowerCase();

    return rows.filter((row) => {
      if (typeFilter !== "all" && row.kind !== typeFilter) return false;
      if (entryFilter === "barcode" && !row.hasBarcode) return false;
      if (entryFilter === "no_barcode" && row.hasBarcode) return false;
      if (reasonFilter !== "all" && row.reason !== reasonFilter) return false;

      if (datePreset === "today" && row.dateYmd !== todayYmd) return false;
      if (datePreset === "7d" && row.dateYmd < sevenDaysYmd) return false;
      if (datePreset === "month" && !row.dateYmd.startsWith(monthPrefix)) return false;
      if (datePreset === "custom") {
        if (fromDate && row.dateYmd < fromDate) return false;
        if (toDate && row.dateYmd > toDate) return false;
      }

      if (q) {
        return (
          row.refNo.toLowerCase().includes(q) ||
          row.barcode.toLowerCase().includes(q) ||
          row.itemsSummary.toLowerCase().includes(q) ||
          row.billNo.toLowerCase().includes(q) ||
          row.customerName.toLowerCase().includes(q) ||
          row.reason.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [datePreset, entryFilter, fromDate, reasonFilter, rows, search, toDate, typeFilter]);

  const summary = useMemo(() => {
    const returns = filteredRows.filter((r) => r.kind === "return");
    const exchanges = filteredRows.filter((r) => r.kind === "exchange");
    const returnQty = returns.reduce((s, r) => s + r.totalQuantity, 0);
    const returnVal = returns.reduce((s, r) => s + r.amount, 0);
    const exchangeQty = exchanges.reduce((s, r) => s + r.totalQuantity, 0);
    const exchangeVal = exchanges.reduce((s, r) => s + r.amount, 0);

    const reasonMap = new Map<string, { reason: string; count: number; qty: number; amount: number }>();
    for (const r of filteredRows) {
      const cur = reasonMap.get(r.reason) || { reason: r.reason, count: 0, qty: 0, amount: 0 };
      cur.count += 1;
      cur.qty += r.totalQuantity;
      cur.amount += r.amount;
      reasonMap.set(r.reason, cur);
    }

    return {
      returnCount: returns.length,
      returnQty,
      returnVal,
      exchangeCount: exchanges.length,
      exchangeQty,
      exchangeVal,
      totalQty: returnQty + exchangeQty,
      totalVal: returnVal + exchangeVal,
      reasonBreakdown: Array.from(reasonMap.values()).sort((a, b) => b.count - a.count),
    };
  }, [filteredRows]);

  const handleExportExcel = () => {
    if (filteredRows.length === 0) {
      setToast({ type: "error", message: "No rows to export." });
      return;
    }
    const exportData = filteredRows.map((r, idx) => ({
      "#": idx + 1,
      Type: r.kind === "return" ? "Return" : "Exchange",
      "Ref No": r.refNo,
      Date: r.dateYmd,
      "Entry Mode": r.hasBarcode ? "Barcode Scan" : "No Barcode (Manual Qty)",
      Barcode: r.barcode || "—",
      Items: r.itemsSummary,
      Qty: r.totalQuantity,
      Amount: r.amount,
      Reason: r.reason,
      Notes: r.notes || "",
      "Bill No": r.billNo,
      Customer: r.customerName,
      Status: r.kind === "exchange" ? (r.status === "redeemed" ? `Redeemed (${r.redeemedBillNo || ""})` : "Available") : "Restocked",
    }));

    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Return & Exchange Report");
    XLSX.writeFile(wb, `return_exchange_report_${toYmdLocal(Date.now())}.xlsx`);
    setToast({ type: "success", message: `Exported ${filteredRows.length} records to Excel.` });
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 md:h-full bg-zinc-50/40 font-sans">
      <Toast toast={toast} onClose={() => setToast(null)} />

      {/* Header */}
      <div className="border-b border-zinc-200 bg-white px-4 sm:px-6 py-4 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/returns"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 border border-emerald-200 text-[#107548]">
              <BarChart3 className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold text-zinc-900 tracking-tight">
                Return &amp; Exchange Report
              </h1>
              <p className="text-[11px] text-zinc-500">
                Reason-wise, barcode-wise &amp; date-wise audit of all Returns and Exchanges
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void fetchReport()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print</span>
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#107548] hover:bg-[#0d603a] px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export Excel</span>
            </button>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="border-b border-zinc-200 bg-white px-4 sm:px-6 py-3 flex flex-wrap items-center gap-2.5 print:hidden">
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search Ref, Barcode, Item, Reason..."
            className="w-full rounded-lg border border-zinc-200 bg-zinc-50/70 pl-8 pr-7 py-1.5 text-xs text-zinc-900 focus:border-[#107548] focus:bg-white focus:outline-hidden"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="inline-flex rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 text-xs">
          {(
            [
              { id: "all", label: "All" },
              { id: "return", label: "Returns" },
              { id: "exchange", label: "Exchanges" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTypeFilter(t.id)}
              className={`rounded-md px-2.5 py-1 font-semibold cursor-pointer ${
                typeFilter === t.id ? "bg-white text-[#107548] shadow-2xs" : "text-zinc-600"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="inline-flex rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 text-xs">
          {(
            [
              { id: "all", label: "All Entries" },
              { id: "barcode", label: "With Barcode" },
              { id: "no_barcode", label: "No Barcode" },
            ] as const
          ).map((e) => (
            <button
              key={e.id}
              type="button"
              onClick={() => setEntryFilter(e.id)}
              className={`rounded-md px-2.5 py-1 font-semibold cursor-pointer ${
                entryFilter === e.id ? "bg-white text-zinc-900 shadow-2xs" : "text-zinc-600"
              }`}
            >
              {e.label}
            </button>
          ))}
        </div>

        <div className="w-48">
          <SearchableDropdown
            size="sm"
            value={reasonFilter}
            onChange={(val) => setReasonFilter(val || "all")}
            options={reasonOptions}
            searchPlaceholder="Filter reason..."
          />
        </div>

        <div className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 text-xs">
          <Calendar className="h-3.5 w-3.5 text-zinc-400 ml-1.5" />
          {(
            [
              { id: "all", label: "All Time" },
              { id: "today", label: "Today" },
              { id: "7d", label: "7 Days" },
              { id: "month", label: "This Month" },
              { id: "custom", label: "Custom" },
            ] as const
          ).map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => setDatePreset(d.id)}
              className={`rounded-md px-2 py-1 font-semibold cursor-pointer ${
                datePreset === d.id ? "bg-white text-zinc-900 shadow-2xs" : "text-zinc-600"
              }`}
            >
              {d.label}
            </button>
          ))}
        </div>

        {datePreset === "custom" && (
          <div className="flex items-center gap-1.5 text-xs">
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="rounded-lg border border-zinc-200 bg-white px-2 py-1 text-xs"
            />
            <span className="text-zinc-400">to</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="rounded-lg border border-zinc-200 bg-white px-2 py-1 text-xs"
            />
          </div>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 border-b border-zinc-200 bg-zinc-50/50 text-xs font-mono">
        <div className="px-6 py-3 border-r border-zinc-200">
          <span className="text-[10px] uppercase text-zinc-400 font-sans block">
            Returns
          </span>
          <span className="text-sm font-bold text-amber-700">
            {summary.returnCount} ({summary.returnQty} pcs) • {formatCurrency(summary.returnVal)}
          </span>
        </div>
        <div className="px-6 py-3 border-r border-zinc-200">
          <span className="text-[10px] uppercase text-zinc-400 font-sans block">
            Exchanges
          </span>
          <span className="text-sm font-bold text-blue-700">
            {summary.exchangeCount} ({summary.exchangeQty} pcs) • {formatCurrency(summary.exchangeVal)}
          </span>
        </div>
        <div className="px-6 py-3 border-r border-zinc-200">
          <span className="text-[10px] uppercase text-zinc-400 font-sans block">
            Total Restocked Units
          </span>
          <span className="text-sm font-bold text-[#107548]">+{summary.totalQty} pcs</span>
        </div>
        <div className="px-6 py-3">
          <span className="text-[10px] uppercase text-zinc-400 font-sans block">
            Combined Value
          </span>
          <span className="text-sm font-bold text-zinc-900">
            {formatCurrency(summary.totalVal)}
          </span>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 md:overflow-auto p-4 sm:p-6 space-y-4">
        {/* Reason Breakdown */}
        {summary.reasonBreakdown.length > 0 && (
          <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-2xs">
            <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 mb-2.5">
              Breakdown by Reason ({filteredRows.length} records)
            </div>
            <div className="flex flex-wrap gap-2">
              {summary.reasonBreakdown.map((rb) => (
                <div
                  key={rb.reason}
                  className="rounded-lg border border-zinc-200 bg-zinc-50/70 px-3 py-1.5 text-xs flex items-center gap-2"
                >
                  <span className="font-semibold text-zinc-800">{rb.reason}</span>
                  <span className="rounded-full bg-white border border-zinc-200 px-1.5 py-0.5 text-[10px] font-mono font-bold text-zinc-700">
                    {rb.count}× ({rb.qty} pcs)
                  </span>
                  <span className="font-mono font-bold text-[#107548]">
                    {formatCurrency(rb.amount)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Table */}
        <div className="rounded-xl border border-zinc-200 bg-white shadow-2xs overflow-hidden">
          {loading ? (
            <div className="py-16 flex items-center justify-center gap-2 text-xs text-zinc-500">
              <RefreshCw className="h-4 w-4 animate-spin text-[#107548]" />
              <span>Loading return &amp; exchange report...</span>
            </div>
          ) : filteredRows.length === 0 ? (
            <div className="py-16 text-center text-xs text-zinc-500">
              No return or exchange records match the selected filters.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] text-left border-collapse text-xs">
                <thead className="bg-zinc-50 border-b border-zinc-200 text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">
                  <tr>
                    <th className="py-3 px-3.5">Ref No</th>
                    <th className="py-3 px-3.5">Type</th>
                    <th className="py-3 px-3.5">Date</th>
                    <th className="py-3 px-3.5">Entry / Barcode</th>
                    <th className="py-3 px-3.5">Items</th>
                    <th className="py-3 px-3.5 text-center">Qty</th>
                    <th className="py-3 px-3.5">Reason &amp; Notes</th>
                    <th className="py-3 px-3.5">Bill / Customer</th>
                    <th className="py-3 px-3.5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {filteredRows.map((row) => (
                    <tr key={row.id} className="hover:bg-zinc-50/80">
                      <td className="py-2.5 px-3.5 font-mono font-bold text-zinc-900">
                        {row.refNo}
                      </td>
                      <td className="py-2.5 px-3.5">
                        {row.kind === "return" ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                            <RotateCcw className="h-2.5 w-2.5" />
                            Return
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 border border-blue-200 px-2 py-0.5 text-[10px] font-semibold text-blue-700">
                            <ArrowLeftRight className="h-2.5 w-2.5" />
                            Exchange
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3.5 font-mono text-[11px] text-zinc-600 whitespace-nowrap">
                        {row.dateYmd || "—"}
                      </td>
                      <td className="py-2.5 px-3.5">
                        {row.hasBarcode ? (
                          <span className="inline-flex items-center gap-1 rounded bg-emerald-50 border border-emerald-200 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-emerald-800">
                            <Barcode className="h-3 w-3" />
                            {row.barcode}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded bg-zinc-100 border border-zinc-200 px-2 py-0.5 text-[10.5px] font-medium text-zinc-700">
                            <Package className="h-3 w-3" />
                            No Barcode
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3.5 max-w-[240px]">
                        <div className="truncate font-medium text-zinc-900">{row.itemsSummary}</div>
                      </td>
                      <td className="py-2.5 px-3.5 text-center font-mono font-bold text-emerald-700">
                        +{row.totalQuantity}
                      </td>
                      <td className="py-2.5 px-3.5">
                        <div className="font-semibold text-zinc-800">{row.reason}</div>
                        {row.notes && (
                          <div className="text-[10.5px] text-zinc-500 truncate max-w-[200px]">
                            {row.notes}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3.5">
                        <div className="font-mono text-[11px] text-zinc-700">{row.billNo}</div>
                        <div className="text-[10.5px] text-zinc-500 truncate max-w-[150px]">
                          {row.customerName}
                        </div>
                      </td>
                      <td className="py-2.5 px-3.5 text-right font-mono font-bold text-zinc-900">
                        {formatCurrency(row.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
