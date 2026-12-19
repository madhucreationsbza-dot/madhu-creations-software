"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { 
  collection, 
  getDocs, 
  getDoc,
  query, 
  orderBy, 
  doc, 
  deleteDoc, 
  updateDoc,
  increment,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import Toast, { type ToastMessage } from "@/components/Toast";
import { SettledBill, formatCleanNumber, formatCurrency } from "@/lib/salesTypes";
import { releaseSoldBarcodesToAvailable } from "@/lib/barcodeIndex";
import { printThermalReceipt, printA4Invoice } from "@/lib/printReceipt";
import { useAuth } from "@/components/AuthContext";
import SearchableDropdown from "@/components/SearchableDropdown";
import CustomDateTimePicker from "@/components/CustomDateTimePicker";
import { 
  Receipt, 
  FileText, 
  Printer, 
  Eye, 
  Edit3, 
  Trash2, 
  Search, 
  ShoppingBag, 
  CreditCard, 
  Banknote, 
  Smartphone, 
  Split, 
  RefreshCw, 
  User, 
  X, 
  ChevronLeft,
  ChevronRight,
} from "lucide-react";

const PAGE_SIZE = 24;

type SalesDatePreset =
  | "today"
  | "yesterday"
  | "this_week"
  | "last_week"
  | "this_month"
  | "last_month"
  | "this_year"
  | "last_year"
  | "custom";

function formatLocalIsoDate(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function getDateRangeForPreset(
  preset: SalesDatePreset,
  customStart: string,
  customEnd: string
): { startMs: number; endMs: number } {
  const now = new Date();
  const startOfDay = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime();
  const endOfDay = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).getTime();

  switch (preset) {
    case "today": {
      return { startMs: startOfDay(now), endMs: endOfDay(now) };
    }
    case "yesterday": {
      const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
      return { startMs: startOfDay(y), endMs: endOfDay(y) };
    }
    case "this_week": {
      const diffToMonday = (now.getDay() + 6) % 7;
      const mon = new Date(now.getFullYear(), now.getMonth(), now.getDate() - diffToMonday);
      const sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6);
      return { startMs: startOfDay(mon), endMs: endOfDay(sun) };
    }
    case "last_week": {
      const diffToMonday = (now.getDay() + 6) % 7;
      const thisMon = new Date(now.getFullYear(), now.getMonth(), now.getDate() - diffToMonday);
      const prevMon = new Date(thisMon.getFullYear(), thisMon.getMonth(), thisMon.getDate() - 7);
      const prevSun = new Date(prevMon.getFullYear(), prevMon.getMonth(), prevMon.getDate() + 6);
      return { startMs: startOfDay(prevMon), endMs: endOfDay(prevSun) };
    }
    case "this_month": {
      const first = new Date(now.getFullYear(), now.getMonth(), 1);
      const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      return { startMs: startOfDay(first), endMs: endOfDay(last) };
    }
    case "last_month": {
      const first = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const last = new Date(now.getFullYear(), now.getMonth(), 0);
      return { startMs: startOfDay(first), endMs: endOfDay(last) };
    }
    case "this_year": {
      const first = new Date(now.getFullYear(), 0, 1);
      const last = new Date(now.getFullYear(), 11, 31);
      return { startMs: startOfDay(first), endMs: endOfDay(last) };
    }
    case "last_year": {
      const first = new Date(now.getFullYear() - 1, 0, 1);
      const last = new Date(now.getFullYear() - 1, 11, 31);
      return { startMs: startOfDay(first), endMs: endOfDay(last) };
    }
    case "custom": {
      const parseLocalDate = (iso: string): Date | null => {
        if (!iso) return null;
        const parts = iso.split("-").map(Number);
        if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return null;
        return new Date(parts[0], parts[1] - 1, parts[2]);
      };
      const sDate = parseLocalDate(customStart);
      const eDate = parseLocalDate(customEnd);
      const startMs = sDate ? startOfDay(sDate) : 0;
      const endMs = eDate ? endOfDay(eDate) : Number.MAX_SAFE_INTEGER;
      return startMs <= endMs ? { startMs, endMs } : { startMs: endMs, endMs: startMs };
    }
  }
}

export default function SalesManagerView() {
  const { canEdit } = useAuth();
  const isEditable = canEdit("/sales");
  const [bills, setBills] = useState<SettledBill[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [paymentFilter, setPaymentFilter] = useState<string>("all");
  const [datePreset, setDatePreset] = useState<SalesDatePreset>("today");
  const [customStartDate, setCustomStartDate] = useState<string>(() => formatLocalIsoDate(new Date()));
  const [customEndDate, setCustomEndDate] = useState<string>(() => formatLocalIsoDate(new Date()));
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Modals
  const [viewingBill, setViewingBill] = useState<SettledBill | null>(null);
  const [editingBill, setEditingBill] = useState<SettledBill | null>(null);
  const [editNotes, setEditNotes] = useState<string>("");
  const [editPaymentMethod, setEditPaymentMethod] = useState<"cash" | "upi" | "card" | "split">("cash");
  const [savingEdit, setSavingEdit] = useState<boolean>(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Fetch settled bills (reusable for refresh button and initial effect)
  const fetchSettledBills = async (): Promise<SettledBill[]> => {
    const coll = collection(db, "sales");
    const snap = await getDocs(query(coll, orderBy("timestamp", "desc")));
    return snap.docs.map((d) => ({
      ...d.data(),
      id: d.id,
    } as SettledBill));
  };

  const loadBills = async () => {
    setLoading(true);
    try {
      const list = await fetchSettledBills();
      setBills(list);
    } catch (err) {
      console.error("Error loading sales bills:", err);
      setToast({ type: "error", message: "Failed to load settled bills." });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    fetchSettledBills()
      .then((list) => {
        if (active) setBills(list);
      })
      .catch((err) => {
        console.error("Error loading sales bills:", err);
        if (active) setToast({ type: "error", message: "Failed to load settled bills." });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const activeDateRange = getDateRangeForPreset(datePreset, customStartDate, customEndDate);

  // Filter bills
  const filteredBills = bills.filter((b) => {
    // Search filter
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const matchBillNo = b.billNo?.toLowerCase().includes(q);
      const matchCustName = b.customer?.customerName?.toLowerCase().includes(q);
      const matchCustMobile = b.customer?.mobile?.includes(q);
      const matchItem = b.items?.some((i) => i.title.toLowerCase().includes(q));
      if (!matchBillNo && !matchCustName && !matchCustMobile && !matchItem) {
        return false;
      }
    }

    // Payment mode filter
    if (paymentFilter !== "all" && b.paymentMethod !== paymentFilter) {
      return false;
    }

    // Date range filter (defaults to Today)
    const billTs = Number(b.timestamp) || (b.date ? new Date(b.date).getTime() : 0);
    if (!billTs || billTs < activeDateRange.startMs || billTs > activeDateRange.endMs) {
      return false;
    }

    return true;
  });

  // Calculate KPIs & Pagination
  const totalRevenue = filteredBills.reduce((acc, b) => acc + (b.totalAmount || 0), 0);
  const totalUnitsSold = filteredBills.reduce((acc, b) => acc + (b.totalQuantity || 0), 0);
  const totalPages = Math.max(1, Math.ceil(filteredBills.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedBills = filteredBills.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  // Delete / Void bill
  const handleDeleteBill = async (billId: string, billNo: string) => {
    if (!confirm(`Are you sure you want to void / delete Bill ${billNo}? This cannot be undone.`)) {
      return;
    }

    setDeletingId(billId);
    try {
      const existingBill =
        bills.find((b) => b.id === billId) ||
        (await getDoc(doc(db, "sales", billId)).then((s) =>
          s.exists() ? ({ id: s.id, ...s.data() } as SettledBill) : null
        ));

      await deleteDoc(doc(db, "sales", billId));

      // Restore all sold unique barcodes back to Available + restore product stock
      if (existingBill && Array.isArray(existingBill.items)) {
        const barcodesToRelease: string[] = [];
        const qtyRestoreByProduct = new Map<string, number>();

        for (const item of existingBill.items) {
          if (item.lineType === "return" || item.lineType === "exchange") {
            continue;
          }
          if (Array.isArray(item.scannedBarcodes) && item.scannedBarcodes.length > 0) {
            barcodesToRelease.push(...item.scannedBarcodes);
          } else if (
            item.barcode &&
            item.barcode.trim().toUpperCase() !== (item.shortcode || "").trim().toUpperCase()
          ) {
            barcodesToRelease.push(item.barcode.trim());
          }
          if (item.productId) {
            qtyRestoreByProduct.set(
              item.productId,
              (qtyRestoreByProduct.get(item.productId) || 0) + (Number(item.quantity) || 1)
            );
          }
        }

        if (barcodesToRelease.length > 0) {
          await releaseSoldBarcodesToAvailable(db, barcodesToRelease).catch((e) =>
            console.warn("Could not release barcodes on bill delete:", e)
          );
        }

        for (const [productId, restoreQty] of qtyRestoreByProduct.entries()) {
          await updateDoc(doc(db, "products", productId), {
            totalStock: increment(restoreQty),
            updatedAt: new Date().toISOString(),
          }).catch(() => {});
        }
      }

      setBills(bills.filter((b) => b.id !== billId));
      setToast({
        type: "success",
        message: `Bill ${billNo} deleted & its barcodes are now Available again.`,
      });
    } catch (err) {
      console.error("Error deleting bill:", err);
      setToast({ type: "error", message: "Failed to delete bill." });
    } finally {
      setDeletingId(null);
    }
  };

  // Edit bill modal submit
  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBill) return;

    setSavingEdit(true);
    try {
      await updateDoc(doc(db, "sales", editingBill.id), {
        notes: editNotes,
        paymentMethod: editPaymentMethod,
      });

      setBills(
        bills.map((b) =>
          b.id === editingBill.id
            ? { ...b, notes: editNotes, paymentMethod: editPaymentMethod }
            : b
        )
      );

      setEditingBill(null);
      setToast({ type: "success", message: `Updated details for ${editingBill.billNo}!` });
    } catch (err) {
      console.error("Error updating bill:", err);
      setToast({ type: "error", message: "Failed to update bill." });
    } finally {
      setSavingEdit(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 md:h-full md:overflow-hidden bg-[#f3f5f8] text-[#0f172a] select-none">
      <Toast toast={toast} onClose={() => setToast(null)} />

      {/* Top Header Bar — Customer Directory Style */}
      <div className="border-b border-[#96410f] bg-[#b85418] text-white px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-4 shrink-0">
        <div>
          <div className="flex items-center gap-2 text-xs text-white/85 mb-0.5">
            <span>Sales Manager</span>
            <span className="text-white/50">/</span>
            <span className="font-medium text-white">Sales &amp; Invoices</span>
            <span className="rounded border border-[#cbd5e1] bg-white px-1.5 py-0.2 text-[10px] font-mono font-medium text-[#b85418]">
              {bills.length} Total
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-lg font-medium text-white tracking-tight">Sales &amp; Invoices Directory</h1>
            <span className="rounded border border-[#cbd5e1] bg-white px-2 py-0.5 text-[11px] font-mono font-medium text-[#b85418]">
              {filteredBills.length} {filteredBills.length === 1 ? "invoice" : "invoices"}
            </span>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={loadBills}
            title="Refresh from Firebase"
            className="flex items-center gap-1.5 rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs font-medium text-[#0f172a] hover:bg-[#eef7fc] transition-colors cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[#b85418] ${loading ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>

          <Link
            href="/sales/employee-sales"
            className="flex items-center gap-1.5 rounded-[3px] border border-[#cbd5e1] bg-white hover:bg-[#eef7fc] text-[#0f172a] px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer"
          >
            <User className="h-3.5 w-3.5 text-[#b85418]" />
            <span>Employee Sales</span>
          </Link>

          <Link
            href="/pos"
            className="flex items-center gap-1.5 rounded-[3px] border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-3.5 py-1.5 text-xs font-medium text-white transition-colors cursor-pointer"
          >
            <ShoppingBag className="h-3.5 w-3.5" />
            <span>Open POS Terminal</span>
          </Link>
        </div>
      </div>

      {/* Table Toolbar — Customer List Toolbar Style */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#cbd5e1] px-4 py-2 bg-[#f4f5f7] text-xs shrink-0">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
          <div className="relative flex-1 min-w-[210px] max-w-sm">
            <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-[#475569]" />
            <input
              type="text"
              placeholder="Search bill no, customer, mobile, or item..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full rounded-[3px] border border-[#cbd5e1] bg-white pl-8 pr-3 py-1.5 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
            />
          </div>

          <div className="w-40">
            <SearchableDropdown
              size="sm"
              value={paymentFilter}
              onChange={(val) => {
                setPaymentFilter(val);
                setCurrentPage(1);
              }}
              searchPlaceholder="Filter method..."
              options={[
                { value: "all", label: "All Payment Modes" },
                { value: "cash", label: "Cash Only" },
                { value: "upi", label: "UPI Only" },
                { value: "card", label: "Card Only" },
                { value: "split", label: "Split Tender" },
              ]}
            />
          </div>

          <div className="w-40">
            <SearchableDropdown
              size="sm"
              value={datePreset}
              onChange={(val) => {
                setDatePreset((val || "today") as SalesDatePreset);
                setCurrentPage(1);
              }}
              searchPlaceholder="Date range..."
              options={[
                { value: "today", label: "Today" },
                { value: "yesterday", label: "Yesterday" },
                { value: "this_week", label: "This Week" },
                { value: "last_week", label: "Last Week" },
                { value: "this_month", label: "This Month" },
                { value: "last_month", label: "Last Month" },
                { value: "this_year", label: "This Year" },
                { value: "last_year", label: "Last Year" },
                { value: "custom", label: "Custom Range" },
              ]}
            />
          </div>

          {datePreset === "custom" && (
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="w-36">
                <CustomDateTimePicker
                  mode="date"
                  size="sm"
                  value={customStartDate}
                  onChange={(val) => {
                    setCustomStartDate(val);
                    setCurrentPage(1);
                  }}
                  placeholder="From date..."
                />
              </div>
              <span className="text-[11px] text-[#475569]">to</span>
              <div className="w-36">
                <CustomDateTimePicker
                  mode="date"
                  size="sm"
                  value={customEndDate}
                  onChange={(val) => {
                    setCustomEndDate(val);
                    setCurrentPage(1);
                  }}
                  placeholder="To date..."
                />
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-[#475569] font-mono">
          <span>Units: <span className="text-[#0f172a] font-medium">{totalUnitsSold} pcs</span></span>
          <span className="text-[#cbd5e1]">|</span>
          <span>Revenue: <span className="text-[#0e6b4c] font-medium">{formatCurrency(totalRevenue)}</span></span>
          <span className="text-[#cbd5e1]">|</span>
          <span>Bills: <span className="text-[#0e6b4c] font-medium">{filteredBills.length}</span></span>
        </div>
      </div>

      {/* Settled Bills Data Table Container — Matches CustomersView */}
      <div className="flex-1 md:overflow-auto bg-[#f3f5f8] p-3 sm:p-4">
        {loading ? (
          <div className="flex flex-col items-center justify-center h-64 gap-3 text-[#475569] rounded-[3px] border border-[#cbd5e1] bg-white">
            <RefreshCw className="h-6 w-6 animate-spin text-[#15803d]" />
            <span className="text-xs">Loading settled invoices from Firestore...</span>
          </div>
        ) : paginatedBills.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-72 text-center p-6 rounded-[3px] border border-[#cbd5e1] bg-white">
            <div className="flex h-12 w-12 items-center justify-center rounded-[3px] bg-[#eef7fc] text-[#b85418] mb-3 border border-[#cbd5e1]">
              <Receipt className="h-6 w-6" />
            </div>
            <h3 className="text-sm font-medium text-[#0f172a]">No Settled Bills Found</h3>
            <p className="text-xs text-[#475569] max-w-xs mt-1">
              {searchQuery || paymentFilter !== "all" || datePreset !== "today"
                ? "No bills match your search or date filter criteria."
                : "No bills settled for Today yet, or switch the date filter to view past invoices."}
            </p>
          </div>
        ) : (
          <>
            {/* Mobile Card View */}
            <div className="md:hidden space-y-2.5">
              {paginatedBills.map((bill) => (
                <div
                  key={bill.id}
                  className="rounded-[3px] border border-[#cbd5e1] bg-white p-3.5 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="h-9 w-9 rounded-[3px] bg-[#eef7fc] border border-[#cbd5e1] flex items-center justify-center text-[#b85418] font-medium text-xs shrink-0">
                        <Receipt className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => setViewingBill(bill)}
                          className="text-sm font-medium font-mono text-[#0f172a] hover:text-[#15803d] truncate block text-left cursor-pointer"
                        >
                          {bill.billNo}
                        </button>
                        <div className="text-[10.5px] text-[#475569] font-mono">
                          {new Date(bill.timestamp || bill.date).toLocaleDateString("en-IN")} ·{" "}
                          {new Date(bill.timestamp || bill.date).toLocaleTimeString("en-IN", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono font-medium text-sm text-[#0e6b4c]">
                        {formatCurrency(bill.totalAmount)}
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 rounded-[3px] border px-1.5 py-0.5 text-[9.5px] font-medium uppercase ${
                          bill.paymentMethod === "cash"
                            ? "bg-[#fcf3cf] text-[#78350f] border-[#ead387]"
                            : bill.paymentMethod === "upi"
                            ? "bg-[#e6e8fa] text-[#312e81] border-[#c5caf2]"
                            : bill.paymentMethod === "card"
                            ? "bg-[#f6dfe1] text-[#8b1e2b] border-[#e2b4b4]"
                            : "bg-[#ddf7ec] text-[#0e6b4c] border-[#99d8b5]"
                        }`}
                      >
                        {bill.paymentMethod}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-[#dbe6f0]">
                    <div>
                      <span className="text-[10px] text-[#475569] block">Customer</span>
                      <p className="font-medium text-[#0f172a] truncate">
                        {bill.customer ? bill.customer.customerName : "Walk-in Buyer"}
                      </p>
                      <p className="text-[11px] font-mono text-[#475569] truncate">
                        {bill.customer?.mobile || "—"}
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] text-[#475569] block">Items &amp; Discount</span>
                      <p className="font-mono text-[#0f172a]">
                        {bill.itemCount} lines • {bill.totalQuantity} pcs
                      </p>
                      <p className="font-mono text-[10px] text-[#0e6b4c]">
                        {bill.discountAmount > 0 ? `Disc: -₹${bill.discountAmount}` : "No disc"}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-[#dbe6f0]">
                    <button
                      onClick={() => printA4Invoice(bill)}
                      className="flex items-center gap-1 rounded-[3px] bg-[#eefcf3] border border-[#99d8b5] px-2.5 py-1 text-xs font-medium text-[#157444] hover:bg-[#ddf7ec] cursor-pointer"
                    >
                      <FileText className="h-3 w-3" />
                      <span>A4</span>
                    </button>
                    <button
                      onClick={() => printThermalReceipt(bill)}
                      className="flex items-center gap-1 rounded-[3px] bg-white border border-[#cbd5e1] px-2.5 py-1 text-xs font-medium text-[#1e293b] hover:bg-[#f1f5f9] cursor-pointer"
                    >
                      <Printer className="h-3 w-3" />
                      <span>Print</span>
                    </button>
                    <button
                      onClick={() => setViewingBill(bill)}
                      className="rounded-[3px] border border-[#cbd5e1] bg-[#eef7fc] px-2.5 py-1 text-xs font-medium text-[#b85418] cursor-pointer"
                    >
                      View
                    </button>
                    {isEditable && (
                      <button
                        onClick={() => {
                          setEditingBill(bill);
                          setEditNotes(bill.notes || "");
                          setEditPaymentMethod(bill.paymentMethod || "cash");
                        }}
                        className="rounded-[3px] border border-[#cbd5e1] bg-white p-1.5 text-[#334155] hover:bg-[#f1f5f9] cursor-pointer"
                        title="Edit Bill"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {isEditable && (
                      <button
                        onClick={() => handleDeleteBill(bill.id, bill.billNo)}
                        disabled={deletingId === bill.id}
                        className="rounded-[3px] border border-[#e2b4b4] bg-[#f6dfe1] p-1.5 text-[#8b1e2b] cursor-pointer"
                        title="Delete / Void Bill"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table — Matches CustomersView Spreadsheet Table */}
            <div className="hidden md:block rounded-[3px] border border-[#cbd5e1] bg-white overflow-x-auto shadow-xs">
              <table className="w-full min-w-[1050px] text-left text-xs border-collapse">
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
                      items <span className="text-[10px] text-[#416a82] font-sans lowercase font-normal">lines/pcs</span>
                    </th>
                    <th className="px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] uppercase tracking-wider">
                      payment_mode <span className="text-[10px] text-[#416a82] font-sans lowercase font-normal">mode</span>
                    </th>
                    <th className="px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] uppercase tracking-wider">
                      discount <span className="text-[10px] text-[#416a82] font-sans lowercase font-normal">inr</span>
                    </th>
                    <th className="px-3.5 py-2 font-mono text-[11px] border-r border-[#6eb8e1] uppercase tracking-wider">
                      net_amount <span className="text-[10px] text-[#416a82] font-sans lowercase font-normal">inr</span>
                    </th>
                    <th className="px-3.5 py-2 font-mono text-[11px] text-right uppercase tracking-wider">
                      actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#dbe6f0] font-mono text-[11px] text-[#334155]">
                  {paginatedBills.map((bill, idx) => (
                    <tr
                      key={bill.id}
                      className={`${idx % 2 === 0 ? "bg-white" : "bg-[#f7fbfe]"} hover:bg-[#eef7fc] transition-colors`}
                    >
                      {/* Slot Icon */}
                      <td className="px-2 py-1.5 border-r border-[#dbe6f0] text-center">
                        <div className="h-8 w-8 rounded-[3px] bg-[#eef7fc] border border-[#cbd5e1] mx-auto flex items-center justify-center text-[#b85418] font-medium font-sans text-xs">
                          <Receipt className="h-3.5 w-3.5" />
                        </div>
                      </td>

                      {/* Bill No & Store */}
                      <td className="px-3.5 py-2 border-r border-[#dbe6f0] font-sans font-medium text-[#0f172a]">
                        <div className="flex flex-col">
                          <button
                            type="button"
                            onClick={() => setViewingBill(bill)}
                            className="font-mono font-medium text-[#0f172a] hover:text-[#15803d] transition-colors text-left cursor-pointer"
                          >
                            {bill.billNo}
                          </button>
                          <span className="mt-0.5 text-[10px] text-[#475569]">
                            {bill.store || "Main Branch"}
                          </span>
                        </div>
                      </td>

                      {/* Date & Time */}
                      <td className="px-3.5 py-2 border-r border-[#dbe6f0] font-mono text-[#334155]">
                        <div className="text-[#0f172a] font-medium">
                          {new Date(bill.timestamp || bill.date).toLocaleDateString("en-IN")}
                        </div>
                        <div className="text-[10px] text-[#475569]">
                          {new Date(bill.timestamp || bill.date).toLocaleTimeString("en-IN", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </div>
                      </td>

                      {/* Customer */}
                      <td className="px-3.5 py-2 border-r border-[#dbe6f0] font-sans">
                        {bill.customer ? (
                          <div>
                            <div className="font-medium text-[#0f172a]">
                              {bill.customer.customerName}
                            </div>
                            <div className="text-[10px] text-[#475569] font-mono">
                              {bill.customer.mobile || "—"}
                            </div>
                          </div>
                        ) : (
                          <span className="text-[#64748b]">Walk-in Buyer</span>
                        )}
                      </td>

                      {/* Items */}
                      <td className="px-3.5 py-2 border-r border-[#dbe6f0] font-sans">
                        <div className="font-medium text-[#0f172a]">
                          {bill.itemCount} lines ({bill.totalQuantity} pcs)
                        </div>
                        <div className="text-[10px] text-[#475569] truncate max-w-[220px]">
                          {bill.items?.map((i) => i.title).join(", ") || "—"}
                        </div>
                      </td>

                      {/* Payment Mode */}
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

                      {/* Discount */}
                      <td className="px-3.5 py-2 border-r border-[#dbe6f0] font-mono">
                        {bill.discountAmount > 0 ? (
                          <span className="rounded-[3px] bg-[#f6dfe1] border border-[#e2b4b4] px-1.5 py-0.5 text-[10px] text-[#8b1e2b]">
                            -₹{formatCleanNumber(bill.discountAmount)}
                          </span>
                        ) : (
                          <span className="text-[#64748b]">—</span>
                        )}
                      </td>

                      {/* Net Amount */}
                      <td className="px-3.5 py-2 border-r border-[#dbe6f0] font-mono">
                        <div className={`font-medium ${bill.totalAmount < 0 ? "text-[#8b1e2b]" : "text-[#0e6b4c]"}`}>
                          {bill.totalAmount < 0
                            ? `-₹${formatCleanNumber(Math.abs(bill.totalAmount))}`
                            : formatCurrency(bill.totalAmount)}
                        </div>
                        {(bill.exchangeRefundAmount || (bill.totalAmount < 0 ? Math.abs(bill.totalAmount) : 0)) > 0 && (
                          <div className="text-[9.5px] font-sans text-[#8b1e2b]">
                            Refund: ₹{formatCleanNumber(bill.exchangeRefundAmount || Math.abs(bill.totalAmount))}
                          </div>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="px-3.5 py-2 text-right">
                        <div className="flex items-center justify-end gap-1 font-sans">
                          <button
                            onClick={() => printA4Invoice(bill)}
                            className="inline-flex items-center gap-1 rounded-[3px] border border-[#99d8b5] bg-[#eefcf3] hover:bg-[#ddf7ec] px-2 py-1 text-[10.5px] font-medium text-[#157444] transition-colors cursor-pointer"
                            title="Print A4 Tax Invoice"
                          >
                            <FileText className="h-3 w-3" />
                            <span>A4</span>
                          </button>
                          <button
                            onClick={() => printThermalReceipt(bill)}
                            className="inline-flex items-center gap-1 rounded-[3px] border border-[#cbd5e1] bg-white hover:bg-[#eef7fc] px-2 py-1 text-[10.5px] font-medium text-[#0f172a] transition-colors cursor-pointer"
                            title="Print Thermal 80mm Receipt"
                          >
                            <Printer className="h-3 w-3 text-[#475569]" />
                            <span>Print</span>
                          </button>
                          <button
                            onClick={() => setViewingBill(bill)}
                            className="rounded-[3px] p-1 text-[#475569] hover:text-[#b85418] hover:bg-[#eef7fc] transition-colors cursor-pointer"
                            title="View Bill Details"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          {isEditable && (
                            <button
                              onClick={() => {
                                setEditingBill(bill);
                                setEditNotes(bill.notes || "");
                                setEditPaymentMethod(bill.paymentMethod || "cash");
                              }}
                              className="rounded-[3px] p-1 text-[#475569] hover:text-[#b85418] hover:bg-[#eef7fc] transition-colors cursor-pointer"
                              title="Edit Bill"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {isEditable && (
                            <button
                              onClick={() => handleDeleteBill(bill.id, bill.billNo)}
                              disabled={deletingId === bill.id}
                              className="rounded-[3px] p-1 text-[#475569] hover:text-[#8b1e2b] hover:bg-[#f6dfe1] transition-colors cursor-pointer"
                              title="Delete / Void Bill"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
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

      {/* Pagination Footer — Matches CustomersView */}
      <div className="border-t border-[#cbd5e1] px-4 py-2 bg-[#f4f5f7] flex flex-wrap items-center justify-between gap-2 text-xs text-[#475569] font-mono shrink-0">
        <div className="flex flex-wrap items-center gap-3">
          <span>Page {safePage} of {totalPages}</span>
          <span className="text-[#cbd5e1]">|</span>
          <span>{PAGE_SIZE} rows / page</span>
          <span className="text-[#cbd5e1]">|</span>
          <span className="text-[#0e6b4c] font-medium">{filteredBills.length} total invoices</span>
        </div>

        <div className="flex items-center gap-1 font-sans">
          <button
            type="button"
            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
            disabled={safePage <= 1 || loading}
            className="flex items-center gap-1 rounded-[3px] border border-[#cbd5e1] bg-white px-2.5 py-1 text-xs font-medium text-[#334155] hover:bg-[#eef7fc] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            <span>Prev</span>
          </button>

          <span className="px-2 py-1 text-xs font-mono font-medium text-[#0f172a]">
            {safePage} / {totalPages}
          </span>

          <button
            type="button"
            onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
            disabled={safePage >= totalPages || loading}
            className="flex items-center gap-1 rounded-[3px] border border-[#cbd5e1] bg-white px-2.5 py-1 text-xs font-medium text-[#334155] hover:bg-[#eef7fc] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <span>Next</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* ================= MODAL: VIEW BILL DETAILS ================= */}
      {viewingBill && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4 animate-fadeIn">
          <div className="w-full max-w-2xl rounded-[3px] bg-white shadow-xl border border-[#cbd5e1] overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-5 py-3 border-b border-[#96410f] flex items-center justify-between bg-[#b85418] text-white">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-[3px] border border-[#d67a42] bg-[#9e4510] text-white">
                  <Receipt className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-medium text-white">
                    Bill Details — {viewingBill.billNo}
                  </h3>
                  <span className="text-[10px] text-white/85 font-mono">
                    {new Date(viewingBill.timestamp).toLocaleString("en-IN")}
                  </span>
                </div>
              </div>
              <button
                onClick={() => setViewingBill(null)}
                className="h-7 w-7 rounded-[3px] border border-[#d67a42] bg-[#9e4510] hover:bg-[#8a3a0c] flex items-center justify-center text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              {/* Customer & Store Card */}
              <div className="grid grid-cols-2 gap-3 p-3 rounded-[3px] border border-[#cbd5e1] bg-[#f8fafc]">
                <div>
                  <span className="text-[10px] font-medium text-[#991b1b] uppercase">Customer</span>
                  <div className="font-medium text-[#0f172a] mt-0.5">
                    {viewingBill.customer ? viewingBill.customer.customerName : "Walk-in Retail Buyer"}
                  </div>
                  {viewingBill.customer?.mobile && (
                    <div className="text-[#475569] font-mono">Mobile: {viewingBill.customer.mobile}</div>
                  )}
                </div>
                <div>
                  <span className="text-[10px] font-medium text-[#991b1b] uppercase">Payment & Store</span>
                  <div className="font-medium text-[#0e6b4c] uppercase mt-0.5">
                    Mode: {viewingBill.paymentMethod}
                  </div>
                  <div className="text-[#475569]">Store: {viewingBill.store || "Main Branch"}</div>
                </div>
              </div>

              {/* Line Items Table with Employee Attribution */}
              <div>
                <h4 className="font-medium text-[#991b1b] mb-2">Itemized Products & Attributed Staff:</h4>
                <div className="rounded-[3px] border border-[#cbd5e1] overflow-hidden">
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-[#83c7ed] border-b border-[#60acd6] text-[10px] uppercase font-medium text-[#0f172a]">
                      <tr>
                        <th className="p-2 border-r border-[#6eb8e1]">Item</th>
                        <th className="p-2 border-r border-[#6eb8e1]">Staff</th>
                        <th className="p-2 border-r border-[#6eb8e1] text-center">Qty</th>
                        <th className="p-2 border-r border-[#6eb8e1] text-right">MRP</th>
                        <th className="p-2 border-r border-[#6eb8e1] text-right">Rate</th>
                        <th className="p-2 border-r border-[#6eb8e1] text-right">Disc</th>
                        <th className="p-2 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#d8e3ec]">
                      {viewingBill.items?.map((item, idx) => {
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
                            key={item.id}
                            className={`${idx % 2 === 0 ? "bg-white" : "bg-[#eef7fc]"} hover:bg-[#dff1fb]`}
                          >
                            <td className="p-2 border-r border-[#e2e8f0]">
                              <div className={`font-medium ${isRet || isExc ? "text-[#8b1e2b]" : "text-[#0f172a]"}`}>
                                {isRet ? "[RETURN] " : isExc ? "[EXCHANGE] " : ""}
                                {!isRet && !isExc && item.employeeId ? `[${item.employeeId}] ` : ""}
                                {item.title}
                              </div>
                              <div className="text-[10px] text-[#64748b] font-mono">BC: {item.barcode || "—"}</div>
                            </td>
                            <td className="p-2 border-r border-[#e2e8f0]">
                              <span className="rounded-[3px] bg-[#ddf7ec] border border-[#99d8b5] px-2 py-0.5 text-[10px] font-mono font-medium text-[#0e6b4c]">
                                {item.employeeId || "—"}
                              </span>
                            </td>
                            <td className="p-2 border-r border-[#e2e8f0] text-center font-mono">{item.quantity}</td>
                            <td className="p-2 border-r border-[#e2e8f0] text-right font-mono text-[#64748b]">₹{formatCleanNumber(listUnit)}</td>
                            <td className="p-2 border-r border-[#e2e8f0] text-right font-mono">₹{formatCleanNumber(item.price)}</td>
                            <td className="p-2 border-r border-[#e2e8f0] text-right font-mono text-[#0e6b4c]">
                              {itemDisc > 0 ? `-₹${formatCleanNumber(itemDisc)}` : "₹0"}
                            </td>
                            <td className={`p-2 text-right font-mono font-medium ${item.total < 0 ? "text-[#8b1e2b]" : "text-[#0f172a]"}`}>
                              {item.total < 0 ? `-₹${formatCleanNumber(Math.abs(item.total))}` : `₹${formatCleanNumber(item.total)}`}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Total Calculation */}
              {(() => {
                const grossSubtotal =
                  typeof viewingBill.grossSubtotal === "number"
                    ? viewingBill.grossSubtotal
                    : (viewingBill.items || []).reduce((acc, it) => {
                        if (it.lineType === "return" || it.lineType === "exchange") return acc;
                        const q = Math.max(1, Number(it.quantity) || 1);
                        const lu =
                          typeof it.listPrice === "number" && it.listPrice > it.price
                            ? it.listPrice
                            : it.price;
                        return acc + lu * q;
                      }, 0);
                const itemDiscTotal = (viewingBill.items || []).reduce((acc, it) => {
                  if (it.lineType === "return" || it.lineType === "exchange") return acc;
                  const q = Math.max(1, Number(it.quantity) || 1);
                  const lu = typeof it.listPrice === "number" && it.listPrice > it.price ? it.listPrice : it.price;
                  return acc + Math.max(0, lu - it.price) * q + (Number(it.discount) || 0);
                }, 0);
                const itemAddDiscTotal = (viewingBill.items || []).reduce(
                  (acc, it) =>
                    it.lineType === "return" || it.lineType === "exchange"
                      ? acc
                      : acc + Math.max(0, Number(it.additionalDiscount) || 0),
                  0
                );
                const addDisc =
                  itemAddDiscTotal > 0
                    ? itemAddDiscTotal
                    : typeof viewingBill.additionalDiscountAmount === "number"
                      ? Math.max(0, viewingBill.additionalDiscountAmount)
                      : 0;
                const returnItemsLess =
                  (viewingBill.items || []).reduce(
                    (acc, it) => (it.lineType === "return" ? acc + Math.abs(Number(it.total) || 0) : acc),
                    0
                  ) ||
                  Number(viewingBill.returnDeductionAmount) ||
                  0;
                const exchangeItemsLess =
                  (viewingBill.items || []).reduce(
                    (acc, it) => (it.lineType === "exchange" ? acc + Math.abs(Number(it.total) || 0) : acc),
                    0
                  ) ||
                  Number(viewingBill.exchangeItemDeductionAmount) ||
                  0;
                const custDisc = Number(viewingBill.customerDiscountAmount) || 0;
                const couponDisc =
                  typeof viewingBill.couponDiscountAmount === "number"
                    ? viewingBill.couponDiscountAmount
                    : Math.max(0, (Number(viewingBill.discountAmount) || 0) - custDisc);
                const totalDisc = itemDiscTotal + addDisc + custDisc + couponDisc;
                return (
                  <div className="p-3 rounded-[3px] border border-[#99d8b5] bg-[#ddf7ec] space-y-1 text-right">
                    <div className="font-medium text-[#0f172a]">
                      Subtotal: ₹{formatCleanNumber(grossSubtotal)}
                    </div>
                    <div className="text-[#0e6b4c]">
                      Item Discount: {itemDiscTotal > 0 ? `-₹${formatCleanNumber(itemDiscTotal)}` : "₹0"}
                    </div>
                    <div className="text-[#0e6b4c]">
                      Additional Discount: {addDisc > 0 ? `-₹${formatCleanNumber(addDisc)}` : "₹0"}
                    </div>
                    <div className="text-[#0e6b4c]">
                      Customer Discount: {custDisc > 0 ? `-₹${formatCleanNumber(custDisc)}` : "₹0"}
                    </div>
                    <div className="text-[#0e6b4c]">
                      Coupon Discount{viewingBill.couponCode ? ` (${viewingBill.couponCode})` : ""}:{" "}
                      {couponDisc > 0 ? `-₹${formatCleanNumber(couponDisc)}` : "₹0"}
                    </div>
                    <div className="text-[#0e6b4c] font-medium">
                      Total Discount: {totalDisc > 0 ? `-₹${formatCleanNumber(totalDisc)}` : "₹0"}
                    </div>
                    {returnItemsLess > 0 && (
                      <div className="text-[#8b1e2b]">
                        Return Items Less: -₹{formatCleanNumber(returnItemsLess)}
                      </div>
                    )}
                    {exchangeItemsLess > 0 && (
                      <div className="text-[#312e81]">
                        Exchange Items Less: -₹{formatCleanNumber(exchangeItemsLess)}
                      </div>
                    )}
                    {(viewingBill.exchangeAmount || 0) > 0 && (
                      <div className="text-[#312e81]">
                        Exchange ({viewingBill.exchangeNo || viewingBill.exchangeBillNo || "Credit"}):{" "}
                        -₹{formatCleanNumber(viewingBill.exchangeAmount || 0)}
                      </div>
                    )}
                    <div className="pt-1 border-t border-[#99d8b5]">
                      <div className={`text-base font-medium ${viewingBill.totalAmount < 0 ? "text-[#8b1e2b]" : "text-[#0e6b4c]"}`}>
                        {viewingBill.totalAmount < 0 ? "Refund to Customer: " : "Net Payable: "}
                        {viewingBill.totalAmount < 0
                          ? `-₹${formatCleanNumber(Math.abs(viewingBill.totalAmount))}`
                          : formatCurrency(viewingBill.totalAmount)}
                      </div>
                      <div className={`text-[10px] ${viewingBill.totalAmount < 0 ? "text-[#8b1e2b]" : "text-[#0e6b4c]/80"}`}>
                        {viewingBill.totalAmount < 0
                          ? `(Cash Refunded to Customer: ₹${formatCleanNumber(Math.abs(viewingBill.totalAmount))})`
                          : "(Inclusive of all taxes)"}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>

            <div className="p-4 border-t border-[#cbd5e1] bg-[#f8fafc] flex justify-end gap-2">
              <button
                onClick={() => printThermalReceipt(viewingBill)}
                className="px-3 py-1.5 rounded-[3px] border border-[#cbd5e1] bg-white text-xs font-medium text-[#1e293b] hover:bg-[#f1f5f9] cursor-pointer"
              >
                Print Thermal Receipt
              </button>
              <button
                onClick={() => printA4Invoice(viewingBill)}
                className="px-3.5 py-1.5 rounded-[3px] border border-[#14532d] bg-[#15803d] hover:bg-[#166534] text-xs font-medium text-white cursor-pointer"
              >
                Print A4 Tax Invoice
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: EDIT BILL NOTES / PAYMENT ================= */}
      {editingBill && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4 animate-fadeIn">
          <div className="w-full max-w-md rounded-[3px] bg-white shadow-xl border border-[#cbd5e1] overflow-hidden">
            <div className="px-5 py-3 border-b border-[#96410f] flex items-center justify-between bg-[#b85418] text-white">
              <div className="flex items-center gap-2">
                <div className="flex h-7 w-7 items-center justify-center rounded-[3px] border border-[#d67a42] bg-[#9e4510] text-white">
                  <Edit3 className="h-3.5 w-3.5" />
                </div>
                <h3 className="text-sm font-medium text-white">Edit Invoice — {editingBill.billNo}</h3>
              </div>
              <button
                onClick={() => setEditingBill(null)}
                className="h-7 w-7 rounded-[3px] border border-[#d67a42] bg-[#9e4510] hover:bg-[#8a3a0c] flex items-center justify-center text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="p-5 space-y-4 text-xs">
              <div>
                <label className="block text-[#991b1b] font-medium mb-1">Payment Method</label>
                <SearchableDropdown
                  value={editPaymentMethod}
                  onChange={(val) => setEditPaymentMethod(val as "cash" | "upi" | "card" | "split")}
                  searchPlaceholder="Search payment method..."
                  options={[
                    { value: "cash", label: "Cash" },
                    { value: "upi", label: "UPI" },
                    { value: "card", label: "Card" },
                    { value: "split", label: "Split Tender" },
                  ]}
                />
              </div>

              <div>
                <label className="block text-[#991b1b] font-medium mb-1">Remarks / Internal Notes</label>
                <textarea
                  rows={3}
                  placeholder="Enter remarks or return policy notes..."
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full rounded-[3px] border border-[#cbd5e1] bg-white p-2 text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                />
              </div>

              <div className="pt-3 flex justify-end gap-2 border-t border-[#e2e8f0]">
                <button
                  type="button"
                  onClick={() => setEditingBill(null)}
                  className="px-4 py-2 rounded-[3px] border border-[#cbd5e1] bg-white text-[#1e293b] font-medium hover:bg-[#f1f5f9] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-4 py-2 rounded-[3px] border border-[#14532d] bg-[#15803d] hover:bg-[#166534] text-white font-medium disabled:opacity-50 cursor-pointer"
                >
                  {savingEdit ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
