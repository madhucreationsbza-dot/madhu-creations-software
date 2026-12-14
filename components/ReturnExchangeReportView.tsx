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
    <div className="flex-1 flex flex-col min-h-0 md:h-full bg-[#f3f5f8] text-[#0f172a] font-sans">
      <Toast toast={toast} onClose={() => setToast(null)} />

      {/* Header */}
      <div className="border-b border-[#96410f] bg-[#b85418] text-white px-4 sm:px-6 py-2.5 print:hidden shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/returns"
              className="flex h-8 w-8 items-center justify-center rounded border border-[#cbd5e1] bg-white text-[#b85418] hover:bg-white hover:text-[#b85418] cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div className="flex h-9 w-9 items-center justify-center rounded bg-[#e6e8fa] border border-[#c7cbe8] text-[#312e81]">
              <BarChart3 className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-medium text-white tracking-tight">
                Return &amp; Exchange Report
              </h1>
              <p className="text-[11px] text-[#3b5b80]">
                Reason-wise, barcode-wise &amp; date-wise audit of all Returns and Exchanges
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void fetchReport()}
              className="inline-flex items-center gap-1.5 rounded border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs font-medium text-[#0f172a] hover:bg-[#f1f5f9] cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded border border-[#cbd5e1] bg-[#eef7fc] px-3 py-1.5 text-xs font-medium text-[#b85418] hover:bg-[#f1f5f9] cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print</span>
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 rounded border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-3.5 py-1.5 text-xs font-medium text-white shadow-xs cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export Excel</span>
            </button>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="border-b border-[#cbd5e1] bg-[#f4f5f7] px-4 sm:px-6 py-2.5 flex flex-wrap items-center gap-2.5 print:hidden shrink-0">
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#5c7490]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search Ref, Barcode, Item, Reason..."
            className="w-full rounded border border-[#cbd5e1] bg-white pl-8 pr-7 py-1.5 text-xs text-[#0f172a] placeholder-[#7188a3] focus:border-[#0284c7] focus:outline-hidden"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[#7188a3] hover:text-[#0f172a] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="inline-flex rounded border border-[#cbd5e1] bg-white p-0.5 text-xs">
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
              className={`rounded-sm px-2.5 py-1 font-medium cursor-pointer ${
                typeFilter === t.id ? "bg-[#15803d] text-[#0f172a] shadow-2xs" : "text-[#475569] hover:bg-[#f1f5f9]"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="inline-flex rounded border border-[#cbd5e1] bg-white p-0.5 text-xs">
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
              className={`rounded-sm px-2.5 py-1 font-medium cursor-pointer ${
                entryFilter === e.id ? "bg-[#15803d] text-[#0f172a] shadow-2xs" : "text-[#475569] hover:bg-[#f1f5f9]"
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

        <div className="inline-flex items-center gap-1 rounded border border-[#cbd5e1] bg-white p-0.5 text-xs">
          <Calendar className="h-3.5 w-3.5 text-[#5c7490] ml-1.5" />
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
              className={`rounded-sm px-2 py-1 font-medium cursor-pointer ${
                datePreset === d.id ? "bg-[#eef7fc] text-[#b85418] border border-[#cbd5e1]" : "text-[#475569] hover:bg-[#f4f5f7]"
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
              className="rounded border border-[#cbd5e1] bg-white px-2 py-1 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
            />
            <span className="text-[#475569]">to</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="rounded border border-[#cbd5e1] bg-white px-2 py-1 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
            />
          </div>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 px-4 sm:px-6 pt-4 shrink-0 text-xs font-mono">
        <div className="rounded-[3px] border border-[#e7ce7e] bg-[#fcf3cf] px-4 py-3 shadow-xs">
          <span className="text-[10px] uppercase text-[#78350f] font-sans font-medium block">
            Returns
          </span>
          <span className="text-sm font-medium text-[#66440d]">
            {summary.returnCount} ({summary.returnQty} pcs) • {formatCurrency(summary.returnVal)}
          </span>
        </div>
        <div className="rounded-[3px] border border-[#cbd5e1] bg-[#eef7fc] px-4 py-3 shadow-xs">
          <span className="text-[10px] uppercase text-[#285385] font-sans font-medium block">
            Exchanges
          </span>
          <span className="text-sm font-medium text-[#0f172a]">
            {summary.exchangeCount} ({summary.exchangeQty} pcs) • {formatCurrency(summary.exchangeVal)}
          </span>
        </div>
        <div className="rounded-[3px] border border-[#99d8b5] bg-[#ddf7ec] px-4 py-3 shadow-xs">
          <span className="text-[10px] uppercase text-[#265f3e] font-sans font-medium block">
            Total Restocked Units
          </span>
          <span className="text-sm font-medium text-[#0e6b4c]">+{summary.totalQty} pcs</span>
        </div>
        <div className="rounded-[3px] border border-[#c7cbe8] bg-[#e6e8fa] px-4 py-3 shadow-xs">
          <span className="text-[10px] uppercase text-[#312e81] font-sans font-medium block">
            Combined Value
          </span>
          <span className="text-sm font-medium text-[#3c2673]">
            {formatCurrency(summary.totalVal)}
          </span>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 md:overflow-auto p-4 sm:p-6 space-y-4">
        {/* Reason Breakdown */}
        {summary.reasonBreakdown.length > 0 && (
          <div className="rounded-[3px] border border-[#cbd5e1] bg-white p-4 shadow-xs">
            <div className="text-[11px] font-medium uppercase tracking-wider text-[#3b5b80] mb-2.5">
              Breakdown by Reason ({filteredRows.length} records)
            </div>
            <div className="flex flex-wrap gap-2">
              {summary.reasonBreakdown.map((rb) => (
                <div
                  key={rb.reason}
                  className="rounded border border-[#cbd5e1] bg-[#f4f5f7] px-3 py-1.5 text-xs flex items-center gap-2"
                >
                  <span className="font-medium text-[#0f172a]">{rb.reason}</span>
                  <span className="rounded bg-white border border-[#cbd5e1] px-1.5 py-0.5 text-[10px] font-mono font-medium text-[#334155]">
                    {rb.count}× ({rb.qty} pcs)
                  </span>
                  <span className="font-mono font-medium text-[#0e6b4c]">
                    {formatCurrency(rb.amount)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Table */}
        <div className="rounded-[3px] border border-[#cbd5e1] bg-white shadow-xs overflow-hidden">
          {loading ? (
            <div className="py-16 flex items-center justify-center gap-2 text-xs text-[#475569]">
              <RefreshCw className="h-4 w-4 animate-spin text-[#2e6f52]" />
              <span>Loading return &amp; exchange report...</span>
            </div>
          ) : filteredRows.length === 0 ? (
            <div className="py-16 text-center text-xs text-[#475569]">
              No return or exchange records match the selected filters.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] text-left border-collapse text-xs">
                <thead className="bg-[#83c7ed] text-[#0f172a] border-b border-[#60acd6] text-[10px] uppercase tracking-wider text-[#113147] font-medium">
                  <tr>
                    <th className="py-2.5 px-3.5 border-r border-[#6eb8e1]">Ref No</th>
                    <th className="py-2.5 px-3.5 border-r border-[#6eb8e1]">Type</th>
                    <th className="py-2.5 px-3.5 border-r border-[#6eb8e1]">Date</th>
                    <th className="py-2.5 px-3.5 border-r border-[#6eb8e1]">Entry / Barcode</th>
                    <th className="py-2.5 px-3.5 border-r border-[#6eb8e1]">Items</th>
                    <th className="py-2.5 px-3.5 border-r border-[#6eb8e1] text-center">Qty</th>
                    <th className="py-2.5 px-3.5 border-r border-[#6eb8e1]">Reason &amp; Notes</th>
                    <th className="py-2.5 px-3.5 border-r border-[#6eb8e1]">Bill / Customer</th>
                    <th className="py-2.5 px-3.5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#dbe6f0]">
                  {filteredRows.map((row, idx) => (
                    <tr
                      key={row.id}
                      className={`${idx % 2 === 0 ? "bg-white" : "bg-[#f7fbfe]"} hover:bg-[#eef7fc] transition-colors`}
                    >
                      <td className="py-2.5 px-3.5 border-r border-[#dbe6f0] font-mono font-medium text-[#0f172a]">
                        {row.refNo}
                      </td>
                      <td className="py-2.5 px-3.5 border-r border-[#dbe6f0]">
                        {row.kind === "return" ? (
                          <span className="inline-flex items-center gap-1 rounded bg-[#fcf3cf] border border-[#e7ce7e] px-2 py-0.5 text-[10px] font-medium text-[#78350f]">
                            <RotateCcw className="h-2.5 w-2.5" />
                            Return
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded bg-[#eef7fc] border border-[#cbd5e1] px-2 py-0.5 text-[10px] font-medium text-[#b85418]">
                            <ArrowLeftRight className="h-2.5 w-2.5" />
                            Exchange
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3.5 border-r border-[#dbe6f0] font-mono text-[11px] text-[#475569] whitespace-nowrap">
                        {row.dateYmd || "—"}
                      </td>
                      <td className="py-2.5 px-3.5 border-r border-[#dbe6f0]">
                        {row.hasBarcode ? (
                          <span className="inline-flex items-center gap-1 rounded bg-[#ddf7ec] border border-[#99d8b5] px-2 py-0.5 font-mono text-[10.5px] font-medium text-[#0e6b4c]">
                            <Barcode className="h-3 w-3" />
                            {row.barcode}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded bg-[#eef3f8] border border-[#c5d4e4] px-2 py-0.5 text-[10.5px] font-medium text-[#334b66]">
                            <Package className="h-3 w-3" />
                            No Barcode
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3.5 border-r border-[#dbe6f0] max-w-[240px]">
                        <div className="truncate font-medium text-[#0f172a]">{row.itemsSummary}</div>
                      </td>
                      <td className="py-2.5 px-3.5 border-r border-[#dbe6f0] text-center font-mono font-medium text-[#0e6b4c]">
                        +{row.totalQuantity}
                      </td>
                      <td className="py-2.5 px-3.5 border-r border-[#dbe6f0]">
                        <div className="font-medium text-[#0f172a]">{row.reason}</div>
                        {row.notes && (
                          <div className="text-[10.5px] text-[#475569] truncate max-w-[200px]">
                            {row.notes}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3.5 border-r border-[#dbe6f0]">
                        <div className="font-mono text-[11px] text-[#475569]">{row.billNo}</div>
                        <div className="text-[10.5px] text-[#475569] truncate max-w-[150px]">
                          {row.customerName}
                        </div>
                      </td>
                      <td className="py-2.5 px-3.5 text-right font-mono font-medium text-[#0f172a]">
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
