"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import Link from "next/link";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/components/AuthContext";
import SearchableDropdown from "@/components/SearchableDropdown";
import ReturnExchangeModal from "@/components/ReturnExchangeModal";
import Toast, { type ToastMessage } from "@/components/Toast";
import { formatCurrency, sanitizeForFirestore, type SettledBill } from "@/lib/salesTypes";
import {
  EXCHANGE_REASONS,
  RETURN_REASONS,
  adjustItemsStock,
  computeStockDeltas,
  generateExchangeNumber,
  generateReturnNumber,
  getActiveStoreLabel,
  restoreItemsToStock,
  type ExchangeRecord,
  type ReturnExchangeLineItem,
  type ReturnRecord,
} from "@/lib/returnsExchanges";
import {
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  CheckCircle2,
  Edit3,
  Eye,
  Minus,
  PackageCheck,
  Plus,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  ShoppingCart,
  Trash2,
  User,
  X,
} from "lucide-react";

interface ReturnExchangeManagerViewProps {
  mode: "return" | "exchange";
}

interface BillItemSelection {
  checked: boolean;
  quantity: number;
}

export default function ReturnExchangeManagerView({ mode }: ReturnExchangeManagerViewProps) {
  const isExchange = mode === "exchange";
  const pageRoute = isExchange ? "/exchanges" : "/returns";
  const { canEdit } = useAuth();
  const isEditable = canEdit(pageRoute);

  const [returnsList, setReturnsList] = useState<ReturnRecord[]>([]);
  const [exchangesList, setExchangesList] = useState<ExchangeRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // List filters
  const [listSearch, setListSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "available" | "redeemed">("all");

  // View Details & Delete Modals
  const [viewingRecord, setViewingRecord] = useState<ReturnRecord | ExchangeRecord | null>(null);
  const [deletingRecord, setDeletingRecord] = useState<ReturnRecord | ExchangeRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Simple Return/Exchange Modal & Edit Modal
  const [quickModalOpen, setQuickModalOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<ReturnRecord | ExchangeRecord | null>(null);
  const [billSearch, setBillSearch] = useState("");
  const [billsLoading, setBillsLoading] = useState(false);
  const [allBills, setAllBills] = useState<SettledBill[]>([]);
  const [selectedBill, setSelectedBill] = useState<SettledBill | null>(null);
  const [itemSelections, setItemSelections] = useState<Record<string, BillItemSelection>>({});
  const [reason, setReason] = useState(
    isExchange ? EXCHANGE_REASONS[0] : RETURN_REASONS[0]
  );
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const fetchRecords = useCallback(async () => {
    const targetCol = isExchange ? "exchanges" : "returns";
    const [primarySnap, otherSnap] = await Promise.all([
      getDocs(query(collection(db, targetCol), orderBy("timestamp", "desc"), limit(200))),
      getDocs(
        query(
          collection(db, isExchange ? "returns" : "exchanges"),
          orderBy("timestamp", "desc"),
          limit(200)
        )
      ),
    ]);

    if (isExchange) {
      setExchangesList(
        primarySnap.docs.map((d) => ({
          ...(d.data() as ExchangeRecord),
          id: d.id,
        }))
      );
      setReturnsList(
        otherSnap.docs.map((d) => ({
          ...(d.data() as ReturnRecord),
          id: d.id,
        }))
      );
    } else {
      setReturnsList(
        primarySnap.docs.map((d) => ({
          ...(d.data() as ReturnRecord),
          id: d.id,
        }))
      );
      setExchangesList(
        otherSnap.docs.map((d) => ({
          ...(d.data() as ExchangeRecord),
          id: d.id,
        }))
      );
    }
  }, [isExchange]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await fetchRecords();
      } catch (err) {
        console.error("Failed to load return/exchange records:", err);
        if (active) {
          setToast({
            type: "error",
            message: `Failed to load ${isExchange ? "exchanges" : "returns"}.`,
          });
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [fetchRecords, isExchange]);

  const handleRefresh = async () => {
    setLoading(true);
    try {
      await fetchRecords();
      setToast({
        type: "info",
        message: `${isExchange ? "Exchanges" : "Returns"} refreshed`,
      });
    } catch (err) {
      console.error("Refresh failed:", err);
      setToast({ type: "error", message: "Refresh failed." });
    } finally {
      setLoading(false);
    }
  };

  // Compute already-returned & already-exchanged qty per (billId, lineId) excluding the currently edited record
  const usedQtyByBillLine = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of returnsList) {
      if (editingRecord && editingRecord.id === r.id && !("exchangeNo" in editingRecord)) continue;
      for (const item of r.items || []) {
        const k = `${r.billId}__${item.lineId}`;
        map.set(k, (map.get(k) || 0) + (Number(item.quantity) || 0));
      }
    }
    for (const ex of exchangesList) {
      if (editingRecord && editingRecord.id === ex.id && "exchangeNo" in editingRecord) continue;
      for (const item of ex.items || []) {
        const k = `${ex.billId}__${item.lineId}`;
        map.set(k, (map.get(k) || 0) + (Number(item.quantity) || 0));
      }
    }
    return map;
  }, [editingRecord, exchangesList, returnsList]);

  const openAddModal = () => {
    if (!isEditable) return;
    setQuickModalOpen(true);
  };

  const openEditModal = async (record: ReturnRecord | ExchangeRecord) => {
    if (!isEditable) return;
    setEditingRecord(record);
    setModalOpen(true);
    setReason(record.reason || (isExchange ? EXCHANGE_REASONS[0] : RETURN_REASONS[0]));
    setNotes(record.notes || "");

    // Resolve original bill so full line items & remaining limits are accurate
    let bill: SettledBill | null = allBills.find((b) => b.id === record.billId) || null;
    if (!bill && record.billId) {
      setBillsLoading(true);
      try {
        const snap = await getDoc(doc(db, "sales", record.billId));
        if (snap.exists()) {
          bill = { ...(snap.data() as SettledBill), id: snap.id };
        }
      } catch (err) {
        console.warn("Could not fetch original bill for edit:", err);
      } finally {
        setBillsLoading(false);
      }
    }

    // Fallback synthesized bill if original sale doc was removed
    if (!bill) {
      bill = {
        id: record.billId || record.id,
        billNo: record.billNo,
        date: record.createdAt,
        timestamp: record.timestamp,
        customer: {
          id: record.customerId,
          customerCode: record.customerCode,
          customerName: record.customerName,
          mobile: record.customerMobile,
        },
        items: record.items.map((i) => ({
          id: i.lineId,
          productId: i.productId,
          variantId: i.variantId,
          title: i.title,
          barcode: i.barcode,
          price: i.unitPrice,
          quantity: i.purchasedQuantity || i.quantity,
          discount: 0,
          total: (i.purchasedQuantity || i.quantity) * i.unitPrice,
          employeeDocId: "",
          employeeId: "",
          employeeName: "",
        })),
        itemCount: record.items.length,
        totalQuantity: record.items.reduce(
          (s, i) => s + (i.purchasedQuantity || i.quantity),
          0
        ),
        subtotal: record.items.reduce(
          (s, i) => s + (i.purchasedQuantity || i.quantity) * i.unitPrice,
          0
        ),
        discountAmount: 0,
        taxAmount: 0,
        totalAmount: 0,
        paymentMethod: "cash",
        status: "completed",
        store: record.store,
      };
    }

    setSelectedBill(bill);
    const existingByLine = new Map(record.items.map((i) => [i.lineId, i.quantity]));
    const prefilled: Record<string, BillItemSelection> = {};
    for (const item of bill.items || []) {
      const existingQty = existingByLine.get(item.id);
      if (existingQty && existingQty > 0) {
        prefilled[item.id] = { checked: true, quantity: existingQty };
      } else {
        prefilled[item.id] = { checked: false, quantity: 1 };
      }
    }
    setItemSelections(prefilled);
  };

  const handleSearchBillsClick = async () => {
    setBillsLoading(true);
    try {
      const snap = await getDocs(
        query(collection(db, "sales"), orderBy("timestamp", "desc"), limit(250))
      );
      const list = snap.docs.map((d) => ({
        ...(d.data() as SettledBill),
        id: d.id,
      }));
      setAllBills(list);
    } catch (err) {
      console.error("Bill search failed:", err);
      setToast({ type: "error", message: "Could not search bills." });
    } finally {
      setBillsLoading(false);
    }
  };

  const filteredBills = useMemo(() => {
    const q = billSearch.trim().toLowerCase();
    if (!q) return allBills.slice(0, 12);
    return allBills
      .filter((bill) => {
        const matchBill = bill.billNo?.toLowerCase().includes(q);
        const matchName = bill.customer?.customerName?.toLowerCase().includes(q);
        const matchMobile = bill.customer?.mobile?.toLowerCase().includes(q);
        const matchItem = bill.items?.some(
          (i) => i.title?.toLowerCase().includes(q) || i.barcode?.toLowerCase().includes(q)
        );
        return Boolean(matchBill || matchName || matchMobile || matchItem);
      })
      .slice(0, 20);
  }, [allBills, billSearch]);

  const handleSelectBill = (bill: SettledBill) => {
    setSelectedBill(bill);
    const init: Record<string, BillItemSelection> = {};
    for (const item of bill.items || []) {
      const used = usedQtyByBillLine.get(`${bill.id}__${item.id}`) || 0;
      const avail = Math.max(0, (Number(item.quantity) || 0) - used);
      init[item.id] = {
        checked: false,
        quantity: avail > 0 ? 1 : 0,
      };
    }
    setItemSelections(init);
  };

  const toggleBillItem = (lineId: string, maxAvail: number) => {
    if (maxAvail <= 0) return;
    setItemSelections((prev) => {
      const cur = prev[lineId] || { checked: false, quantity: 1 };
      return {
        ...prev,
        [lineId]: {
          checked: !cur.checked,
          quantity: cur.quantity > 0 ? cur.quantity : 1,
        },
      };
    });
  };

  const updateBillItemQty = (lineId: string, nextQty: number, maxAvail: number) => {
    const clamped = Math.max(1, Math.min(maxAvail, nextQty));
    setItemSelections((prev) => ({
      ...prev,
      [lineId]: {
        checked: true,
        quantity: clamped,
      },
    }));
  };

  const selectedLineItems: ReturnExchangeLineItem[] = useMemo(() => {
    if (!selectedBill) return [];
    const out: ReturnExchangeLineItem[] = [];
    for (const item of selectedBill.items || []) {
      const sel = itemSelections[item.id];
      if (!sel || !sel.checked || sel.quantity <= 0) continue;
      const unitPrice =
        item.quantity > 0 && item.total > 0
          ? Number((item.total / item.quantity).toFixed(2))
          : Number(item.price || 0);
      out.push({
        lineId: item.id,
        productId: item.productId || "",
        ...(item.variantId ? { variantId: item.variantId } : {}),
        title: item.title || "Item",
        barcode: item.barcode || "",
        quantity: sel.quantity,
        purchasedQuantity: Number(item.quantity) || 1,
        unitPrice,
        lineTotal: Number((unitPrice * sel.quantity).toFixed(2)),
      });
    }
    return out;
  }, [itemSelections, selectedBill]);

  const selectedTotalQty = selectedLineItems.reduce((s, i) => s + i.quantity, 0);
  const selectedTotalValue = Number(
    selectedLineItems.reduce((s, i) => s + i.lineTotal, 0).toFixed(2)
  );

  const handleSaveRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isEditable) return;
    if (!selectedBill) {
      setToast({ type: "error", message: "Please search and select a bill first." });
      return;
    }
    if (selectedLineItems.length === 0) {
      setToast({
        type: "error",
        message: `Select at least one item to ${isExchange ? "exchange" : "return"}.`,
      });
      return;
    }
    if (!reason.trim()) {
      setToast({ type: "error", message: "Please select a reason." });
      return;
    }

    setSaving(true);
    try {
      const storeLabel = selectedBill.store || getActiveStoreLabel();
      const nowIso = new Date().toISOString();
      const nowTs = Date.now();

      if (editingRecord) {
        const deltas = computeStockDeltas(editingRecord.items || [], selectedLineItems);
        const stockRes =
          deltas.length > 0
            ? await adjustItemsStock(deltas, storeLabel)
            : { updatedProducts: 0, netUnitsDelta: 0 };

        if (isExchange) {
          const refNo = "exchangeNo" in editingRecord ? editingRecord.exchangeNo : "";
          await updateDoc(
            doc(db, "exchanges", editingRecord.id),
            sanitizeForFirestore({
              items: selectedLineItems,
              totalQuantity: selectedTotalQty,
              exchangeValue: selectedTotalValue,
              reason: reason.trim(),
              notes: notes.trim(),
              updatedAt: nowIso,
            })
          );
          await fetchRecords();
          setModalOpen(false);
          setEditingRecord(null);
          const deltaLabel =
            stockRes.netUnitsDelta === 0
              ? "stock unchanged"
              : `${stockRes.netUnitsDelta > 0 ? `+${stockRes.netUnitsDelta}` : stockRes.netUnitsDelta} stock synced`;
          setToast({
            type: "success",
            message: `Exchange ${refNo} updated (${formatCurrency(selectedTotalValue)}, ${deltaLabel}).`,
          });
        } else {
          const refNo = "returnNo" in editingRecord ? editingRecord.returnNo : "";
          await updateDoc(
            doc(db, "returns", editingRecord.id),
            sanitizeForFirestore({
              items: selectedLineItems,
              totalQuantity: selectedTotalQty,
              totalAmount: selectedTotalValue,
              reason: reason.trim(),
              notes: notes.trim(),
              updatedAt: nowIso,
            })
          );
          await fetchRecords();
          setModalOpen(false);
          setEditingRecord(null);
          const deltaLabel =
            stockRes.netUnitsDelta === 0
              ? "stock unchanged"
              : `${stockRes.netUnitsDelta > 0 ? `+${stockRes.netUnitsDelta}` : stockRes.netUnitsDelta} stock synced`;
          setToast({
            type: "success",
            message: `Return ${refNo} updated (${deltaLabel}).`,
          });
        }
        return;
      }

      // Create Mode: add returned / exchanged items back to stock
      const stockRes = await restoreItemsToStock(selectedLineItems, storeLabel);

      if (isExchange) {
        const exchangeNo = generateExchangeNumber();
        const payload = sanitizeForFirestore({
          exchangeNo,
          billId: selectedBill.id,
          billNo: selectedBill.billNo,
          customerId: selectedBill.customer?.id || "",
          customerCode: selectedBill.customer?.customerCode || "",
          customerName: selectedBill.customer?.customerName || "Walk-in Retail Buyer",
          customerMobile: selectedBill.customer?.mobile || "",
          store: storeLabel,
          items: selectedLineItems,
          totalQuantity: selectedTotalQty,
          exchangeValue: selectedTotalValue,
          reason: reason.trim(),
          notes: notes.trim(),
          stockRestored: true,
          status: "available" as const,
          createdAt: nowIso,
          timestamp: nowTs,
          serverCreated: serverTimestamp(),
        });

        await addDoc(collection(db, "exchanges"), payload);
        await fetchRecords();
        setModalOpen(false);
        setToast({
          type: "success",
          message: `Exchange ${exchangeNo} saved! Credit ${formatCurrency(selectedTotalValue)} ready for POS & +${stockRes.restoredUnits || selectedTotalQty} added to stock.`,
        });
      } else {
        const returnNo = generateReturnNumber();
        const payload = sanitizeForFirestore({
          returnNo,
          billId: selectedBill.id,
          billNo: selectedBill.billNo,
          customerId: selectedBill.customer?.id || "",
          customerCode: selectedBill.customer?.customerCode || "",
          customerName: selectedBill.customer?.customerName || "Walk-in Retail Buyer",
          customerMobile: selectedBill.customer?.mobile || "",
          store: storeLabel,
          items: selectedLineItems,
          totalQuantity: selectedTotalQty,
          totalAmount: selectedTotalValue,
          reason: reason.trim(),
          notes: notes.trim(),
          stockRestored: true,
          createdAt: nowIso,
          timestamp: nowTs,
          serverCreated: serverTimestamp(),
        });

        await addDoc(collection(db, "returns"), payload);
        await fetchRecords();
        setModalOpen(false);
        setToast({
          type: "success",
          message: `Return ${returnNo} saved! +${stockRes.restoredUnits || selectedTotalQty} unit(s) added back to stock.`,
        });
      }
    } catch (err) {
      console.error("Save error:", err);
      setToast({
        type: "error",
        message: `Failed to save ${isExchange ? "exchange" : "return"}.`,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingRecord || !isEditable) return;
    setDeleting(true);
    try {
      const colName = isExchange ? "exchanges" : "returns";
      const refNo =
        "exchangeNo" in deletingRecord ? deletingRecord.exchangeNo : deletingRecord.returnNo;

      await deleteDoc(doc(db, colName, deletingRecord.id));

      if (deletingRecord.stockRestored && Array.isArray(deletingRecord.items)) {
        await adjustItemsStock(
          deletingRecord.items.map((item) => ({
            productId: item.productId,
            ...(item.variantId ? { variantId: item.variantId } : {}),
            quantityDelta: -(Number(item.quantity) || 0),
          })),
          deletingRecord.store || getActiveStoreLabel()
        );
      }

      if (viewingRecord?.id === deletingRecord.id) {
        setViewingRecord(null);
      }
      setDeletingRecord(null);
      await fetchRecords();
      setToast({
        type: "success",
        message: `Deleted ${refNo} and reversed stock adjustment (-${deletingRecord.totalQuantity} pcs).`,
      });
    } catch (err) {
      console.error("Delete failed:", err);
      setToast({
        type: "error",
        message: `Failed to delete ${isExchange ? "exchange" : "return"}.`,
      });
    } finally {
      setDeleting(false);
    }
  };

  // Filtered table rows
  const filteredReturns = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    if (!q) return returnsList;
    return returnsList.filter(
      (r) =>
        r.returnNo?.toLowerCase().includes(q) ||
        r.billNo?.toLowerCase().includes(q) ||
        r.customerName?.toLowerCase().includes(q) ||
        r.customerMobile?.toLowerCase().includes(q) ||
        r.reason?.toLowerCase().includes(q) ||
        r.items?.some((i) => i.title?.toLowerCase().includes(q) || i.barcode?.includes(q))
    );
  }, [listSearch, returnsList]);

  const filteredExchanges = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    return exchangesList.filter((ex) => {
      if (statusFilter !== "all" && ex.status !== statusFilter) return false;
      if (!q) return true;
      return (
        ex.exchangeNo?.toLowerCase().includes(q) ||
        ex.billNo?.toLowerCase().includes(q) ||
        ex.customerName?.toLowerCase().includes(q) ||
        ex.customerMobile?.toLowerCase().includes(q) ||
        ex.reason?.toLowerCase().includes(q) ||
        ex.items?.some((i) => i.title?.toLowerCase().includes(q) || i.barcode?.includes(q))
      );
    });
  }, [exchangesList, listSearch, statusFilter]);

  const activeRows = isExchange ? filteredExchanges : filteredReturns;

  // KPIs
  const totalReturnValue = returnsList.reduce((s, r) => s + (r.totalAmount || 0), 0);
  const totalReturnUnits = returnsList.reduce((s, r) => s + (r.totalQuantity || 0), 0);

  const availableExchanges = exchangesList.filter((e) => e.status === "available");
  const redeemedExchanges = exchangesList.filter((e) => e.status === "redeemed");
  const totalExchangeValue = exchangesList.reduce((s, e) => s + (e.exchangeValue || 0), 0);
  const totalExchangeUnits = exchangesList.reduce((s, e) => s + (e.totalQuantity || 0), 0);

  return (
    <div className="flex flex-col min-h-0 md:h-full bg-zinc-50/40 font-sans">
      <Toast toast={toast} onClose={() => setToast(null)} />

      {/* Header */}
      <div className="border-b border-zinc-200 bg-white px-4 sm:px-6 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 border border-emerald-200 text-[#107548]">
              {isExchange ? (
                <ArrowLeftRight className="h-5 w-5" />
              ) : (
                <RotateCcw className="h-5 w-5" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold text-zinc-900 tracking-tight">
                  {isExchange ? "Exchanges Manager" : "Returns Manager"}
                </h1>
                <span className="rounded-full bg-zinc-100 border border-zinc-200 px-2 py-0.5 text-[10px] font-mono font-semibold text-zinc-700">
                  {activeRows.length} {isExchange ? "exchanges" : "returns"}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/returns/report"
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 transition-colors cursor-pointer"
            >
              <BarChart3 className="h-3.5 w-3.5 text-[#107548]" />
              <span>Report</span>
            </Link>
            <Link
              href={isExchange ? "/returns" : "/exchanges"}
              className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 transition-colors cursor-pointer"
            >
              {isExchange ? "View Returns" : "View Exchanges"}
            </Link>
            {isExchange && (
              <Link
                href="/pos"
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-[#107548] hover:bg-emerald-100 transition-colors cursor-pointer"
              >
                <ShoppingCart className="h-3.5 w-3.5" />
                <span>Open POS Billing</span>
              </Link>
            )}
            <button
              type="button"
              onClick={() => void handleRefresh()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
            {isEditable && (
              <button
                type="button"
                onClick={() => openAddModal()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#107548] hover:bg-[#0d603a] px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{isExchange ? "Add Exchange" : "Add Return"}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="border-b border-zinc-200 bg-white px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-72 sm:w-80">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400" />
            <input
              type="text"
              value={listSearch}
              onChange={(e) => setListSearch(e.target.value)}
              placeholder={`Search ${isExchange ? "Exchange" : "Return"} No, Bill No, Customer, Mobile...`}
              className="w-full rounded-lg border border-zinc-200 bg-zinc-50/70 pl-8 pr-8 py-1.5 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-[#107548] focus:bg-white focus:outline-hidden"
            />
            {listSearch && (
              <button
                type="button"
                onClick={() => setListSearch("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {isExchange && (
            <div className="w-44">
              <SearchableDropdown
                size="sm"
                value={statusFilter}
                onChange={(val) => setStatusFilter(val as "all" | "available" | "redeemed")}
                searchPlaceholder="Filter status..."
                options={[
                  { value: "all", label: "All Exchanges" },
                  { value: "available", label: "Available for POS" },
                  { value: "redeemed", label: "Redeemed on Bill" },
                ]}
              />
            </div>
          )}
        </div>

        <span className="text-xs font-mono text-zinc-500">
          Showing <strong className="text-zinc-800">{activeRows.length}</strong> record
          {activeRows.length === 1 ? "" : "s"}
        </span>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 border-b border-zinc-200 bg-zinc-50/50 text-xs font-mono">
        {isExchange ? (
          <>
            <div className="px-6 py-3 border-r border-zinc-200">
              <span className="text-[10px] uppercase text-zinc-400 font-sans block">
                Total Exchanges
              </span>
              <span className="text-sm font-bold text-zinc-900">{exchangesList.length}</span>
            </div>
            <div className="px-6 py-3 border-r border-zinc-200">
              <span className="text-[10px] uppercase text-zinc-400 font-sans block">
                Available POS Credit
              </span>
              <span className="text-sm font-bold text-[#107548]">
                {availableExchanges.length} active
              </span>
            </div>
            <div className="px-6 py-3 border-r border-zinc-200">
              <span className="text-[10px] uppercase text-zinc-400 font-sans block">
                Redeemed / Units Restocked
              </span>
              <span className="text-sm font-bold text-blue-700">
                {redeemedExchanges.length} bills • +{totalExchangeUnits} pcs
              </span>
            </div>
            <div className="px-6 py-3">
              <span className="text-[10px] uppercase text-zinc-400 font-sans block">
                Total Exchange Value
              </span>
              <span className="text-sm font-bold text-zinc-900">
                {formatCurrency(totalExchangeValue)}
              </span>
            </div>
          </>
        ) : (
          <>
            <div className="px-6 py-3 border-r border-zinc-200">
              <span className="text-[10px] uppercase text-zinc-400 font-sans block">
                Total Returns
              </span>
              <span className="text-sm font-bold text-zinc-900">{returnsList.length}</span>
            </div>
            <div className="px-6 py-3 border-r border-zinc-200">
              <span className="text-[10px] uppercase text-zinc-400 font-sans block">
                Units Added Back to Stock
              </span>
              <span className="text-sm font-bold text-[#107548]">+{totalReturnUnits} pcs</span>
            </div>
            <div className="px-6 py-3 border-r border-zinc-200">
              <span className="text-[10px] uppercase text-zinc-400 font-sans block">
                Total Return Value
              </span>
              <span className="text-sm font-bold text-amber-700">
                {formatCurrency(totalReturnValue)}
              </span>
            </div>
            <div className="px-6 py-3">
              <span className="text-[10px] uppercase text-zinc-400 font-sans block">
                Active POS Exchanges
              </span>
              <span className="text-sm font-bold text-blue-700">
                {availableExchanges.length} pending
              </span>
            </div>
          </>
        )}
      </div>

      {/* Main List Table */}
      <div className="flex-1 md:overflow-auto p-3 sm:p-6">
        <div className="rounded-xl border border-zinc-200 bg-white shadow-2xs overflow-hidden">
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs text-zinc-500">
              <RefreshCw className="h-5 w-5 animate-spin text-[#107548]" />
              <span>Loading {isExchange ? "exchanges" : "returns"}...</span>
            </div>
          ) : activeRows.length === 0 ? (
            <div className="py-16 flex flex-col items-center justify-center text-center px-4">
              <div className="h-11 w-11 rounded-xl bg-zinc-100 border border-zinc-200 flex items-center justify-center text-zinc-400 mb-3">
                {isExchange ? (
                  <ArrowLeftRight className="h-5 w-5" />
                ) : (
                  <RotateCcw className="h-5 w-5" />
                )}
              </div>
              <div className="text-sm font-semibold text-zinc-800">
                No {isExchange ? "exchanges" : "returns"} recorded yet
              </div>
              <p className="text-xs text-zinc-500 mt-1 max-w-sm">
                Click <strong>{isExchange ? "Add Exchange" : "Add Return"}</strong> to search a customer bill, select items, and automatically restock inventory.
              </p>
            </div>
          ) : (
            <>
            {/* Mobile Card View */}
            <div className="md:hidden p-3 space-y-2.5 bg-zinc-50/40">
              {activeRows.map((row) => {
                const isExcRow = "exchangeNo" in row;
                const refNo = isExcRow ? row.exchangeNo : row.returnNo;
                const amount = isExcRow ? row.exchangeValue : row.totalAmount;
                return (
                  <div key={row.id} className="rounded-xl border border-zinc-200 bg-white p-3.5 shadow-2xs space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-mono text-xs font-bold text-zinc-900">{refNo}</p>
                        <p className="text-[11px] font-mono text-zinc-500 mt-0.5">
                          Bill {row.billNo} • {new Date(row.timestamp || row.createdAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}
                        </p>
                      </div>
                      <p className="font-mono text-sm font-bold text-zinc-900 shrink-0">{formatCurrency(amount)}</p>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-zinc-900 truncate">{row.customerName}</p>
                        <p className="text-[11px] font-mono text-zinc-500">{row.customerMobile || "Walk-in"}</p>
                      </div>
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-[#107548] shrink-0">
                        <PackageCheck className="h-3 w-3" />
                        +{row.totalQuantity} Restocked
                      </span>
                    </div>

                    <div className="rounded-lg bg-zinc-50 border border-zinc-100 px-2.5 py-2 space-y-0.5 text-[11px]">
                      {(row.items || []).map((item, idx) => (
                        <div key={idx} className="truncate text-zinc-700">
                          <span className="font-semibold">{item.title}</span>{" "}
                          <span className="font-mono text-zinc-500">× {item.quantity}</span>
                        </div>
                      ))}
                      <p className="text-[10px] text-zinc-500 pt-0.5">Reason: {row.reason}</p>
                    </div>

                    {isExchange && isExcRow && (
                      <div>
                        {row.status === "available" ? (
                          <span className="inline-flex items-center rounded-full bg-blue-50 border border-blue-200 px-2 py-0.5 text-[10px] font-semibold text-blue-700">
                            Available for POS
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-full bg-zinc-100 border border-zinc-200 px-2 py-0.5 text-[10px] font-semibold text-zinc-600">
                            Redeemed {row.redeemedBillNo ? `(${row.redeemedBillNo})` : ""}
                          </span>
                        )}
                      </div>
                    )}

                    <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-zinc-100">
                      <button
                        type="button"
                        onClick={() => setViewingRecord(row)}
                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 cursor-pointer"
                      >
                        <Eye className="h-3 w-3" />
                        <span>View</span>
                      </button>
                      {isEditable && (
                        <>
                          <button
                            type="button"
                            onClick={() => void openEditModal(row)}
                            className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 cursor-pointer"
                          >
                            <Edit3 className="h-3 w-3" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingRecord(row)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" />
                            <span>Delete</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-zinc-200 bg-zinc-50/80 text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">
                    <th className="py-3 px-4">{isExchange ? "Exchange No" : "Return No"}</th>
                    <th className="py-3 px-4">Bill &amp; Date</th>
                    <th className="py-3 px-4">Customer</th>
                    <th className="py-3 px-4">Items ({isExchange ? "Exchanged" : "Returned"})</th>
                    <th className="py-3 px-4">Reason</th>
                    <th className="py-3 px-4">Stock</th>
                    {isExchange && <th className="py-3 px-4">POS Credit Status</th>}
                    <th className="py-3 px-4 text-right">
                      {isExchange ? "Exchange Value" : "Return Amount"}
                    </th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200/80">
                  {activeRows.map((row) => {
                    const isExcRow = "exchangeNo" in row;
                    const refNo = isExcRow ? row.exchangeNo : row.returnNo;
                    const amount = isExcRow ? row.exchangeValue : row.totalAmount;
                    return (
                      <tr key={row.id} className="hover:bg-zinc-50/80 transition-colors">
                        <td className="py-3 px-4 font-mono font-bold text-zinc-900">
                          {refNo}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-mono font-semibold text-zinc-800">
                            {row.billNo}
                          </div>
                          <div className="text-[11px] text-zinc-500">
                            {new Date(row.timestamp || row.createdAt).toLocaleDateString("en-IN", {
                              day: "2-digit",
                              month: "short",
                              year: "numeric",
                            })}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-zinc-900">{row.customerName}</div>
                          <div className="text-[11px] font-mono text-zinc-500">
                            {row.customerMobile || "Walk-in"}
                          </div>
                        </td>
                        <td className="py-3 px-4 max-w-[260px]">
                          <div className="space-y-0.5">
                            {(row.items || []).map((item, idx) => (
                              <div key={idx} className="truncate text-zinc-700">
                                <span className="font-semibold">{item.title}</span>{" "}
                                <span className="font-mono text-[11px] text-zinc-500">
                                  × {item.quantity}
                                </span>
                              </div>
                            ))}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-zinc-600">{row.reason}</td>
                        <td className="py-3 px-4">
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-[#107548]">
                            <PackageCheck className="h-3 w-3" />
                            +{row.totalQuantity} Added
                          </span>
                        </td>
                        {isExchange && isExcRow && (
                          <td className="py-3 px-4">
                            {row.status === "available" ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 border border-blue-200 px-2 py-0.5 text-[10px] font-semibold text-blue-700">
                                Available for POS
                              </span>
                            ) : (
                              <div>
                                <span className="inline-flex items-center gap-1 rounded-full bg-zinc-100 border border-zinc-200 px-2 py-0.5 text-[10px] font-semibold text-zinc-600">
                                  Redeemed
                                </span>
                                {row.redeemedBillNo && (
                                  <div className="text-[10px] font-mono text-zinc-500 mt-0.5">
                                    Bill: {row.redeemedBillNo}
                                  </div>
                                )}
                              </div>
                            )}
                          </td>
                        )}
                        <td className="py-3 px-4 text-right font-mono font-bold text-zinc-900">
                          {formatCurrency(amount)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => setViewingRecord(row)}
                              title="View details"
                              aria-label="View details"
                              className="h-7 w-7 rounded-md flex items-center justify-center text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 transition-colors cursor-pointer"
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </button>
                            {isEditable && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void openEditModal(row)}
                                  title={`Edit ${isExchange ? "exchange" : "return"}`}
                                  aria-label={`Edit ${isExchange ? "exchange" : "return"}`}
                                  className="h-7 w-7 rounded-md flex items-center justify-center text-zinc-500 hover:text-[#107548] hover:bg-emerald-50 transition-colors cursor-pointer"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeletingRecord(row)}
                                  title={`Delete ${isExchange ? "exchange" : "return"}`}
                                  aria-label={`Delete ${isExchange ? "exchange" : "return"}`}
                                  className="h-7 w-7 rounded-md flex items-center justify-center text-zinc-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </>
                            )}
                          </div>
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

      {/* ================= MODAL: ADD RETURN / ADD EXCHANGE ================= */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-3xl rounded-2xl bg-white shadow-2xl border border-zinc-200 overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-5 py-4 border-b border-zinc-200 bg-zinc-50 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-lg bg-emerald-100 text-[#107548] flex items-center justify-center">
                  {isExchange ? (
                    <ArrowLeftRight className="h-4 w-4" />
                  ) : (
                    <RotateCcw className="h-4 w-4" />
                  )}
                </div>
                <div>
                  <h3 className="text-sm font-bold text-zinc-900">
                    {editingRecord
                      ? `Edit ${isExchange ? "Exchange" : "Return"} (${
                          "exchangeNo" in editingRecord
                            ? editingRecord.exchangeNo
                            : editingRecord.returnNo
                        })`
                      : isExchange
                        ? "Add New Exchange"
                        : "Add New Return"}
                  </h3>
                  <p className="text-[11px] text-zinc-500">
                    {editingRecord
                      ? "Modify quantities, reason, or notes — inventory stock updates automatically"
                      : "Search bill by Bill No, customer mobile, or name → select items → save & restore stock"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setModalOpen(false);
                  setEditingRecord(null);
                }}
                className="h-7 w-7 rounded-lg hover:bg-zinc-200 flex items-center justify-center text-zinc-500 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveRecord} className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
              {/* Step 1: Search & Select Bill (or locked summary banner when editing) */}
              {editingRecord && selectedBill ? (
                <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-zinc-400 font-semibold">
                      Linked Bill
                    </div>
                    <div className="font-mono font-bold text-zinc-900 mt-0.5">
                      {selectedBill.billNo} • {selectedBill.customer?.customerName || "Walk-in Retail Buyer"}
                      {selectedBill.customer?.mobile ? ` (${selectedBill.customer.mobile})` : ""}
                    </div>
                  </div>
                  <span className="text-[11px] font-mono text-zinc-500">
                    {new Date(editingRecord.timestamp || editingRecord.createdAt).toLocaleDateString("en-IN")}
                  </span>
                </div>
              ) : (
                <div className="space-y-2.5">
                <label className="block font-bold text-zinc-800">
                  1. Search Bill (Bill ID / Customer Mobile / Customer Name)
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400" />
                    <input
                      type="text"
                      value={billSearch}
                      onChange={(e) => setBillSearch(e.target.value)}
                      placeholder="e.g. MC-2612-1234, 9876543210, or Customer Name..."
                      className="w-full rounded-lg border border-zinc-200 bg-zinc-50/50 pl-8 pr-8 py-2 text-xs text-zinc-900 focus:border-[#107548] focus:bg-white focus:outline-hidden"
                    />
                    {billSearch && (
                      <button
                        type="button"
                        onClick={() => setBillSearch("")}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleSearchBillsClick()}
                    disabled={billsLoading}
                    className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer shrink-0"
                  >
                    {billsLoading ? "Searching..." : "Reload Bills"}
                  </button>
                </div>

                {/* Matching Bills List */}
                <div className="max-h-44 overflow-y-auto rounded-xl border border-zinc-200 divide-y divide-zinc-100 bg-white">
                  {billsLoading ? (
                    <div className="py-6 text-center text-zinc-400">Loading bills...</div>
                  ) : filteredBills.length === 0 ? (
                    <div className="py-6 text-center text-zinc-400">
                      No matching bills found.
                    </div>
                  ) : (
                    filteredBills.map((bill) => {
                      const active = selectedBill?.id === bill.id;
                      return (
                        <button
                          key={bill.id}
                          type="button"
                          onClick={() => handleSelectBill(bill)}
                          className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                            active ? "bg-emerald-50/80" : "hover:bg-zinc-50"
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <Receipt
                                className={`h-3.5 w-3.5 ${
                                  active ? "text-[#107548]" : "text-zinc-400"
                                }`}
                              />
                              <span className="font-mono font-bold text-zinc-900">
                                {bill.billNo}
                              </span>
                              <span className="text-[10px] text-zinc-500">
                                {new Date(bill.timestamp || bill.date).toLocaleDateString("en-IN")}
                              </span>
                            </div>
                            <div className="mt-0.5 flex items-center gap-2 text-[11px] text-zinc-600 truncate">
                              <User className="h-3 w-3 text-zinc-400 shrink-0" />
                              <span>
                                {bill.customer?.customerName || "Walk-in Retail Buyer"}
                              </span>
                              {bill.customer?.mobile && (
                                <span className="font-mono text-zinc-500">
                                  • {bill.customer.mobile}
                                </span>
                              )}
                              <span className="text-zinc-400">
                                • {bill.items?.length || 0} item(s)
                              </span>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-mono font-bold text-zinc-900">
                              {formatCurrency(bill.totalAmount)}
                            </div>
                            {active && (
                              <span className="text-[10px] font-semibold text-[#107548]">
                                Selected
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
              )}

              {/* Step 2: Bill Items Selection */}
              {selectedBill && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label className="font-bold text-zinc-800">
                      2. Select Items from Bill{" "}
                      <span className="font-mono text-[#107548]">{selectedBill.billNo}</span> to{" "}
                      {isExchange ? "Exchange" : "Return"}
                    </label>
                    <span className="text-[11px] text-zinc-500">
                      Selected quantities will be added back to stock
                    </span>
                  </div>

                  <div className="rounded-xl border border-zinc-200 overflow-hidden divide-y divide-zinc-100">
                    {(selectedBill.items || []).map((item) => {
                      const alreadyUsed =
                        usedQtyByBillLine.get(`${selectedBill.id}__${item.id}`) || 0;
                      const maxAvail = Math.max(0, (Number(item.quantity) || 0) - alreadyUsed);
                      const sel = itemSelections[item.id] || { checked: false, quantity: 1 };
                      const unitPrice =
                        item.quantity > 0 && item.total > 0
                          ? Number((item.total / item.quantity).toFixed(2))
                          : Number(item.price || 0);

                      return (
                        <div
                          key={item.id}
                          className={`p-3 flex flex-wrap items-center justify-between gap-3 ${
                            sel.checked ? "bg-emerald-50/40" : "bg-white"
                          }`}
                        >
                          <label className="flex items-start gap-2.5 flex-1 min-w-[200px] cursor-pointer">
                            <input
                              type="checkbox"
                              disabled={maxAvail <= 0}
                              checked={sel.checked}
                              onChange={() => toggleBillItem(item.id, maxAvail)}
                              className="mt-0.5 h-4 w-4 rounded border-zinc-300 text-[#107548] focus:ring-emerald-500 cursor-pointer disabled:opacity-40"
                            />
                            <div>
                              <div className="font-semibold text-zinc-900">{item.title}</div>
                              <div className="text-[11px] font-mono text-zinc-500 mt-0.5">
                                {item.barcode ? `BC: ${item.barcode} • ` : ""}
                                Unit: ₹{unitPrice.toFixed(2)} • Billed: {item.quantity}
                                {alreadyUsed > 0 && (
                                  <span className="text-amber-700 font-semibold">
                                    {" "}
                                    • Previously Returned/Exchanged: {alreadyUsed}
                                  </span>
                                )}
                              </div>
                            </div>
                          </label>

                          {maxAvail <= 0 ? (
                            <span className="rounded-md bg-zinc-100 border border-zinc-200 px-2 py-1 text-[10px] font-semibold text-zinc-500">
                              Fully Returned / Exchanged
                            </span>
                          ) : (
                            <div className="flex items-center gap-3">
                              <div className="flex items-center rounded-lg border border-zinc-200 bg-white p-0.5">
                                <button
                                  type="button"
                                  disabled={!sel.checked || sel.quantity <= 1}
                                  onClick={() =>
                                    updateBillItemQty(item.id, sel.quantity - 1, maxAvail)
                                  }
                                  className="h-6 w-6 flex items-center justify-center rounded hover:bg-zinc-100 disabled:opacity-35 cursor-pointer"
                                >
                                  <Minus className="h-3 w-3" />
                                </button>
                                <input
                                  type="number"
                                  min={1}
                                  max={maxAvail}
                                  value={sel.quantity}
                                  onChange={(e) =>
                                    updateBillItemQty(
                                      item.id,
                                      parseInt(e.target.value, 10) || 1,
                                      maxAvail
                                    )
                                  }
                                  className="w-10 text-center font-mono font-bold text-xs bg-transparent focus:outline-hidden"
                                />
                                <button
                                  type="button"
                                  disabled={!sel.checked || sel.quantity >= maxAvail}
                                  onClick={() =>
                                    updateBillItemQty(item.id, sel.quantity + 1, maxAvail)
                                  }
                                  className="h-6 w-6 flex items-center justify-center rounded hover:bg-zinc-100 disabled:opacity-35 cursor-pointer"
                                >
                                  <Plus className="h-3 w-3" />
                                </button>
                              </div>

                              <div className="w-24 text-right font-mono font-bold text-zinc-900">
                                ₹{(unitPrice * (sel.checked ? sel.quantity : 0)).toFixed(2)}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Step 3: Reason & Summary */}
              {selectedBill && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                  <div>
                    <label className="block font-bold text-zinc-800 mb-1">
                      3. {isExchange ? "Exchange" : "Return"} Reason *
                    </label>
                    <SearchableDropdown
                      size="sm"
                      value={reason}
                      onChange={(val) => setReason(val)}
                      allowCustom
                      searchPlaceholder="Search or type reason..."
                      options={(isExchange ? EXCHANGE_REASONS : RETURN_REASONS).map((r) => ({
                        value: r,
                        label: r,
                      }))}
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-zinc-800 mb-1">
                      Notes / Remarks (Optional)
                    </label>
                    <input
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Condition check, staff note, etc."
                      className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs text-zinc-900 focus:border-[#107548] focus:outline-hidden"
                    />
                  </div>
                </div>
              )}

              {selectedBill && selectedTotalQty > 0 && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-emerald-900">
                    <CheckCircle2 className="h-4 w-4 text-[#107548] shrink-0" />
                    <span>
                      <strong>+{selectedTotalQty} unit(s)</strong> will be added back to inventory
                      stock
                      {isExchange
                        ? " and an active POS exchange credit will be created."
                        : "."}
                    </span>
                  </div>
                  <div className="font-mono font-extrabold text-sm text-[#107548]">
                    {isExchange ? "Exchange Credit: " : "Return Value: "}
                    {formatCurrency(selectedTotalValue)}
                  </div>
                </div>
              )}

              <div className="pt-2 border-t border-zinc-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setModalOpen(false);
                    setEditingRecord(null);
                  }}
                  className="rounded-lg border border-zinc-200 bg-white px-4 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || !selectedBill || selectedTotalQty === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#107548] hover:bg-[#0d603a] px-5 py-2 text-xs font-semibold text-white shadow-xs transition-colors disabled:opacity-45 cursor-pointer"
                >
                  {saving && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
                  <span>
                    {saving
                      ? "Saving & Syncing Stock..."
                      : editingRecord
                        ? isExchange
                          ? "Update Exchange & Sync Stock"
                          : "Update Return & Sync Stock"
                        : isExchange
                          ? "Save Exchange & Add to Stock"
                          : "Save Return & Add to Stock"}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: VIEW RECORD DETAILS ================= */}
      {viewingRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-zinc-200 overflow-hidden text-xs">
            <div className="px-5 py-3.5 border-b border-zinc-200 bg-zinc-50 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-zinc-900 font-mono">
                  {"exchangeNo" in viewingRecord
                    ? viewingRecord.exchangeNo
                    : viewingRecord.returnNo}
                </h3>
                <p className="text-[11px] text-zinc-500">
                  Original Bill: <strong className="font-mono">{viewingRecord.billNo}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewingRecord(null)}
                className="h-7 w-7 rounded-lg hover:bg-zinc-200 flex items-center justify-center text-zinc-500 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3">
                <div>
                  <div className="text-[10px] uppercase text-zinc-400">Customer</div>
                  <div className="font-semibold text-zinc-900">{viewingRecord.customerName}</div>
                  <div className="font-mono text-zinc-500">
                    {viewingRecord.customerMobile || "Walk-in"}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-zinc-400">Reason</div>
                  <div className="font-semibold text-zinc-900">{viewingRecord.reason}</div>
                  {viewingRecord.notes && (
                    <div className="text-zinc-500">{viewingRecord.notes}</div>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-zinc-200 overflow-hidden">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-zinc-50 border-b border-zinc-200 text-[10px] uppercase text-zinc-500">
                    <tr>
                      <th className="py-2 px-3">Item</th>
                      <th className="py-2 px-3 text-center">Qty</th>
                      <th className="py-2 px-3 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {viewingRecord.items.map((item, idx) => (
                      <tr key={idx}>
                        <td className="py-2 px-3">
                          <div className="font-semibold text-zinc-900">{item.title}</div>
                          {item.barcode && (
                            <div className="text-[10px] font-mono text-zinc-400">
                              {item.barcode}
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-3 text-center font-mono">{item.quantity}</td>
                        <td className="py-2 px-3 text-right font-mono font-semibold">
                          {formatCurrency(item.lineTotal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-zinc-100">
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-semibold text-[#107548]">
                  <PackageCheck className="h-3.5 w-3.5" />
                  Stock Restored (+{viewingRecord.totalQuantity} pcs)
                </span>
                <div className="font-mono font-extrabold text-sm text-zinc-900">
                  Total:{" "}
                  {formatCurrency(
                    "exchangeNo" in viewingRecord
                      ? viewingRecord.exchangeValue
                      : viewingRecord.totalAmount
                  )}
                </div>
              </div>

              {isEditable && (
                <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-100">
                  <button
                    type="button"
                    onClick={() => {
                      const rec = viewingRecord;
                      setViewingRecord(null);
                      setDeletingRecord(rec);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Delete</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const rec = viewingRecord;
                      setViewingRecord(null);
                      void openEditModal(rec);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#107548] hover:bg-[#0d603a] px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    <span>Edit</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: CONFIRM DELETE ================= */}
      {deletingRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-zinc-200 overflow-hidden text-xs">
            <div className="px-5 py-4 border-b border-zinc-200 bg-rose-50/70 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-lg bg-rose-100 text-rose-600 flex items-center justify-center">
                  <AlertTriangle className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-zinc-900">
                    Delete {isExchange ? "Exchange" : "Return"}?
                  </h3>
                  <p className="text-[11px] font-mono text-zinc-500">
                    {"exchangeNo" in deletingRecord
                      ? deletingRecord.exchangeNo
                      : deletingRecord.returnNo}{" "}
                    • Bill {deletingRecord.billNo}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDeletingRecord(null)}
                className="h-7 w-7 rounded-lg hover:bg-zinc-200 flex items-center justify-center text-zinc-500 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-3">
              <p className="text-zinc-600 leading-relaxed">
                This will permanently remove{" "}
                <strong className="font-mono text-zinc-900">
                  {"exchangeNo" in deletingRecord
                    ? deletingRecord.exchangeNo
                    : deletingRecord.returnNo}
                </strong>{" "}
                for <strong>{deletingRecord.customerName}</strong> and reverse{" "}
                <strong className="font-mono text-rose-600">
                  -{deletingRecord.totalQuantity} unit(s)
                </strong>{" "}
                that were added back to inventory stock.
              </p>

              {"status" in deletingRecord && deletingRecord.status === "redeemed" && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
                  Note: This exchange was already redeemed on Bill{" "}
                  <strong className="font-mono">{deletingRecord.redeemedBillNo}</strong>. Deleting it only removes the exchange record and reverses stock.
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-zinc-100">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setDeletingRecord(null)}
                  className="rounded-lg border border-zinc-200 bg-white px-4 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => void handleConfirmDelete()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 px-4 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
                >
                  {deleting ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                  <span>{deleting ? "Deleting..." : "Confirm Delete"}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: SIMPLE BARCODE / NO-BARCODE RETURN & EXCHANGE ================= */}
      <ReturnExchangeModal
        isOpen={quickModalOpen}
        onClose={() => setQuickModalOpen(false)}
        initialMode={mode}
        allowModeSwitch
        onCompleted={(res) => {
          void fetchRecords();
          setToast({
            type: "success",
            message: `${res.mode === "exchange" ? "Exchange" : "Return"} ${res.refNo} saved (+${res.quantity} qty restored${res.releasedBarcode ? `, barcode ${res.releasedBarcode} available` : ""}).`,
          });
        }}
      />
    </div>
  );
}
