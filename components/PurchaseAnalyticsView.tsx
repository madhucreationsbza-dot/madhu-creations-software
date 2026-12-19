"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import { collection, getDocs, limit, orderBy, query } from "firebase/firestore";
import { db } from "@/lib/firebase";
import SearchableDropdown, { type DropdownOption } from "@/components/SearchableDropdown";
import CustomDateTimePicker from "@/components/CustomDateTimePicker";
import Toast, { type ToastMessage } from "@/components/Toast";
import { formatCurrency } from "@/lib/salesTypes";
import {
  getTodayYMD,
  loadLocalPurchases,
  loadMasterCache,
  type PurchaseLineItem,
  type PurchaseRecord,
  type SupplierMasterOption,
} from "@/lib/purchaseTypes";
import {
  Award,
  BarChart3,
  Building2,
  Calendar,
  Download,
  FileSpreadsheet,
  HardDrive,
  Percent,
  RefreshCw,
  Search,
  ShoppingBag,
  TrendingUp,
} from "lucide-react";

interface EnrichedLine extends PurchaseLineItem {
  purchaseNo: string;
  locationName: string;
  syncStatus: PurchaseRecord["syncStatus"];
  monthKey: string;
}

interface MonthBucket {
  monthKey: string; // YYYY-MM
  label: string;
  billIds: Set<string>;
  suppliers: Set<string>;
  itemRows: number;
  inQty: number;
  outQty: number;
  netQty: number;
  purValue: number;
  thirdPartyValue: number;
  commissionAmount: number;
}

interface SupplierAnalyticsRow {
  key: string;
  supplierId: string;
  supplierName: string;
  mobile: string;
  isThirdParty: boolean;
  commissionRate: number;
  billCount: number;
  lineCount: number;
  inQty: number;
  outQty: number;
  netQty: number;
  purValue: number;
  commissionAmount: number;
  lastInvDate: string;
}

function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split("-");
  const yr = Number(y);
  const mo = Number(m);
  if (!yr || !mo || mo < 1 || mo > 12) return monthKey;
  return new Date(yr, mo - 1, 1).toLocaleDateString("en-IN", {
    month: "short",
    year: "numeric",
  });
}

export default function PurchaseAnalyticsView() {
  const [todayYmd, setTodayYmd] = useState<string>("");
  const [purchases, setPurchases] = useState<PurchaseRecord[]>([]);
  const [suppliersMaster, setSuppliersMaster] = useState<SupplierMasterOption[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Filters
  const [selectedMonth, setSelectedMonth] = useState<string>("all");
  const [selectedSupplier, setSelectedSupplier] = useState<string>("all");
  const [partyFilter, setPartyFilter] = useState<"all" | "third_party" | "direct">("all");
  const [fromDate, setFromDate] = useState<string>("");
  const [toDate, setToDate] = useState<string>("");
  const [tableSearch, setTableSearch] = useState<string>("");

  const fetchAnalyticsData = useCallback(async () => {
    const localList = loadLocalPurchases();
    const cachedMaster = loadMasterCache();
    let remotePurchases: PurchaseRecord[] = [];
    let loadedSuppliers: SupplierMasterOption[] = cachedMaster?.suppliers || [];

    if (typeof navigator === "undefined" || navigator.onLine) {
      const [purSnap, supSnap] = await Promise.all([
        getDocs(query(collection(db, "purchases"), orderBy("timestamp", "desc"), limit(500))),
        getDocs(collection(db, "suppliers")),
      ]);

      remotePurchases = purSnap.docs.map((d) => ({
        ...(d.data() as PurchaseRecord),
        firestoreId: d.id,
        syncStatus: "synced",
      }));

      loadedSuppliers = supSnap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          name: String(data.name || "Supplier"),
          mobile: String(data.mobile || ""),
          email: String(data.email || ""),
          isThirdParty: Boolean(data.isThirdParty),
          commissionPercentage: Number(data.commissionPercentage ?? 0),
        };
      });
    }

    // Merge remote synced + local pending without duplicating synced items
    const mergedMap = new Map<string, PurchaseRecord>();
    for (const r of remotePurchases) {
      mergedMap.set(r.localId || r.firestoreId || r.purchaseNo, r);
    }
    for (const l of localList) {
      const key = l.localId || l.firestoreId || l.purchaseNo;
      if (!mergedMap.has(key) || l.syncStatus !== "synced") {
        mergedMap.set(key, l);
      }
    }

    return {
      mergedPurchases: Array.from(mergedMap.values()),
      loadedSuppliers,
    };
  }, []);

  const loadAnalyticsData = useCallback(async () => {
    setLoading(true);
    try {
      const { mergedPurchases, loadedSuppliers } = await fetchAnalyticsData();
      setPurchases(mergedPurchases);
      setSuppliersMaster(loadedSuppliers);
    } catch (err) {
      console.error("Error loading purchase analytics:", err);
      setToast({ type: "error", message: "Failed to load purchase analytics." });
    } finally {
      setLoading(false);
    }
  }, [fetchAnalyticsData]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const { mergedPurchases, loadedSuppliers } = await fetchAnalyticsData();
        if (active) {
          setTodayYmd(getTodayYMD());
          setPurchases(mergedPurchases);
          setSuppliersMaster(loadedSuppliers);
        }
      } catch (err) {
        console.error("Error loading purchase analytics:", err);
        if (active) {
          setToast({ type: "error", message: "Failed to load purchase analytics." });
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [fetchAnalyticsData]);

  // Supplier master lookup map
  const supplierByIdOrName = useMemo(() => {
    const map = new Map<string, SupplierMasterOption>();
    for (const s of suppliersMaster) {
      map.set(s.id, s);
      if (s.name.trim()) {
        map.set(`name:${s.name.trim().toLowerCase()}`, s);
      }
    }
    return map;
  }, [suppliersMaster]);

  // Flatten all lines with fallback enrichment from Supplier Master if needed
  const allLines: EnrichedLine[] = useMemo(() => {
    const out: EnrichedLine[] = [];
    for (const pur of purchases) {
      for (const row of pur.rows || []) {
        const invDate = row.invDate || pur.invDate || todayYmd;
        const monthKey = invDate.slice(0, 7);
        const masterSup =
          (row.supplierId ? supplierByIdOrName.get(row.supplierId) : undefined) ||
          (row.supplierName
            ? supplierByIdOrName.get(`name:${row.supplierName.trim().toLowerCase()}`)
            : undefined);

        const isThirdParty = row.isThirdParty || Boolean(masterSup?.isThirdParty);
        const commissionPercentage = isThirdParty
          ? row.commissionPercentage > 0
            ? row.commissionPercentage
            : masterSup?.commissionPercentage || 0
          : 0;
        const purValue = Number(row.purValue || 0);
        const commissionAmount = isThirdParty
          ? row.commissionAmount > 0
            ? row.commissionAmount
            : Number(((purValue * commissionPercentage) / 100).toFixed(2))
          : 0;

        out.push({
          ...row,
          invDate,
          monthKey,
          supplierId: row.supplierId || masterSup?.id || "",
          supplierName: row.supplierName || masterSup?.name || "Direct Purchase",
          isThirdParty,
          commissionPercentage,
          commissionAmount,
          purchaseNo: pur.purchaseNo,
          locationName: pur.locationName,
          syncStatus: pur.syncStatus,
        });
      }
    }
    return out;
  }, [purchases, supplierByIdOrName, todayYmd]);

  // Available months dropdown options
  const monthOptions: DropdownOption[] = useMemo(() => {
    const keys = new Set<string>();
    if (todayYmd) keys.add(todayYmd.slice(0, 7));
    for (const l of allLines) {
      if (l.monthKey) keys.add(l.monthKey);
    }
    const sorted = Array.from(keys).sort((a, b) => b.localeCompare(a));
    return [
      { value: "all", label: "All Months" },
      ...sorted.map((k) => ({
        value: k,
        label: formatMonthLabel(k),
        sublabel: k,
      })),
    ];
  }, [allLines, todayYmd]);

  // Supplier filter options
  const supplierFilterOptions: DropdownOption[] = useMemo(() => {
    const seen = new Map<string, string>();
    for (const s of suppliersMaster) {
      seen.set(s.name.toLowerCase(), s.name);
    }
    for (const l of allLines) {
      if (l.supplierName && !seen.has(l.supplierName.toLowerCase())) {
        seen.set(l.supplierName.toLowerCase(), l.supplierName);
      }
    }
    return [
      { value: "all", label: "All Suppliers" },
      ...Array.from(seen.values())
        .sort((a, b) => a.localeCompare(b))
        .map((name) => ({ value: name, label: name })),
    ];
  }, [allLines, suppliersMaster]);

  const partyFilterOptions: DropdownOption[] = [
    { value: "all", label: "All Supplier Types" },
    { value: "third_party", label: "Third-Party Suppliers Only" },
    { value: "direct", label: "Direct Suppliers Only" },
  ];

  // Lines filtered by Date Range, Supplier, and Third-Party type (for Monthly Trend Chart so monthly bars always compare across months!)
  const linesForMonthlyTrend = useMemo(() => {
    return allLines.filter((l) => {
      if (selectedSupplier !== "all" && l.supplierName.toLowerCase() !== selectedSupplier.toLowerCase()) {
        return false;
      }
      if (partyFilter === "third_party" && !l.isThirdParty) return false;
      if (partyFilter === "direct" && l.isThirdParty) return false;
      if (fromDate && l.invDate < fromDate) return false;
      if (toDate && l.invDate > toDate) return false;
      return true;
    });
  }, [allLines, fromDate, partyFilter, selectedSupplier, toDate]);

  // Monthly Trend Aggregation (sorted chronologically, last 12 active months)
  const monthlySeries = useMemo(() => {
    const map = new Map<string, MonthBucket>();
    for (const l of linesForMonthlyTrend) {
      const k = l.monthKey || todayYmd.slice(0, 7);
      let bucket = map.get(k);
      if (!bucket) {
        bucket = {
          monthKey: k,
          label: formatMonthLabel(k),
          billIds: new Set<string>(),
          suppliers: new Set<string>(),
          itemRows: 0,
          inQty: 0,
          outQty: 0,
          netQty: 0,
          purValue: 0,
          thirdPartyValue: 0,
          commissionAmount: 0,
        };
        map.set(k, bucket);
      }
      bucket.billIds.add(l.purchaseNo);
      if (l.supplierName) bucket.suppliers.add(l.supplierName);
      bucket.itemRows += 1;
      bucket.inQty += l.inQty;
      bucket.outQty += l.outQty;
      bucket.netQty += l.netQty;
      bucket.purValue += l.purValue;
      if (l.isThirdParty) {
        bucket.thirdPartyValue += l.purValue;
      }
      bucket.commissionAmount += l.commissionAmount;
    }

    return Array.from(map.values()).sort((a, b) => b.monthKey.localeCompare(a.monthKey));
  }, [linesForMonthlyTrend, todayYmd]);

  // Lines matching ALL active filters (including Selected Month)
  const filteredLines = useMemo(() => {
    return linesForMonthlyTrend.filter((l) => {
      if (selectedMonth !== "all" && l.monthKey !== selectedMonth) return false;
      return true;
    });
  }, [linesForMonthlyTrend, selectedMonth]);

  // Overall & Selected Month KPI Metrics
  const kpis = useMemo(() => {
    let totalSpend = 0;
    let totalCommission = 0;
    let thirdPartySpend = 0;
    let netUnits = 0;
    const bills = new Set<string>();

    for (const l of filteredLines) {
      totalSpend += l.purValue;
      totalCommission += l.commissionAmount;
      if (l.isThirdParty) thirdPartySpend += l.purValue;
      netUnits += l.netQty;
      bills.add(l.purchaseNo);
    }

    // Current/Focus month vs previous month MoM calculation
    const focusMonthKey =
      selectedMonth !== "all" ? selectedMonth : todayYmd.slice(0, 7);
    const [fYear, fMon] = focusMonthKey.split("-").map(Number);
    const prevDate =
      fYear && fMon ? new Date(fYear, fMon - 2, 1) : null;
    const prevMonthKey = prevDate
      ? `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, "0")}`
      : "";

    const focusBucket = monthlySeries.find((m) => m.monthKey === focusMonthKey);
    const prevBucket = prevMonthKey
      ? monthlySeries.find((m) => m.monthKey === prevMonthKey)
      : undefined;
    const focusMonthSpend = focusBucket?.purValue || 0;
    const prevMonthSpend = prevBucket?.purValue || 0;
    const momDeltaPct =
      prevMonthSpend > 0
        ? ((focusMonthSpend - prevMonthSpend) / prevMonthSpend) * 100
        : focusMonthSpend > 0
        ? 100
        : 0;

    const thirdPartySharePct =
      totalSpend > 0 ? (thirdPartySpend / totalSpend) * 100 : 0;
    const effectiveCommPct =
      thirdPartySpend > 0 ? (totalCommission / thirdPartySpend) * 100 : 0;

    return {
      totalSpend,
      totalCommission,
      thirdPartySpend,
      thirdPartySharePct,
      effectiveCommPct,
      netUnits,
      billCount: bills.size,
      focusMonthLabel: formatMonthLabel(focusMonthKey),
      focusMonthSpend,
      prevMonthSpend,
      momDeltaPct,
    };
  }, [filteredLines, monthlySeries, selectedMonth, todayYmd]);

  // Supplier-Wise Purchase & Commission Breakdown
  const supplierRows: SupplierAnalyticsRow[] = useMemo(() => {
    const map = new Map<
      string,
      SupplierAnalyticsRow & { bills: Set<string> }
    >();

    for (const l of filteredLines) {
      const supKey = (l.supplierId || l.supplierName || "direct").toLowerCase();
      const master =
        (l.supplierId ? supplierByIdOrName.get(l.supplierId) : undefined) ||
        supplierByIdOrName.get(`name:${l.supplierName.toLowerCase()}`);

      let entry = map.get(supKey);
      if (!entry) {
        entry = {
          key: supKey,
          supplierId: l.supplierId || master?.id || "",
          supplierName: l.supplierName || master?.name || "Direct Purchase",
          mobile: master?.mobile || "",
          isThirdParty: l.isThirdParty,
          commissionRate: l.commissionPercentage,
          billCount: 0,
          lineCount: 0,
          inQty: 0,
          outQty: 0,
          netQty: 0,
          purValue: 0,
          commissionAmount: 0,
          lastInvDate: l.invDate,
          bills: new Set<string>(),
        };
        map.set(supKey, entry);
      }

      entry.bills.add(l.purchaseNo);
      entry.lineCount += 1;
      entry.inQty += l.inQty;
      entry.outQty += l.outQty;
      entry.netQty += l.netQty;
      entry.purValue += l.purValue;
      entry.commissionAmount += l.commissionAmount;
      if (l.invDate > entry.lastInvDate) entry.lastInvDate = l.invDate;
    }

    const q = tableSearch.trim().toLowerCase();
    return Array.from(map.values())
      .map((item) => ({
        key: item.key,
        supplierId: item.supplierId,
        supplierName: item.supplierName,
        mobile: item.mobile,
        isThirdParty: item.isThirdParty,
        commissionRate: item.commissionRate,
        billCount: item.bills.size,
        lineCount: item.lineCount,
        inQty: item.inQty,
        outQty: item.outQty,
        netQty: item.netQty,
        purValue: Number(item.purValue.toFixed(2)),
        commissionAmount: Number(item.commissionAmount.toFixed(2)),
        lastInvDate: item.lastInvDate,
      }))
      .filter(
        (s) =>
          !q ||
          s.supplierName.toLowerCase().includes(q) ||
          s.mobile.toLowerCase().includes(q)
      )
      .sort((a, b) => b.purValue - a.purValue);
  }, [filteredLines, supplierByIdOrName, tableSearch]);

  // Top Brands Breakdown
  const topBrands = useMemo(() => {
    const map = new Map<string, { brandName: string; netQty: number; purValue: number }>();
    for (const l of filteredLines) {
      const name = l.brandName.trim() || "Unbranded";
      const cur = map.get(name.toLowerCase()) || {
        brandName: name,
        netQty: 0,
        purValue: 0,
      };
      cur.netQty += l.netQty;
      cur.purValue += l.purValue;
      map.set(name.toLowerCase(), cur);
    }
    return Array.from(map.values())
      .sort((a, b) => b.purValue - a.purValue)
      .slice(0, 8);
  }, [filteredLines]);

  const maxMonthlySpend = useMemo(
    () => Math.max(1, ...monthlySeries.map((m) => m.purValue)),
    [monthlySeries]
  );

  const pendingOfflineCount = useMemo(
    () =>
      purchases.filter((p) => p.syncStatus === "pending" || p.syncStatus === "error")
        .length,
    [purchases]
  );

  // Export filtered analytics as CSV
  const handleExportCsv = () => {
    const headers = [
      "Supplier Name",
      "Mobile",
      "Third Party",
      "Commission %",
      "Bills",
      "In Qty",
      "Out Qty",
      "Net Qty",
      "Purchase Value",
      "Commission Amount",
      "Last Inv Date",
    ];
    const rows = supplierRows.map((s) => [
      `"${s.supplierName.replace(/"/g, '""')}"`,
      `"${s.mobile}"`,
      s.isThirdParty ? "Yes" : "No",
      s.isThirdParty ? s.commissionRate : 0,
      s.billCount,
      s.inQty,
      s.outQty,
      s.netQty,
      s.purValue.toFixed(2),
      s.commissionAmount.toFixed(2),
      s.lastInvDate,
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `purchase-analytics-${selectedMonth}-${getTodayYMD()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setToast({ type: "success", message: "Exported Purchase Analytics CSV!" });
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 md:h-[calc(100vh-3rem)] md:overflow-y-auto bg-[#f3f5f8] text-[#0f172a] select-none font-sans">
      {/* Header */}
      <div className="md:sticky md:top-0 z-20 border-b border-[#96410f] bg-[#b85418] text-white px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-[#3b5b80] mb-0.5">
            <span>Purchase Manager</span>
            <span className="text-[#7ca3d4]">/</span>
            <span className="font-medium text-white">Purchase Analytics</span>
            {pendingOfflineCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded border border-[#e7ce7e] bg-[#fcf3cf] px-2 py-0.5 text-[10px] font-medium text-[#78350f]">
                <HardDrive className="h-2.5 w-2.5" />
                <span>Includes {pendingOfflineCount} Local Offline Bills</span>
              </span>
            )}
          </div>
          <h1 className="text-lg font-medium text-white tracking-tight">
            Purchase &amp; Supplier Commission Analytics
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/purchases"
            className="inline-flex items-center gap-1.5 rounded border border-[#cbd5e1] bg-[#eef7fc] hover:bg-[#f1f5f9] px-3 py-1.5 text-xs font-medium text-[#b85418]"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-[#0f172a]" />
            <span>Add / View Purchases</span>
          </Link>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={supplierRows.length === 0}
            className="inline-flex items-center gap-1.5 rounded border border-[#c4b5eb] bg-[#e6e8fa] hover:bg-[#e1d7fa] px-3 py-1.5 text-xs font-medium text-[#422b7d] cursor-pointer disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5 text-[#422b7d]" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            onClick={() => void loadAnalyticsData()}
            className="inline-flex items-center gap-1.5 rounded border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="border-b border-[#cbd5e1] bg-[#f4f5f7] px-4 sm:px-6 py-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div>
          <label className="block text-[10px] font-medium uppercase tracking-wider text-[#3b5b80] mb-1">
            Month
          </label>
          <SearchableDropdown
            options={monthOptions}
            value={selectedMonth}
            onChange={setSelectedMonth}
            placeholder="All Months"
            searchPlaceholder="Filter month..."
            size="sm"
          />
        </div>

        <div>
          <label className="block text-[10px] font-medium uppercase tracking-wider text-[#3b5b80] mb-1">
            Supplier
          </label>
          <SearchableDropdown
            options={supplierFilterOptions}
            value={selectedSupplier}
            onChange={setSelectedSupplier}
            placeholder="All Suppliers"
            searchPlaceholder="Search supplier..."
            size="sm"
          />
        </div>

        <div>
          <label className="block text-[10px] font-medium uppercase tracking-wider text-[#3b5b80] mb-1">
            Supplier Type
          </label>
          <SearchableDropdown
            options={partyFilterOptions}
            value={partyFilter}
            onChange={(val) =>
              setPartyFilter((val as "all" | "third_party" | "direct") || "all")
            }
            placeholder="All Types"
            searchPlaceholder="Search type..."
            size="sm"
          />
        </div>

        <div>
          <label className="block text-[10px] font-medium uppercase tracking-wider text-[#3b5b80] mb-1">
            From Date
          </label>
          <CustomDateTimePicker
            mode="date"
            valueFormat="date"
            value={fromDate}
            onChange={setFromDate}
            placeholder="Start date..."
            allowClear
            size="sm"
          />
        </div>

        <div>
          <label className="block text-[10px] font-medium uppercase tracking-wider text-[#3b5b80] mb-1">
            To Date
          </label>
          <CustomDateTimePicker
            mode="date"
            valueFormat="date"
            value={toDate}
            onChange={setToDate}
            placeholder="End date..."
            allowClear
            size="sm"
          />
        </div>
      </div>

      {/* Main Content Body */}
      <div className="p-6 space-y-6">
        {/* KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-[3px] border border-[#cbd5e1] bg-[#eef7fc] p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs text-[#285385]">
              <span className="font-medium">Total Purchase Spend</span>
              <div className="h-7 w-7 rounded bg-[#eef7fc] border border-[#cbd5e1] flex items-center justify-center">
                <ShoppingBag className="h-3.5 w-3.5 text-[#b85418]" />
              </div>
            </div>
            <div className="mt-2 text-2xl font-medium text-[#0f172a] font-mono">
              {formatCurrency(kpis.totalSpend)}
            </div>
            <div className="mt-1 text-[11px] text-[#456b96] font-mono">
              {kpis.billCount} bills • {kpis.netUnits} net units
            </div>
          </div>

          <div className="rounded-[3px] border border-[#99d8b5] bg-[#ddf7ec] p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs text-[#265f3e]">
              <span className="font-medium">{kpis.focusMonthLabel} Spend</span>
              <div className="h-7 w-7 rounded bg-[#d9f0e0] border border-[#99d8b5] flex items-center justify-center">
                <Calendar className="h-3.5 w-3.5 text-[#0e6b4c]" />
              </div>
            </div>
            <div className="mt-2 text-2xl font-medium text-[#0e6b4c] font-mono">
              {formatCurrency(kpis.focusMonthSpend)}
            </div>
            <div className="mt-1 text-[11px] text-[#3a7352] font-mono">
              Prev month: {formatCurrency(kpis.prevMonthSpend)} (
              <span className={kpis.momDeltaPct >= 0 ? "text-[#0e6b4c] font-medium" : "text-[#8b1e2b] font-medium"}>
                {kpis.momDeltaPct >= 0 ? "+" : ""}
                {kpis.momDeltaPct.toFixed(1)}%
              </span>
              )
            </div>
          </div>

          <div className="rounded-[3px] border border-[#c7cbe8] bg-[#e6e8fa] p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs text-[#312e81]">
              <span className="font-medium">Third-Party Purchase Volume</span>
              <div className="h-7 w-7 rounded bg-[#e5defb] border border-[#c7cbe8] flex items-center justify-center">
                <Building2 className="h-3.5 w-3.5 text-[#312e81]" />
              </div>
            </div>
            <div className="mt-2 text-2xl font-medium text-[#3c2673] font-mono">
              {formatCurrency(kpis.thirdPartySpend)}
            </div>
            <div className="mt-1 text-[11px] text-[#5e479c] font-mono">
              {kpis.thirdPartySharePct.toFixed(1)}% share of filtered purchases
            </div>
          </div>

          <div className="rounded-[3px] border border-[#e7ce7e] bg-[#fcf3cf] p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs text-[#78350f]">
              <span className="font-medium">Total Supplier Commission</span>
              <div className="h-7 w-7 rounded bg-[#faecc8] border border-[#e7ce7e] flex items-center justify-center">
                <Percent className="h-3.5 w-3.5 text-[#78350f]" />
              </div>
            </div>
            <div className="mt-2 text-2xl font-medium text-[#66440d] font-mono">
              {formatCurrency(kpis.totalCommission)}
            </div>
            <div className="mt-1 text-[11px] text-[#8a6523] font-mono">
              Avg rate on third-party: {kpis.effectiveCommPct.toFixed(2)}%
            </div>
          </div>
        </div>

        {/* Monthly Purchase & Commission Breakdown Section */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Visual Monthly Chart */}
          <div className="lg:col-span-2 rounded-[3px] border border-[#cbd5e1] bg-white shadow-xs flex flex-col overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#cbd5e1] bg-[#83c7ed] text-[#0f172a] px-5 py-3">
              <div className="flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-[#0f172a]" />
                <div>
                  <h2 className="text-sm font-medium text-[#0f172a]">
                    Monthly Purchase Spend &amp; Commission
                  </h2>
                  <p className="text-[11px] text-[#3b5b80]">
                    Click any month bar to filter suppliers &amp; metrics for that month
                  </p>
                </div>
              </div>
              {selectedMonth !== "all" && (
                <button
                  type="button"
                  onClick={() => setSelectedMonth("all")}
                  className="rounded border border-[#cbd5e1] bg-white/85 px-2.5 py-1 text-[11px] font-medium text-[#b85418] hover:bg-white cursor-pointer"
                >
                  Show All Months
                </button>
              )}
            </div>

            <div className="p-5 flex-1 flex flex-col">
            {monthlySeries.length === 0 ? (
              <div className="flex-1 flex items-center justify-center py-12 text-xs text-[#7188a3]">
                No purchase records found for the selected filters.
              </div>
            ) : (
              <div className="space-y-3">
                {[...monthlySeries]
                  .reverse()
                  .slice(-12)
                  .map((m) => {
                    const spendPct = Math.max(
                      3,
                      Math.round((m.purValue / maxMonthlySpend) * 100)
                    );
                    const commPctOfMax =
                      m.commissionAmount > 0
                        ? Math.max(2, Math.round((m.commissionAmount / maxMonthlySpend) * 100))
                        : 0;
                    const isFocused = selectedMonth === m.monthKey;
                    return (
                      <button
                        key={m.monthKey}
                        type="button"
                        onClick={() =>
                          setSelectedMonth(isFocused ? "all" : m.monthKey)
                        }
                        className={`w-full text-left rounded border p-2.5 transition-colors cursor-pointer ${
                          isFocused
                            ? "border-[#99d8b5] bg-[#ddf7ec]"
                            : "border-[#dce6f2] hover:border-[#cbd5e1] hover:bg-[#f4f5f7]"
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-1.5">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-[#0f172a]">{m.label}</span>
                            <span className="text-[10px] font-mono text-[#475569]">
                              ({m.billIds.size} bills • {m.netQty} units)
                            </span>
                          </div>
                          <div className="flex items-center gap-3 font-mono text-xs">
                            <span className="font-medium text-[#0e6b4c]">
                              {formatCurrency(m.purValue)}
                            </span>
                            {m.commissionAmount > 0 && (
                              <span className="text-[11px] font-medium text-[#78350f]">
                                Comm: {formatCurrency(m.commissionAmount)}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="h-2.5 w-full rounded-full bg-[#eef7fc] overflow-hidden flex">
                          <div
                            className="h-full bg-[#3f8564] transition-all duration-300"
                            style={{ width: `${spendPct}%` }}
                          />
                        </div>
                        {commPctOfMax > 0 && (
                          <div className="mt-1 h-1.5 w-full rounded-full bg-[#eef7fc] overflow-hidden flex">
                            <div
                              className="h-full bg-[#c9973b] transition-all duration-300"
                              style={{ width: `${commPctOfMax}%` }}
                            />
                          </div>
                        )}
                      </button>
                    );
                  })}
              </div>
            )}
            </div>
          </div>

          {/* Top Brands Breakdown Card */}
          <div className="rounded-[3px] border border-[#cbd5e1] bg-white shadow-xs flex flex-col overflow-hidden">
            <div className="flex items-center gap-2 border-b border-[#cbd5e1] bg-[#83c7ed] text-[#0f172a] px-5 py-3">
              <Award className="h-4 w-4 text-[#0f172a]" />
              <div>
                <h2 className="text-sm font-medium text-[#0f172a]">Top Purchased Brands</h2>
                <p className="text-[11px] text-[#3b5b80]">By net purchase value</p>
              </div>
            </div>

            <div className="p-5 flex-1 flex flex-col">
            {topBrands.length === 0 ? (
              <div className="flex-1 flex items-center justify-center py-10 text-xs text-[#7188a3]">
                No brand purchase data yet.
              </div>
            ) : (
              <div className="space-y-3">
                {topBrands.map((b) => {
                  const share =
                    kpis.totalSpend > 0
                      ? Math.round((b.purValue / kpis.totalSpend) * 100)
                      : 0;
                  return (
                    <div key={b.brandName} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-[#0f172a] truncate pr-2">
                          {b.brandName}
                        </span>
                        <span className="font-mono font-medium text-[#0f172a] shrink-0">
                          {formatCurrency(b.purValue)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-1.5 rounded-full bg-[#eef7fc] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#4b7db8]"
                            style={{ width: `${Math.max(4, share)}%` }}
                          />
                        </div>
                        <span className="w-16 text-right font-mono text-[10px] text-[#475569]">
                          {b.netQty} qty ({share}%)
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            </div>
          </div>
        </div>

        {/* Supplier-Wise Purchase & Commission Table */}
        <div className="rounded-[3px] border border-[#cbd5e1] bg-white shadow-xs overflow-hidden">
          <div className="border-b border-[#cbd5e1] bg-[#83c7ed] text-[#0f172a] px-5 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-[#0f172a]" />
              <div>
                <h2 className="text-sm font-medium text-[#0f172a]">
                  Supplier-Wise Purchases &amp; Commission Report
                </h2>
                <p className="text-[11px] text-[#3b5b80]">
                  Shows purchase volume, net stock received, third-party flag &amp; total commission per supplier
                </p>
              </div>
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-[#5c7490]" />
              <input
                type="text"
                placeholder="Filter supplier name or mobile..."
                value={tableSearch}
                onChange={(e) => setTableSearch(e.target.value)}
                className="w-full rounded border border-[#cbd5e1] bg-white pl-8 pr-3 py-1.5 text-xs text-[#0f172a] placeholder-[#7188a3] focus:border-[#0284c7] focus:outline-hidden"
              />
            </div>
          </div>

          <div>
            {supplierRows.length === 0 ? (
              <div className="py-12 text-center text-xs text-[#7188a3]">
                No supplier purchases match the selected filters.
              </div>
            ) : (
              <>
              {/* Mobile Card View */}
              <div className="md:hidden p-3 space-y-2.5 bg-[#f4f5f7]">
                {supplierRows.map((s) => {
                  const sharePct =
                    kpis.totalSpend > 0 ? (s.purValue / kpis.totalSpend) * 100 : 0;
                  return (
                    <div key={s.key} className="rounded-[3px] border border-[#cbd5e1] bg-white p-3.5 shadow-xs space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#0f172a] truncate">{s.supplierName}</p>
                          {s.mobile && (
                            <p className="text-[11px] font-mono text-[#475569]">{s.mobile}</p>
                          )}
                        </div>
                        <span className={`inline-flex rounded border px-2 py-0.5 text-[10px] font-medium shrink-0 ${
                          s.isThirdParty
                            ? "bg-[#fcf3cf] border-[#e7ce7e] text-[#78350f]"
                            : "bg-[#eef3f8] border-[#c5d4e4] text-[#334b66]"
                        }`}>
                          {s.isThirdParty ? `3rd Party (${s.commissionRate}%)` : "Direct"}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-[#dbe6f0]">
                        <div>
                          <span className="text-[10px] text-[#475569] block">Purchase Value</span>
                          <span className="font-mono font-medium text-[#0e6b4c]">{formatCurrency(s.purValue)}</span>
                          <span className="ml-1 text-[10px] font-mono text-[#7188a3]">({sharePct.toFixed(1)}%)</span>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] text-[#475569] block">Commission</span>
                          <span className="font-mono font-medium text-[#78350f]">
                            {s.commissionAmount > 0 ? formatCurrency(s.commissionAmount) : "—"}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-[11px] font-mono text-[#475569] pt-2 border-t border-[#dbe6f0]">
                        <span>{s.billCount} bills / {s.lineCount} rows</span>
                        <span>In +{s.inQty} / Out -{s.outQty} • Net {s.netQty}</span>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-[#83c7ed] text-[#0f172a] border-b border-[#60acd6] font-mono text-[10px] uppercase tracking-wider text-[#113147]">
                  <tr>
                    <th className="px-4 py-2.5 border-r border-[#6eb8e1]">Supplier Name</th>
                    <th className="px-4 py-2.5 border-r border-[#6eb8e1] text-center">Third Party</th>
                    <th className="px-4 py-2.5 border-r border-[#6eb8e1] text-right">Comm %</th>
                    <th className="px-4 py-2.5 border-r border-[#6eb8e1] text-center">Bills / Rows</th>
                    <th className="px-4 py-2.5 border-r border-[#6eb8e1] text-right">In / Out Qty</th>
                    <th className="px-4 py-2.5 border-r border-[#6eb8e1] text-right">Net Qty</th>
                    <th className="px-4 py-2.5 border-r border-[#6eb8e1] text-right">Purchase Value</th>
                    <th className="px-4 py-2.5 border-r border-[#6eb8e1] text-right">Share</th>
                    <th className="px-4 py-2.5 text-right">Commission Amt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#dbe6f0] text-[#475569]">
                  {supplierRows.map((s, idx) => {
                    const sharePct =
                      kpis.totalSpend > 0 ? (s.purValue / kpis.totalSpend) * 100 : 0;
                    return (
                      <tr
                        key={s.key}
                        className={`${idx % 2 === 0 ? "bg-white" : "bg-[#f7fbfe]"} hover:bg-[#eef7fc] transition-colors`}
                      >
                        <td className="px-4 py-2.5 border-r border-[#dbe6f0]">
                          <div className="font-medium text-[#0f172a]">{s.supplierName}</div>
                          {s.mobile && (
                            <div className="text-[10px] font-mono text-[#5c7490]">{s.mobile}</div>
                          )}
                        </td>
                        <td className="px-4 py-2.5 border-r border-[#dbe6f0] text-center">
                          {s.isThirdParty ? (
                            <span className="inline-flex rounded bg-[#fcf3cf] border border-[#e7ce7e] px-2 py-0.5 text-[10px] font-medium text-[#78350f]">
                              Yes
                            </span>
                          ) : (
                            <span className="inline-flex rounded bg-[#eef3f8] border border-[#c5d4e4] px-2 py-0.5 text-[10px] font-medium text-[#334b66]">
                              No
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 border-r border-[#dbe6f0] text-right font-mono">
                          {s.isThirdParty ? `${s.commissionRate}%` : "—"}
                        </td>
                        <td className="px-4 py-2.5 border-r border-[#dbe6f0] text-center font-mono">
                          {s.billCount} / {s.lineCount}
                        </td>
                        <td className="px-4 py-2.5 border-r border-[#dbe6f0] text-right font-mono">
                          +{s.inQty} / -{s.outQty}
                        </td>
                        <td className="px-4 py-2.5 border-r border-[#dbe6f0] text-right font-mono font-medium text-[#0f172a]">
                          {s.netQty}
                        </td>
                        <td className="px-4 py-2.5 border-r border-[#dbe6f0] text-right font-mono font-medium text-[#0e6b4c]">
                          {formatCurrency(s.purValue)}
                        </td>
                        <td className="px-4 py-2.5 border-r border-[#dbe6f0] text-right font-mono text-[#475569]">
                          {sharePct.toFixed(1)}%
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-medium text-[#78350f]">
                          {s.commissionAmount > 0 ? formatCurrency(s.commissionAmount) : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </div>
              </>
            )}
          </div>
        </div>
      </div>

      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
