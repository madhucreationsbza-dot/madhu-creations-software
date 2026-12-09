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
  Filter, 
  TrendingUp, 
  ShoppingBag, 
  CreditCard, 
  Banknote, 
  Smartphone, 
  Split, 
  RefreshCw, 
  ArrowLeft, 
  User, 
  X, 
  CheckCircle2, 
  Tag, 
  Store,
  Layers
} from "lucide-react";

export default function SalesManagerView() {
  const { canEdit } = useAuth();
  const isEditable = canEdit("/sales");
  const [bills, setBills] = useState<SettledBill[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [paymentFilter, setPaymentFilter] = useState<string>("all");
  const [dateFilter, setDateFilter] = useState<string>("");
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Modals
  const [viewingBill, setViewingBill] = useState<SettledBill | null>(null);
  const [editingBill, setEditingBill] = useState<SettledBill | null>(null);
  const [editNotes, setEditNotes] = useState<string>("");
  const [editPaymentMethod, setEditPaymentMethod] = useState<"cash" | "upi" | "card" | "split">("cash");
  const [savingEdit, setSavingEdit] = useState<boolean>(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Fetch settled bills
  const loadBills = async () => {
    setLoading(true);
    try {
      const coll = collection(db, "sales");
      const snap = await getDocs(query(coll, orderBy("timestamp", "desc")));
      const list: SettledBill[] = snap.docs.map((d) => ({
        ...d.data(),
        id: d.id,
      } as SettledBill));
      setBills(list);
    } catch (err) {
      console.error("Error loading sales bills:", err);
      setToast({ type: "error", message: "Failed to load settled bills." });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBills();
  }, []);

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

    // Date filter
    if (dateFilter) {
      const billDateStr = new Date(b.timestamp).toISOString().split("T")[0];
      if (billDateStr !== dateFilter) {
        return false;
      }
    }

    return true;
  });

  // Calculate KPIs
  const totalRevenue = filteredBills.reduce((acc, b) => acc + (b.totalAmount || 0), 0);
  const totalUnitsSold = filteredBills.reduce((acc, b) => acc + (b.totalQuantity || 0), 0);
  const averageBillValue = filteredBills.length > 0 ? totalRevenue / filteredBills.length : 0;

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
    <div className="flex flex-1 min-h-0 flex-col bg-zinc-50 font-sans text-zinc-900 select-none md:overflow-hidden">
      <Toast toast={toast} onClose={() => setToast(null)} />

      {/* Top Header Bar */}
      <div className="border-b border-zinc-200 bg-white px-4 sm:px-6 py-4 shrink-0">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <Link
              href="/pos"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 text-zinc-500 hover:bg-zinc-50 hover:text-zinc-900 transition-colors cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div>
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 border border-emerald-200">
                  <Receipt className="h-4 w-4" />
                </div>
                <h1 className="text-lg font-bold tracking-tight text-zinc-900">
                  Sales Manager & Invoices
                </h1>
                <span className="rounded bg-emerald-100 border border-emerald-200 px-2 py-0.5 text-[10px] font-mono font-semibold text-emerald-800">
                  SETTLED BILLS
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/sales/employee-sales"
              className="flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 shadow-xs cursor-pointer"
            >
              <User className="h-3.5 w-3.5 text-zinc-600" />
              <span>Employee Sales</span>
            </Link>

            <Link
              href="/pos"
              className="flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 shadow-xs cursor-pointer"
            >
              <ShoppingBag className="h-3.5 w-3.5" />
              <span>Open POS Terminal</span>
            </Link>

            <button
              onClick={loadBills}
              className="flex h-8 w-8 items-center justify-center rounded-md border border-zinc-200 text-zinc-500 hover:bg-zinc-50 cursor-pointer"
              title="Refresh"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>

        {/* Filter and Search Bar */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-zinc-100">
          <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
            {/* Search Input */}
            <div className="relative w-full sm:w-72">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                placeholder="Search Bill No, Customer, Mobile..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full rounded-md border border-zinc-200 bg-zinc-50/50 pl-8 pr-3 py-1.5 text-xs text-zinc-900 placeholder-zinc-400 focus:border-emerald-500 focus:bg-white focus:outline-hidden"
              />
            </div>

            {/* Payment Method Filter */}
            <div className="flex-1 min-w-[140px] sm:flex-none sm:w-44">
              <SearchableDropdown
                size="sm"
                value={paymentFilter}
                onChange={(val) => setPaymentFilter(val)}
                searchPlaceholder="Filter method..."
                options={[
                  { value: "all", label: "All Payment Methods" },
                  { value: "cash", label: "Cash Only" },
                  { value: "upi", label: "UPI Only" },
                  { value: "card", label: "Card Only" },
                  { value: "split", label: "Split Tender" },
                ]}
              />
            </div>

            {/* Date Filter */}
            <div className="flex-1 min-w-[140px] sm:flex-none sm:w-44">
              <CustomDateTimePicker
                mode="date"
                size="sm"
                value={dateFilter}
                onChange={(val) => setDateFilter(val)}
                placeholder="Filter by date..."
              />
            </div>
          </div>

          <span className="text-xs text-zinc-500 font-mono">
            Showing <strong className="text-zinc-800">{filteredBills.length}</strong> settled bills
          </span>
        </div>
      </div>

      {/* KPI Cards Ribbon */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 p-4 sm:p-6 pb-2 shrink-0">
        <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-2xs flex items-center justify-between">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">
              Total Sales Volume
            </div>
            <div className="text-xl font-extrabold text-emerald-700 font-mono mt-0.5">
              {formatCurrency(totalRevenue)}
            </div>
            <div className="text-[10px] text-zinc-400 mt-0.5">
              Across {filteredBills.length} invoices
            </div>
          </div>
          <div className="h-10 w-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
            <TrendingUp className="h-5 w-5" />
          </div>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-2xs flex items-center justify-between">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">
              Units Sold
            </div>
            <div className="text-xl font-extrabold text-zinc-900 font-mono mt-0.5">
              {totalUnitsSold} Pcs
            </div>
            <div className="text-[10px] text-zinc-400 mt-0.5">Products fulfilled at checkout</div>
          </div>
          <div className="h-10 w-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
            <ShoppingBag className="h-5 w-5" />
          </div>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-2xs flex items-center justify-between">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">
              Average Bill Value
            </div>
            <div className="text-xl font-extrabold text-zinc-900 font-mono mt-0.5">
              {formatCurrency(averageBillValue)}
            </div>
            <div className="text-[10px] text-zinc-400 mt-0.5">Mean checkout cart value</div>
          </div>
          <div className="h-10 w-10 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center">
            <Receipt className="h-5 w-5" />
          </div>
        </div>
      </div>

      {/* Settled Bills Table (Desktop) + Card List (Mobile) */}
      <div className="flex-1 md:overflow-y-auto px-4 sm:px-6 pb-6 pt-2">
        <div className="rounded-xl border border-zinc-200 bg-white shadow-2xs overflow-hidden">
          {loading ? (
            <div className="h-64 flex flex-col items-center justify-center gap-2">
              <RefreshCw className="h-6 w-6 animate-spin text-emerald-600" />
              <span className="text-xs text-zinc-500 font-mono">Loading settled sales bills...</span>
            </div>
          ) : filteredBills.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-center p-6 text-zinc-400">
              <Receipt className="h-8 w-8 text-zinc-300 mb-2" />
              <p className="text-xs font-semibold text-zinc-700">No Settled Bills Found</p>
              <p className="text-[11px] text-zinc-400 mt-0.5">
                Bills settled from the POS terminal will appear here automatically.
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Card-Based Bill List */}
              <div className="md:hidden p-3 space-y-3 bg-zinc-50/50">
                {filteredBills.map((bill) => (
                  <div
                    key={bill.id}
                    className="rounded-2xl border border-zinc-200 bg-white p-3.5 shadow-2xs space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-bold text-xs text-zinc-900">
                            {bill.billNo}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[9.5px] font-bold uppercase ${
                              bill.paymentMethod === "cash"
                                ? "bg-amber-100 text-amber-800"
                                : bill.paymentMethod === "upi"
                                ? "bg-blue-100 text-blue-800"
                                : bill.paymentMethod === "card"
                                ? "bg-purple-100 text-purple-800"
                                : "bg-emerald-100 text-emerald-800"
                            }`}
                          >
                            {bill.paymentMethod}
                          </span>
                        </div>
                        <div className="text-[10.5px] text-zinc-500 mt-0.5 font-mono">
                          {new Date(bill.timestamp || bill.date).toLocaleDateString("en-IN")} ·{" "}
                          {new Date(bill.timestamp || bill.date).toLocaleTimeString("en-IN", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono font-extrabold text-sm text-emerald-700">
                          {formatCurrency(bill.totalAmount)}
                        </div>
                        {bill.discountAmount > 0 && (
                          <div className="text-[10px] text-emerald-600 font-mono">
                            Disc: -₹{bill.discountAmount}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="rounded-xl bg-zinc-50 border border-zinc-100 px-3 py-2 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-zinc-800 truncate">
                          {bill.customer ? bill.customer.customerName : "Walk-in Buyer"}
                        </span>
                        <span className="text-[10.5px] font-mono text-zinc-500 shrink-0">
                          {bill.itemCount} lines • {bill.totalQuantity} pcs
                        </span>
                      </div>
                      {bill.items?.length > 0 && (
                        <div className="text-[10.5px] text-zinc-500 truncate">
                          {bill.items.map((i) => i.title).join(", ")}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-end gap-1.5 pt-1 border-t border-zinc-100">
                      <button
                        onClick={() => printA4Invoice(bill)}
                        className="flex items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1.5 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        <span>A4</span>
                      </button>
                      <button
                        onClick={() => printThermalReceipt(bill)}
                        className="flex items-center gap-1 rounded-lg bg-zinc-100 border border-zinc-200 px-2.5 py-1.5 text-[11px] font-bold text-zinc-800 hover:bg-zinc-200 cursor-pointer"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        <span>Print</span>
                      </button>
                      <button
                        onClick={() => setViewingBill(bill)}
                        className="rounded-lg border border-zinc-200 bg-white p-1.5 text-zinc-600 hover:bg-zinc-50 cursor-pointer"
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
                          className="rounded-lg border border-zinc-200 bg-white p-1.5 text-zinc-600 hover:text-blue-600 hover:bg-blue-50 cursor-pointer"
                          title="Edit Bill"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {isEditable && (
                        <button
                          onClick={() => handleDeleteBill(bill.id, bill.billNo)}
                          disabled={deletingId === bill.id}
                          className="rounded-lg border border-zinc-200 bg-white p-1.5 text-zinc-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                          title="Delete / Void Bill"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs">
              <thead className="bg-zinc-50/80 border-b border-zinc-200 text-zinc-600 uppercase font-semibold text-[10px] tracking-wider">
                <tr>
                  <th className="py-3 px-4">Invoice / Bill No</th>
                  <th className="py-3 px-4">Date & Time</th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Items</th>
                  <th className="py-3 px-4">Payment Mode</th>
                  <th className="py-3 px-4 text-right">Net Amount</th>
                  <th className="py-3 px-4 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200/80">
                {filteredBills.map((bill) => (
                  <tr key={bill.id} className="hover:bg-zinc-50/80 transition-colors">
                    {/* Bill No */}
                    <td className="py-3 px-4">
                      <div className="font-mono font-bold text-zinc-900">{bill.billNo}</div>
                      <div className="text-[10px] text-zinc-400">{bill.store || "Secunderabad"}</div>
                    </td>

                    {/* Date & Time */}
                    <td className="py-3 px-4">
                      <div className="text-zinc-800 font-medium">
                        {new Date(bill.timestamp || bill.date).toLocaleDateString("en-IN")}
                      </div>
                      <div className="text-[10px] text-zinc-400 font-mono">
                        {new Date(bill.timestamp || bill.date).toLocaleTimeString("en-IN", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </div>
                    </td>

                    {/* Customer */}
                    <td className="py-3 px-4">
                      {bill.customer ? (
                        <div>
                          <div className="font-semibold text-zinc-900">
                            {bill.customer.customerName}
                          </div>
                          <div className="text-[10px] text-zinc-500 font-mono">
                            {bill.customer.mobile}
                          </div>
                        </div>
                      ) : (
                        <span className="text-zinc-400 italic">Walk-in Buyer</span>
                      )}
                    </td>

                    {/* Items */}
                    <td className="py-3 px-4">
                      <div className="font-semibold text-zinc-800">
                        {bill.itemCount} lines ({bill.totalQuantity} pcs)
                      </div>
                      <div className="text-[10px] text-zinc-500 truncate max-w-xs">
                        {bill.items?.map((i) => i.title).join(", ")}
                      </div>
                    </td>

                    {/* Payment Mode */}
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                          bill.paymentMethod === "cash"
                            ? "bg-amber-100 text-amber-800"
                            : bill.paymentMethod === "upi"
                            ? "bg-blue-100 text-blue-800"
                            : bill.paymentMethod === "card"
                            ? "bg-purple-100 text-purple-800"
                            : "bg-emerald-100 text-emerald-800"
                        }`}
                      >
                        {bill.paymentMethod === "cash" && <Banknote className="h-3 w-3" />}
                        {bill.paymentMethod === "upi" && <Smartphone className="h-3 w-3" />}
                        {bill.paymentMethod === "card" && <CreditCard className="h-3 w-3" />}
                        {bill.paymentMethod === "split" && <Split className="h-3 w-3" />}
                        <span>{bill.paymentMethod}</span>
                      </span>
                    </td>

                    {/* Net Amount */}
                    <td className="py-3 px-4 text-right">
                      <div className="font-mono font-bold text-zinc-900 text-sm">
                        {formatCurrency(bill.totalAmount)}
                      </div>
                      {bill.discountAmount > 0 && (
                        <div className="text-[10px] text-emerald-700">
                          Disc: -₹{bill.discountAmount}
                        </div>
                      )}
                    </td>

                    {/* Actions: A4, Print, View, Edit, Delete */}
                    <td className="py-3 px-4 text-center">
                      <div className="flex items-center justify-center gap-1">
                        {/* A4 Tax Invoice Print */}
                        <button
                          onClick={() => printA4Invoice(bill)}
                          className="flex items-center gap-1 rounded bg-emerald-50 border border-emerald-200 px-2 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 cursor-pointer shadow-2xs"
                          title="Print A4 Tax Invoice"
                        >
                          <FileText className="h-3.5 w-3.5 text-emerald-700" />
                          <span>A4</span>
                        </button>

                        {/* Thermal POS Receipt Print */}
                        <button
                          onClick={() => printThermalReceipt(bill)}
                          className="flex items-center gap-1 rounded bg-zinc-100 border border-zinc-200 px-2 py-1 text-[11px] font-bold text-zinc-800 hover:bg-zinc-200 cursor-pointer shadow-2xs"
                          title="Print Thermal 80mm Receipt"
                        >
                          <Printer className="h-3.5 w-3.5 text-zinc-700" />
                          <span>Print</span>
                        </button>

                        {/* View Full Bill */}
                        <button
                          onClick={() => setViewingBill(bill)}
                          className="h-7 w-7 rounded flex items-center justify-center text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 cursor-pointer"
                          title="View Bill Details"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>

                        {/* Edit Bill Notes / Payment Mode */}
                        {isEditable && (
                          <button
                            onClick={() => {
                              setEditingBill(bill);
                              setEditNotes(bill.notes || "");
                              setEditPaymentMethod(bill.paymentMethod || "cash");
                            }}
                            className="h-7 w-7 rounded flex items-center justify-center text-zinc-500 hover:text-blue-600 hover:bg-blue-50 cursor-pointer"
                            title="Edit Bill"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                        )}

                        {/* Delete Bill */}
                        {isEditable && (
                          <button
                            onClick={() => handleDeleteBill(bill.id, bill.billNo)}
                            disabled={deletingId === bill.id}
                            className="h-7 w-7 rounded flex items-center justify-center text-zinc-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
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
      </div>

      {/* ================= MODAL: VIEW BILL DETAILS ================= */}
      {viewingBill && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-fadeIn">
          <div className="w-full max-w-2xl rounded-2xl bg-white shadow-2xl border border-zinc-200 overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-5 py-4 border-b border-zinc-200 flex items-center justify-between bg-zinc-50">
              <div className="flex items-center gap-2">
                <Receipt className="h-5 w-5 text-emerald-600" />
                <div>
                  <h3 className="text-sm font-bold text-zinc-900">
                    Bill Details — {viewingBill.billNo}
                  </h3>
                  <span className="text-[10px] text-zinc-500 font-mono">
                    {new Date(viewingBill.timestamp).toLocaleString("en-IN")}
                  </span>
                </div>
              </div>
              <button
                onClick={() => setViewingBill(null)}
                className="h-7 w-7 rounded-lg hover:bg-zinc-200 flex items-center justify-center text-zinc-500 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              {/* Customer & Store Card */}
              <div className="grid grid-cols-2 gap-3 p-3 rounded-xl border border-zinc-200 bg-zinc-50">
                <div>
                  <span className="text-[10px] font-bold text-zinc-400 uppercase">Customer</span>
                  <div className="font-bold text-zinc-900 mt-0.5">
                    {viewingBill.customer ? viewingBill.customer.customerName : "Walk-in Retail Buyer"}
                  </div>
                  {viewingBill.customer?.mobile && (
                    <div className="text-zinc-600 font-mono">Mobile: {viewingBill.customer.mobile}</div>
                  )}
                </div>
                <div>
                  <span className="text-[10px] font-bold text-zinc-400 uppercase">Payment & Store</span>
                  <div className="font-bold text-emerald-700 uppercase mt-0.5">
                    Mode: {viewingBill.paymentMethod}
                  </div>
                  <div className="text-zinc-600">Store: {viewingBill.store || "Main Branch"}</div>
                </div>
              </div>

              {/* Line Items Table with Employee Attribution */}
              <div>
                <h4 className="font-bold text-zinc-800 mb-2">Itemized Products & Attributed Staff:</h4>
                <div className="rounded-lg border border-zinc-200 overflow-hidden">
                  <table className="w-full text-left">
                    <thead className="bg-zinc-100 text-[10px] uppercase font-semibold text-zinc-600">
                      <tr>
                        <th className="p-2">Item</th>
                        <th className="p-2">Staff</th>
                        <th className="p-2 text-center">Qty</th>
                        <th className="p-2 text-right">MRP</th>
                        <th className="p-2 text-right">Rate</th>
                        <th className="p-2 text-right">Disc</th>
                        <th className="p-2 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-200">
                      {viewingBill.items?.map((item) => {
                        const qty = Math.max(1, Number(item.quantity) || 1);
                        const listUnit =
                          typeof item.listPrice === "number" && item.listPrice > 0
                            ? item.listPrice
                            : item.price;
                        const itemDisc =
                          Math.max(0, listUnit - item.price) * qty + (Number(item.discount) || 0);
                        return (
                          <tr key={item.id}>
                            <td className="p-2">
                              <div className="font-semibold text-zinc-900">
                                {item.employeeId ? `[${item.employeeId}] ` : ""}
                                {item.title}
                              </div>
                              <div className="text-[10px] text-zinc-400 font-mono">BC: {item.barcode || "—"}</div>
                            </td>
                            <td className="p-2">
                              <span className="rounded bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-mono font-semibold text-emerald-800">
                                {item.employeeId || "—"}
                              </span>
                            </td>
                            <td className="p-2 text-center font-mono">{item.quantity}</td>
                            <td className="p-2 text-right font-mono text-zinc-500">₹{formatCleanNumber(listUnit)}</td>
                            <td className="p-2 text-right font-mono">₹{formatCleanNumber(item.price)}</td>
                            <td className="p-2 text-right font-mono text-emerald-700">
                              {itemDisc > 0 ? `-₹${formatCleanNumber(itemDisc)}` : "₹0"}
                            </td>
                            <td className="p-2 text-right font-mono font-bold">₹{formatCleanNumber(item.total)}</td>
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
                  typeof viewingBill.grossSubtotal === "number" && viewingBill.grossSubtotal > 0
                    ? viewingBill.grossSubtotal
                    : (viewingBill.items || []).reduce((acc, it) => {
                        const q = Math.max(1, Number(it.quantity) || 1);
                        const lu =
                          typeof it.listPrice === "number" && it.listPrice > it.price
                            ? it.listPrice
                            : it.price;
                        return acc + lu * q;
                      }, 0);
                const itemDiscTotal = (viewingBill.items || []).reduce((acc, it) => {
                  const q = Math.max(1, Number(it.quantity) || 1);
                  const lu = typeof it.listPrice === "number" && it.listPrice > it.price ? it.listPrice : it.price;
                  return acc + Math.max(0, lu - it.price) * q + (Number(it.discount) || 0);
                }, 0);
                const custDisc = Number(viewingBill.customerDiscountAmount) || 0;
                const couponDisc =
                  typeof viewingBill.couponDiscountAmount === "number"
                    ? viewingBill.couponDiscountAmount
                    : Math.max(0, (Number(viewingBill.discountAmount) || 0) - custDisc);
                const totalDisc = itemDiscTotal + custDisc + couponDisc;
                return (
                  <div className="p-3 rounded-xl border border-zinc-200 bg-zinc-50 space-y-1 text-right">
                    <div className="font-semibold text-zinc-800">
                      Subtotal: ₹{formatCleanNumber(grossSubtotal)}
                    </div>
                    <div className="text-emerald-700">
                      Item Discount: {itemDiscTotal > 0 ? `-₹${formatCleanNumber(itemDiscTotal)}` : "₹0"}
                    </div>
                    <div className="text-emerald-700">
                      Customer Discount: {custDisc > 0 ? `-₹${formatCleanNumber(custDisc)}` : "₹0"}
                    </div>
                    <div className="text-emerald-700">
                      Coupon Discount{viewingBill.couponCode ? ` (${viewingBill.couponCode})` : ""}:{" "}
                      {couponDisc > 0 ? `-₹${formatCleanNumber(couponDisc)}` : "₹0"}
                    </div>
                    <div className="text-emerald-800 font-semibold">
                      Total Discount: {totalDisc > 0 ? `-₹${formatCleanNumber(totalDisc)}` : "₹0"}
                    </div>
                    <div className="pt-1 border-t border-zinc-200">
                      <div className="text-base font-extrabold text-emerald-800">
                        Net Payable: {formatCurrency(viewingBill.totalAmount)}
                      </div>
                      <div className="text-[10px] text-zinc-500">(Inclusive of all taxes)</div>
                    </div>
                  </div>
                );
              })()}
            </div>

            <div className="p-4 border-t border-zinc-200 bg-zinc-50 flex justify-end gap-2">
              <button
                onClick={() => printThermalReceipt(viewingBill)}
                className="px-3 py-1.5 rounded-lg border border-zinc-300 text-xs font-semibold text-zinc-800 hover:bg-white cursor-pointer"
              >
                Print Thermal Receipt
              </button>
              <button
                onClick={() => printA4Invoice(viewingBill)}
                className="px-3.5 py-1.5 rounded-lg bg-emerald-600 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer shadow-xs"
              >
                Print A4 Tax Invoice
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: EDIT BILL NOTES / PAYMENT ================= */}
      {editingBill && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-fadeIn">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-zinc-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-200 flex items-center justify-between bg-zinc-50">
              <div className="flex items-center gap-2">
                <Edit3 className="h-4 w-4 text-emerald-600" />
                <h3 className="text-sm font-bold text-zinc-900">Edit Invoice — {editingBill.billNo}</h3>
              </div>
              <button
                onClick={() => setEditingBill(null)}
                className="h-7 w-7 rounded-lg hover:bg-zinc-200 flex items-center justify-center text-zinc-500 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="p-5 space-y-4 text-xs">
              <div>
                <label className="block text-zinc-700 font-semibold mb-1">Payment Method</label>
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
                <label className="block text-zinc-700 font-semibold mb-1">Remarks / Internal Notes</label>
                <textarea
                  rows={3}
                  placeholder="Enter remarks or return policy notes..."
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full rounded-lg border border-zinc-300 p-2 text-zinc-900 focus:border-emerald-500 focus:outline-hidden"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2 border-t border-zinc-100">
                <button
                  type="button"
                  onClick={() => setEditingBill(null)}
                  className="px-4 py-2 rounded-lg border border-zinc-300 text-zinc-700 font-semibold hover:bg-zinc-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-4 py-2 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700 disabled:opacity-50 cursor-pointer shadow-xs"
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
