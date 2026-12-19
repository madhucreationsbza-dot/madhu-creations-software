"use client";

import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { 
  collection, 
  addDoc, 
  getDocs, 
  deleteDoc, 
  doc, 
  updateDoc, 
  query, 
  orderBy, 
  limit, 
  startAfter, 
  getCountFromServer,
  type DocumentSnapshot 
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import Toast, { type ToastMessage } from "@/components/Toast";
import SearchableDropdown from "@/components/SearchableDropdown";
import CustomDateTimePicker from "@/components/CustomDateTimePicker";
import * as XLSX from "xlsx";
import { 
  Tag, 
  Percent, 
  ShoppingCart, 
  Boxes, 
  Users, 
  Plus, 
  Search, 
  Trash2, 
  Edit3, 
  RefreshCw, 
  X, 
  Check, 
  ChevronLeft, 
  ChevronRight, 
  Copy, 
  FileSpreadsheet, 
  Store, 
  Calendar, 
  AlertCircle,
  HelpCircle,
  Sparkles,
  CheckCircle2,
  SlidersHorizontal,
  ChevronDown,
  Layers,
  ArrowUpDown
} from "lucide-react";

export type DiscountType = "order" | "product" | "customer";
export type DiscountMethod = "percentage" | "fixed";

export interface DiscountItem {
  id: string;
  code: string;
  name: string;
  type: DiscountType;
  method: DiscountMethod;
  value: number;

  // Order Discount fields
  minOrderValue?: number;
  maxDiscountAmount?: number;

  // Product Discount fields
  applicableLevel?: "all" | "category" | "product";
  targetCategoryId?: string;
  targetCategoryName?: string;
  targetProductId?: string;
  targetProductName?: string;
  targetBarcode?: string;
  minQuantity?: number;

  // Customer Discount fields
  customerTarget?: "all" | "group" | "tier" | "specific_customer";
  targetCustomerGroup?: string;
  targetCustomerTier?: string;
  targetCustomerCode?: string;
  targetCustomerName?: string;
  applyOnNonDiscountedOnly?: boolean;
  minBillAmount?: number;

  // Common metadata
  store: string;
  startDate: string;
  endDate: string;
  usageLimit?: number;
  usedCount?: number;
  status: "active" | "inactive";
  description?: string;
  createdAt: string;
  updatedAt?: string;
}

export const CUSTOMER_GROUPS = [
  "General Retail",
  "Privilege / VIP",
  "Wholesale / Trader",
  "Corporate / Institutional",
  "Staff / Internal",
  "Walk-in",
];

export const CUSTOMER_TIERS = [
  "Regular",
  "Gold Tier",
  "Silver Tier",
  "Platinum Tier",
  "Credit Customer",
];

const PAGE_SIZE = 24;

interface DiscountManagerViewProps {
  defaultTab?: "all" | "order" | "product" | "customer";
}

function generateDiscountCode(type: DiscountType): string {
  const prefix = type === "order" ? "ORD" : type === "product" ? "PRD" : "CUST";
  const num = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${num}`;
}

function getDefaultFormData(type: DiscountType = "order"): Omit<DiscountItem, "id"> {
  const now = new Date();
  const nextYear = new Date();
  nextYear.setFullYear(now.getFullYear() + 1);

  const startDate = now.toISOString().split("T")[0];
  const endDate = nextYear.toISOString().split("T")[0];

  return {
    code: generateDiscountCode(type),
    name: "",
    type,
    method: "percentage",
    value: 10,
    minOrderValue: 0,
    maxDiscountAmount: 0,
    applicableLevel: "all",
    targetCategoryId: "",
    targetCategoryName: "",
    targetProductId: "",
    targetProductName: "",
    targetBarcode: "",
    minQuantity: 1,
    customerTarget: "all",
    targetCustomerGroup: "Privilege / VIP",
    targetCustomerTier: "Gold Tier",
    targetCustomerCode: "",
    targetCustomerName: "",
    applyOnNonDiscountedOnly: false,
    minBillAmount: 0,
    store: "All Stores",
    startDate,
    endDate,
    usageLimit: 0,
    usedCount: 0,
    status: "active",
    description: "",
    createdAt: "",
  };
}

export default function DiscountManagerView({ defaultTab = "all" }: DiscountManagerViewProps) {
  const [activeTab, setActiveTab] = useState<"all" | "order" | "product" | "customer">(defaultTab);
  const [discounts, setDiscounts] = useState<DiscountItem[]>([]);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [methodFilter, setMethodFilter] = useState<"all" | "percentage" | "fixed">("all");
  const [storeFilter, setStoreFilter] = useState<string>("all");

  // Options loaded from Firestore
  const [storeOptions, setStoreOptions] = useState<string[]>(["All Stores", "MADHU CREATIONS"]);
  const [categoryOptions, setCategoryOptions] = useState<{ id: string; name: string }[]>([]);
  const [productOptions, setProductOptions] = useState<
    { id: string; name: string; sku?: string; shortcode?: string; barcode?: string }[]
  >([]);

  // Toast State
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [modalMode, setModalMode] = useState<"add" | "edit">("add");
  const [editingDiscountId, setEditingDiscountId] = useState<string | null>(null);
  const [formData, setFormData] = useState<Omit<DiscountItem, "id">>(getDefaultFormData("order"));
  const [saving, setSaving] = useState<boolean>(false);
  const [formError, setFormError] = useState<string>("");

  // Delete confirmation
  const [discountToDelete, setDiscountToDelete] = useState<DiscountItem | null>(null);

  // Pagination Cursors
  const pageSnapshotsRef = useRef<{ [page: number]: DocumentSnapshot }>({});

  // Fetch dropdown collections from Firestore
  useEffect(() => {
    async function loadAuxData() {
      try {
        // Load Stores
        const storesSnap = await getDocs(collection(db, "stores"));
        const sNames: string[] = ["All Stores", "MADHU CREATIONS"];
        storesSnap.forEach((d) => {
          const nm = d.data().name;
          if (nm && !sNames.includes(nm)) sNames.push(nm);
        });
        setStoreOptions(Array.from(new Set(sNames)));

        // Load Categories
        const catSnap = await getDocs(collection(db, "categories"));
        const cats: { id: string; name: string }[] = [];
        catSnap.forEach((d) => {
          cats.push({ id: d.id, name: d.data().name || "Unnamed" });
        });
        setCategoryOptions(cats);

        // Load Products sample (limit 100 for dropdown)
        const prodSnap = await getDocs(query(collection(db, "products"), limit(100)));
        const prods: { id: string; name: string; sku?: string; shortcode?: string; barcode?: string }[] = [];
        prodSnap.forEach((d) => {
          const p = d.data();
          prods.push({
            id: d.id,
            name: p.name || p.title || "Unnamed Product",
            sku: p.sku || "",
            shortcode: p.shortcode || "",
            barcode: p.barcode || p.code || "",
          });
        });
        setProductOptions(prods);
      } catch (err) {
        console.warn("Failed to load aux data for discounts:", err);
      }
    }
    loadAuxData();
  }, []);

  // Fetch Total Count using getCountFromServer (Firebase Server Count)
  const fetchTotalCount = useCallback(async () => {
    try {
      const coll = collection(db, "discounts");
      const snapshot = await getCountFromServer(coll);
      setTotalCount(snapshot.data().count);
    } catch (err) {
      console.warn("Server count fallback for discounts:", err);
      try {
        const snap = await getDocs(collection(db, "discounts"));
        setTotalCount(snap.size);
      } catch (fallbackErr) {
        console.error("Fallback discount count failed:", fallbackErr);
      }
    }
  }, []);

  // Fetch Page of Discounts (Limit 24)
  const fetchPage = useCallback(async (pageToFetch: number) => {
    setLoading(true);
    try {
      const coll = collection(db, "discounts");
      let q;

      const prevCursor = pageSnapshotsRef.current[pageToFetch - 1];
      if (pageToFetch === 1 || !prevCursor) {
        try {
          q = query(coll, orderBy("createdAt", "desc"), limit(PAGE_SIZE));
        } catch {
          q = query(coll, limit(PAGE_SIZE));
        }
      } else {
        try {
          q = query(coll, orderBy("createdAt", "desc"), startAfter(prevCursor), limit(PAGE_SIZE));
        } catch {
          q = query(coll, startAfter(prevCursor), limit(PAGE_SIZE));
        }
      }

      let snap;
      try {
        snap = await getDocs(q);
      } catch (queryErr) {
        console.warn("Ordered discounts query fallback:", queryErr);
        snap = await getDocs(query(coll, limit(PAGE_SIZE)));
      }

      const items: DiscountItem[] = [];
      snap.forEach((d) => {
        const data = d.data();
        items.push({
          id: d.id,
          code: data.code || "DISC",
          name: data.name || "Untitled Discount",
          type: (data.type as DiscountType) || "order",
          method: (data.method as DiscountMethod) || "percentage",
          value: Number(data.value) || 0,
          minOrderValue: Number(data.minOrderValue) || 0,
          maxDiscountAmount: Number(data.maxDiscountAmount) || 0,
          applicableLevel: data.applicableLevel || "all",
          targetCategoryId: data.targetCategoryId || "",
          targetCategoryName: data.targetCategoryName || "",
          targetProductId: data.targetProductId || "",
          targetProductName: data.targetProductName || "",
          targetBarcode: data.targetBarcode || "",
          minQuantity: Number(data.minQuantity) || 1,
          customerTarget: data.customerTarget || "all",
          targetCustomerGroup: data.targetCustomerGroup || "",
          targetCustomerTier: data.targetCustomerTier || "",
          targetCustomerCode: data.targetCustomerCode || "",
          targetCustomerName: data.targetCustomerName || "",
          applyOnNonDiscountedOnly: !!data.applyOnNonDiscountedOnly,
          minBillAmount: Number(data.minBillAmount) || 0,
          store: data.store || "All Stores",
          startDate: data.startDate || "",
          endDate: data.endDate || "",
          usageLimit: Number(data.usageLimit) || 0,
          usedCount: Number(data.usedCount) || 0,
          status: (data.status as "active" | "inactive") || "active",
          description: data.description || "",
          createdAt: data.createdAt || new Date().toISOString(),
          updatedAt: data.updatedAt || "",
        });
      });

      setDiscounts(items);

      if (snap.docs.length > 0) {
        pageSnapshotsRef.current[pageToFetch] = snap.docs[snap.docs.length - 1];
      }
    } catch (err: unknown) {
      console.error("Error loading discounts:", err);
      const msg = err instanceof Error ? err.message : "Failed to load discounts";
      setToast({ type: "error", message: msg });
    } finally {
      setLoading(false);
    }
  }, []);

  // Initial load
  useEffect(() => {
    fetchTotalCount();
    fetchPage(1);
  }, [fetchTotalCount, fetchPage]);

  // Handle Tab Switch
  const handleTabChange = (tab: "all" | "order" | "product" | "customer") => {
    setActiveTab(tab);
  };

  // Filtered Items for display
  const filteredDiscounts = useMemo(() => {
    return discounts.filter((item) => {
      // Type Tab filter
      if (activeTab !== "all" && item.type !== activeTab) return false;

      // Status filter
      if (statusFilter !== "all" && item.status !== statusFilter) return false;

      // Method filter
      if (methodFilter !== "all" && item.method !== methodFilter) return false;

      // Store filter
      if (storeFilter !== "all" && item.store !== storeFilter && item.store !== "All Stores") return false;

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchesCode = item.code.toLowerCase().includes(q);
        const matchesName = item.name.toLowerCase().includes(q);
        const matchesDesc = (item.description || "").toLowerCase().includes(q);
        const matchesCat = (item.targetCategoryName || "").toLowerCase().includes(q);
        const matchesProd = (item.targetProductName || "").toLowerCase().includes(q);
        const matchesCust = (item.targetCustomerName || item.targetCustomerGroup || item.targetCustomerTier || "").toLowerCase().includes(q);
        if (!matchesCode && !matchesName && !matchesDesc && !matchesCat && !matchesProd && !matchesCust) {
          return false;
        }
      }

      return true;
    });
  }, [discounts, activeTab, statusFilter, methodFilter, storeFilter, searchQuery]);

  // Counts for Stats Cards
  const stats = useMemo(() => {
    const orderCount = discounts.filter((d) => d.type === "order").length;
    const productCount = discounts.filter((d) => d.type === "product").length;
    const customerCount = discounts.filter((d) => d.type === "customer").length;
    const activeCount = discounts.filter((d) => d.status === "active").length;
    return {
      total: totalCount,
      order: orderCount,
      product: productCount,
      customer: customerCount,
      active: activeCount,
    };
  }, [discounts, totalCount]);

  // Open Add Modal
  const openAddModal = (presetType?: DiscountType) => {
    const typeToUse = presetType || (activeTab === "all" ? "order" : activeTab);
    setFormData(getDefaultFormData(typeToUse));
    setModalMode("add");
    setEditingDiscountId(null);
    setFormError("");
    setIsModalOpen(true);
  };

  // Open Edit Modal
  const openEditModal = (item: DiscountItem) => {
    setFormData({
      code: item.code,
      name: item.name,
      type: item.type,
      method: item.method,
      value: item.value,
      minOrderValue: item.minOrderValue || 0,
      maxDiscountAmount: item.maxDiscountAmount || 0,
      applicableLevel: item.applicableLevel || "all",
      targetCategoryId: item.targetCategoryId || "",
      targetCategoryName: item.targetCategoryName || "",
      targetProductId: item.targetProductId || "",
      targetProductName: item.targetProductName || "",
      targetBarcode: item.targetBarcode || "",
      minQuantity: item.minQuantity || 1,
      customerTarget: item.customerTarget || "all",
      targetCustomerGroup: item.targetCustomerGroup || "Privilege / VIP",
      targetCustomerTier: item.targetCustomerTier || "Gold Tier",
      targetCustomerCode: item.targetCustomerCode || "",
      targetCustomerName: item.targetCustomerName || "",
      applyOnNonDiscountedOnly: !!item.applyOnNonDiscountedOnly,
      minBillAmount: item.minBillAmount || 0,
      store: item.store || "All Stores",
      startDate: item.startDate || "",
      endDate: item.endDate || "",
      usageLimit: item.usageLimit || 0,
      usedCount: item.usedCount || 0,
      status: item.status,
      description: item.description || "",
      createdAt: item.createdAt,
    });
    setEditingDiscountId(item.id);
    setModalMode("edit");
    setFormError("");
    setIsModalOpen(true);
  };

  // Save Discount
  const handleSaveDiscount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim()) {
      setFormError("Please enter a discount name.");
      return;
    }
    if (!formData.code.trim()) {
      setFormError("Please enter or generate a discount code.");
      return;
    }
    if (Number(formData.value) <= 0) {
      setFormError("Discount value must be greater than 0.");
      return;
    }
    if (formData.method === "percentage" && Number(formData.value) > 100) {
      setFormError("Percentage discount cannot exceed 100%.");
      return;
    }

    setSaving(true);
    setFormError("");

    try {
      const nowIso = new Date().toISOString();
      const payload = {
        ...formData,
        code: formData.code.trim().toUpperCase(),
        name: formData.name.trim(),
        value: Number(formData.value),
        minOrderValue: Number(formData.minOrderValue) || 0,
        maxDiscountAmount: Number(formData.maxDiscountAmount) || 0,
        minQuantity: Number(formData.minQuantity) || 1,
        minBillAmount: Number(formData.minBillAmount) || 0,
        usageLimit: Number(formData.usageLimit) || 0,
        usedCount: Number(formData.usedCount) || 0,
        updatedAt: nowIso,
      };

      if (modalMode === "add") {
        payload.createdAt = nowIso;
        await addDoc(collection(db, "discounts"), payload);
        setToast({ type: "success", message: `Discount "${payload.name}" created successfully!` });
      } else if (editingDiscountId) {
        await updateDoc(doc(db, "discounts", editingDiscountId), payload);
        setToast({ type: "success", message: `Discount "${payload.name}" updated successfully!` });
      }

      setIsModalOpen(false);
      fetchTotalCount();
      fetchPage(1);
      setCurrentPage(1);
    } catch (err: unknown) {
      console.error("Error saving discount:", err);
      const msg = err instanceof Error ? err.message : "Failed to save discount";
      setFormError(msg);
      setToast({ type: "error", message: msg });
    } finally {
      setSaving(false);
    }
  };

  // Quick Status Toggle
  const handleToggleStatus = async (item: DiscountItem) => {
    const newStatus = item.status === "active" ? "inactive" : "active";
    try {
      await updateDoc(doc(db, "discounts", item.id), {
        status: newStatus,
        updatedAt: new Date().toISOString(),
      });
      setDiscounts((prev) =>
        prev.map((d) => (d.id === item.id ? { ...d, status: newStatus } : d))
      );
      setToast({
        type: "success",
        message: `Discount "${item.name}" marked as ${newStatus}.`,
      });
    } catch (err: unknown) {
      console.error("Error toggling status:", err);
      setToast({ type: "error", message: "Failed to update discount status." });
    }
  };

  // Delete Discount
  const handleConfirmDelete = async () => {
    if (!discountToDelete) return;
    try {
      await deleteDoc(doc(db, "discounts", discountToDelete.id));
      setToast({
        type: "success",
        message: `Discount "${discountToDelete.name}" deleted.`,
      });
      setDiscountToDelete(null);
      fetchTotalCount();
      fetchPage(currentPage);
    } catch (err: unknown) {
      console.error("Error deleting discount:", err);
      setToast({ type: "error", message: "Failed to delete discount." });
    }
  };

  // Copy code helper
  const handleCopyCode = (code: string) => {
    navigator.clipboard.writeText(code);
    setToast({ type: "success", message: `Copied "${code}" to clipboard!` });
  };

  // Export to Excel
  const handleExportExcel = () => {
    if (discounts.length === 0) {
      setToast({ type: "info", message: "No discount data to export." });
      return;
    }

    const exportRows = filteredDiscounts.map((d) => ({
      "Discount Code": d.code,
      "Discount Name": d.name,
      "Discount Type": d.type === "order" ? "Order Discount" : d.type === "product" ? "Product Discount" : "Customer Discount",
      "Calculation Method": d.method === "percentage" ? "Percentage (%)" : "Fixed Amount (₹)",
      "Value": d.method === "percentage" ? `${d.value}%` : `₹${d.value}`,
      "Min Order Value": d.minOrderValue || 0,
      "Max Cap Amount": d.maxDiscountAmount || 0,
      "Target Category": d.targetCategoryName || "—",
      "Target Product": d.targetProductName || "—",
      "Target Customer": d.targetCustomerGroup || d.targetCustomerTier || d.targetCustomerName || "—",
      "Store": d.store,
      "Start Date": d.startDate,
      "End Date": d.endDate,
      "Used Count": d.usedCount || 0,
      "Usage Limit": d.usageLimit || "Unlimited",
      "Status": d.status.toUpperCase(),
      "Created At": d.createdAt,
    }));

    const worksheet = XLSX.utils.json_to_sheet(exportRows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Discounts");
    XLSX.writeFile(workbook, `Madhu-Creations-Discounts-${new Date().toISOString().split("T")[0]}.xlsx`);
    setToast({ type: "success", message: "Exported discounts to Excel successfully." });
  };

  // Pagination navigation
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const handlePageChange = (newPage: number) => {
    if (newPage < 1 || newPage > totalPages) return;
    setCurrentPage(newPage);
    fetchPage(newPage);
  };

  return (
    <div className="flex flex-1 min-h-0 md:h-screen flex-col bg-[#f3f5f8] font-sans text-[#0f172a] select-none">
      <Toast toast={toast} onClose={() => setToast(null)} />

      {/* Top Header Bar */}
      <div className="border-b border-[#96410f] bg-[#b85418] text-white px-4 sm:px-6 py-2.5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-[3px] bg-white/85 text-[#0f172a] border border-[#cbd5e1]">
                <Tag className="h-4 w-4" />
              </div>
              <h1 className="text-lg font-medium tracking-tight text-white">
                Discount Manager
              </h1>
              <span className="rounded border border-[#cbd5e1] bg-white/85 px-2 py-0.5 text-[10px] font-mono font-medium text-[#b85418]">
                PROMO & POS
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                fetchTotalCount();
                fetchPage(currentPage);
              }}
              className="flex items-center gap-1.5 rounded border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs font-medium text-[#0f172a] hover:bg-[#f1f5f9] cursor-pointer transition-colors shadow-xs"
              title="Refresh discounts list"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin text-[#2e6f52]" : ""}`} />
              <span>Refresh</span>
            </button>

            <button
              onClick={handleExportExcel}
              className="flex items-center gap-1.5 rounded border border-[#cbd5e1] bg-[#eef7fc] px-3 py-1.5 text-xs font-medium text-[#b85418] hover:bg-[#f1f5f9] cursor-pointer transition-colors shadow-xs"
              title="Export to Excel"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-[#0f172a]" />
              <span>Export</span>
            </button>

            <button
              onClick={() => openAddModal()}
              className="flex items-center gap-1.5 rounded border border-[#14532d] bg-[#15803d] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#166534] cursor-pointer transition-all shadow-xs active:scale-95"
            >
              <Plus className="h-4 w-4" />
              <span>Add Discount</span>
            </button>
          </div>
        </div>
      </div>

      {/* Stats Strip */}
      <div className="border-b border-[#cbd5e1] bg-[#f4f5f7] px-4 sm:px-6 py-3">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">
          {/* Total Discounts */}
          <div className="rounded-[3px] border border-[#cbd5e1] bg-[#eef7fc] p-3 shadow-xs">
            <div className="flex items-center justify-between text-[#b85418]">
              <span className="text-[11px] font-medium uppercase tracking-wider">Total Rules</span>
              <div className="flex h-6 w-6 items-center justify-center rounded bg-[#eef7fc] text-[#b85418]">
                <Tag className="h-3.5 w-3.5" />
              </div>
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-medium font-mono text-[#0f172a]">{stats.total}</span>
              <span className="text-[10px] text-[#475569]">rules created</span>
            </div>
          </div>

          {/* Order Discounts */}
          <div 
            onClick={() => handleTabChange("order")}
            className={`rounded-[3px] border p-3 shadow-xs cursor-pointer transition-all ${
              activeTab === "order" ? "border-[#0284c7] bg-[#eef7fc] ring-1 ring-[#0284c7]" : "border-[#cbd5e1] bg-[#eef7fc] hover:border-[#0284c7]"
            }`}
          >
            <div className="flex items-center justify-between text-[#b85418]">
              <span className="text-[11px] font-medium uppercase tracking-wider">Order Discount</span>
              <div className="flex h-6 w-6 items-center justify-center rounded bg-white/80 text-[#b85418]">
                <ShoppingCart className="h-3.5 w-3.5" />
              </div>
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-medium font-mono text-[#0f172a]">{stats.order}</span>
              <span className="text-[10px] text-[#b85418]">Cart / Bill</span>
            </div>
          </div>

          {/* Product Discounts */}
          <div 
            onClick={() => handleTabChange("product")}
            className={`rounded-[3px] border p-3 shadow-xs cursor-pointer transition-all ${
              activeTab === "product" ? "border-[#c59b41] bg-[#faecc8] ring-1 ring-[#c59b41]" : "border-[#e7ce7e] bg-[#fcf3cf] hover:border-[#c59b41]"
            }`}
          >
            <div className="flex items-center justify-between text-[#78350f]">
              <span className="text-[11px] font-medium uppercase tracking-wider">Product Discount</span>
              <div className="flex h-6 w-6 items-center justify-center rounded bg-[#faecc8] text-[#78350f]">
                <Boxes className="h-3.5 w-3.5" />
              </div>
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-medium font-mono text-[#5c3e0b]">{stats.product}</span>
              <span className="text-[10px] text-[#78350f]">Item / Category</span>
            </div>
          </div>

          {/* Customer Discounts */}
          <div 
            onClick={() => handleTabChange("customer")}
            className={`rounded-[3px] border p-3 shadow-xs cursor-pointer transition-all ${
              activeTab === "customer" ? "border-[#7a63b8] bg-[#e5defb] ring-1 ring-[#7a63b8]" : "border-[#c7cbe8] bg-[#e6e8fa] hover:border-[#7a63b8]"
            }`}
          >
            <div className="flex items-center justify-between text-[#312e81]">
              <span className="text-[11px] font-medium uppercase tracking-wider">Customer Discount</span>
              <div className="flex h-6 w-6 items-center justify-center rounded bg-[#e5defb] text-[#312e81]">
                <Users className="h-3.5 w-3.5" />
              </div>
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-medium font-mono text-[#38236e]">{stats.customer}</span>
              <span className="text-[10px] text-[#312e81]">VIP / Tiers</span>
            </div>
          </div>

          {/* Active Rules */}
          <div className="hidden lg:block rounded-[3px] border border-[#99d8b5] bg-[#ddf7ec] p-3 shadow-xs">
            <div className="flex items-center justify-between text-[#0e6b4c]">
              <span className="text-[11px] font-medium uppercase tracking-wider">Active Status</span>
              <div className="flex h-2 w-2 rounded-full bg-[#15803d]" />
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-medium font-mono text-[#0e6b4c]">{stats.active}</span>
              <span className="text-[10px] text-[#0e6b4c]">currently active</span>
            </div>
          </div>
        </div>
      </div>

      {/* Filter and Tab Navigation Bar */}
      <div className="border-b border-[#cbd5e1] bg-[#f4f5f7] px-4 sm:px-6 py-2.5">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          {/* Main Category Tabs */}
          <div className="flex flex-wrap items-center gap-1 rounded border border-[#cbd5e1] bg-[#f3f5f8] p-1 text-xs">
            <button
              onClick={() => handleTabChange("all")}
              className={`flex items-center gap-1.5 rounded px-3 py-1 font-medium transition-all cursor-pointer ${
                activeTab === "all"
                  ? "bg-white text-[#0f172a] shadow-xs font-medium border border-[#cbd5e1]"
                  : "text-[#475569] hover:text-[#0f172a]"
              }`}
            >
              <span>All Discounts</span>
              <span className="rounded bg-[#eef7fc] px-1.5 py-0.2 text-[10px] font-mono text-[#b85418]">
                {discounts.length}
              </span>
            </button>

            <button
              onClick={() => handleTabChange("order")}
              className={`flex items-center gap-1.5 rounded px-3 py-1 font-medium transition-all cursor-pointer ${
                activeTab === "order"
                  ? "bg-white text-[#b85418] shadow-xs font-medium border border-[#cbd5e1]"
                  : "text-[#475569] hover:text-[#0f172a]"
              }`}
            >
              <ShoppingCart className="h-3.5 w-3.5 text-[#b85418]" />
              <span>Order Discount</span>
              <span className="rounded bg-[#eef7fc] px-1.5 py-0.2 text-[10px] font-mono text-[#b85418]">
                {discounts.filter((d) => d.type === "order").length}
              </span>
            </button>

            <button
              onClick={() => handleTabChange("product")}
              className={`flex items-center gap-1.5 rounded px-3 py-1 font-medium transition-all cursor-pointer ${
                activeTab === "product"
                  ? "bg-white text-[#78350f] shadow-xs font-medium border border-[#e7ce7e]"
                  : "text-[#475569] hover:text-[#0f172a]"
              }`}
            >
              <Boxes className="h-3.5 w-3.5 text-[#78350f]" />
              <span>Product Discount</span>
              <span className="rounded bg-[#fcf3cf] px-1.5 py-0.2 text-[10px] font-mono text-[#78350f]">
                {discounts.filter((d) => d.type === "product").length}
              </span>
            </button>

            <button
              onClick={() => handleTabChange("customer")}
              className={`flex items-center gap-1.5 rounded px-3 py-1 font-medium transition-all cursor-pointer ${
                activeTab === "customer"
                  ? "bg-white text-[#312e81] shadow-xs font-medium border border-[#c7cbe8]"
                  : "text-[#475569] hover:text-[#0f172a]"
              }`}
            >
              <Users className="h-3.5 w-3.5 text-[#312e81]" />
              <span>Customer Discount</span>
              <span className="rounded bg-[#e6e8fa] px-1.5 py-0.2 text-[10px] font-mono text-[#312e81]">
                {discounts.filter((d) => d.type === "customer").length}
              </span>
            </button>
          </div>

          {/* Search and Dropdown Filters */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Search Input */}
            <div className="relative w-48 sm:w-60">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#475569]" />
              <input
                type="text"
                placeholder="Search code, name, target..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full rounded border border-[#cbd5e1] bg-white pl-8 pr-3 py-1.5 text-xs text-[#0f172a] placeholder-[#5a799b] focus:border-[#0284c7] focus:outline-hidden"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[#475569] hover:text-[#0f172a]"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            {/* Status Filter */}
            <div className="w-36">
              <SearchableDropdown
                size="sm"
                value={statusFilter}
                onChange={(val) => setStatusFilter(val as "all" | "active" | "inactive")}
                searchPlaceholder="Filter status..."
                options={[
                  { value: "all", label: "All Status" },
                  { value: "active", label: "Active Only" },
                  { value: "inactive", label: "Inactive" },
                ]}
              />
            </div>

            {/* Method Filter */}
            <div className="w-40">
              <SearchableDropdown
                size="sm"
                value={methodFilter}
                onChange={(val) => setMethodFilter(val as "all" | "percentage" | "fixed")}
                searchPlaceholder="Filter method..."
                options={[
                  { value: "all", label: "All Methods" },
                  { value: "percentage", label: "Percentage (%)" },
                  { value: "fixed", label: "Fixed (₹)" },
                ]}
              />
            </div>

            {/* Store Filter */}
            <div className="w-40">
              <SearchableDropdown
                size="sm"
                value={storeFilter}
                onChange={(val) => setStoreFilter(val)}
                searchPlaceholder="Filter store..."
                options={[
                  { value: "all", label: "All Stores" },
                  ...storeOptions
                    .filter((s) => s !== "All Stores")
                    .map((st) => ({ value: st, label: st })),
                ]}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Main Content Area / Table */}
      <div className="flex-1 md:overflow-y-auto px-3 sm:px-6 py-4">
        {loading ? (
          <div className="flex h-64 flex-col items-center justify-center gap-2 rounded-[3px] border border-[#cbd5e1] bg-white">
            <RefreshCw className="h-6 w-6 animate-spin text-[#2e6f52]" />
            <span className="text-xs text-[#475569] font-mono">Loading discounts (24 limit)...</span>
          </div>
        ) : filteredDiscounts.length === 0 ? (
          <div className="flex h-64 flex-col items-center justify-center gap-3 rounded-[3px] border border-dashed border-[#cbd5e1] bg-white p-6 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-[3px] bg-[#eef7fc] text-[#b85418] border border-[#cbd5e1]">
              <Tag className="h-6 w-6" />
            </div>
            <div>
              <h3 className="text-sm font-medium text-[#0f172a]">No discounts found</h3>
              <p className="mt-1 text-xs text-[#475569] max-w-sm">
                {searchQuery || statusFilter !== "all" || activeTab !== "all"
                  ? "No discount rules match your current filter settings. Try resetting filters."
                  : "No discount rules have been configured yet. Start by creating an Order Discount, Product Discount, or Customer Discount."}
              </p>
            </div>
            <button
              onClick={() => openAddModal()}
              className="mt-2 flex items-center gap-1.5 rounded border border-[#14532d] bg-[#15803d] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#166534] cursor-pointer shadow-xs transition-colors"
            >
              <Plus className="h-4 w-4" />
              <span>Create First Discount</span>
            </button>
          </div>
        ) : (
          <div className="overflow-hidden rounded-[3px] border border-[#cbd5e1] bg-white shadow-xs">
            {/* Mobile Card View */}
            <div className="md:hidden p-3 space-y-2.5 bg-[#f3f5f8]">
              {filteredDiscounts.map((item) => (
                <div key={item.id} className="rounded-[3px] border border-[#cbd5e1] bg-white p-3.5 shadow-xs space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleCopyCode(item.code)}
                          className="inline-flex items-center gap-1 rounded bg-[#f4f5f7] px-1.5 py-0.5 text-[11px] font-mono font-medium text-[#0f172a] border border-[#cbd5e1] cursor-pointer"
                        >
                          <span>{item.code}</span>
                          <Copy className="h-3 w-3 text-[#475569]" />
                        </button>
                        <span className="font-mono font-medium text-[#0e6b4c] text-xs">
                          {item.method === "percentage" ? `${item.value}% OFF` : `₹${item.value} OFF`}
                        </span>
                      </div>
                      <p className="text-sm font-medium text-[#0f172a] mt-1 truncate">{item.name}</p>
                      {item.description && (
                        <p className="text-[11px] text-[#475569] line-clamp-1">{item.description}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleStatus(item)}
                      className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium cursor-pointer shrink-0 ${
                        item.status === "active"
                          ? "bg-[#ddf7ec] text-[#0e6b4c] border border-[#99d8b5]"
                          : "bg-[#f4f5f7] text-[#4d6278] border border-[#cbd5e1]"
                      }`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${item.status === "active" ? "bg-[#1e663d]" : "bg-[#8ba9cc]"}`} />
                      <span className="capitalize">{item.status}</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#475569] pt-2 border-t border-[#dbe6f0]">
                    <span className="capitalize font-medium text-[#0f172a]">{item.type} discount • {item.store}</span>
                    <span className="font-mono text-[#475569]">
                      Used {item.usedCount || 0} / {item.usageLimit ? item.usageLimit : "∞"}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#dbe6f0]">
                    <span className="text-[10px] font-mono text-[#475569]">
                      {item.startDate || "—"} to {item.endDate || "—"}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditModal(item)}
                        className="inline-flex items-center gap-1 rounded border border-[#cbd5e1] bg-[#eef7fc] hover:bg-[#eef7fc] px-2.5 py-1 text-xs font-medium text-[#b85418] cursor-pointer"
                      >
                        <Edit3 className="h-3 w-3" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDiscountToDelete(item)}
                        className="inline-flex items-center gap-1 rounded border border-[#e2b4b4] bg-[#f6dfe1] hover:bg-[#f6dfe1] px-2.5 py-1 text-xs font-medium text-[#8b1e2b] cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs text-[#334155] border-collapse">
                <thead className="border-b border-[#60acd6] bg-[#83c7ed] text-[#0f172a] text-[11px] font-medium uppercase tracking-wider text-[#113147]">
                  <tr>
                    <th className="px-4 py-2.5 border-r border-[#6eb8e1]">Discount Details</th>
                    <th className="px-4 py-2.5 border-r border-[#6eb8e1]">Type</th>
                    <th className="px-4 py-2.5 border-r border-[#6eb8e1]">Value & Rules</th>
                    <th className="px-4 py-2.5 border-r border-[#6eb8e1]">Applicability / Target</th>
                    <th className="px-4 py-2.5 border-r border-[#6eb8e1]">Validity</th>
                    <th className="px-4 py-2.5 border-r border-[#6eb8e1]">Usage</th>
                    <th className="px-4 py-2.5 border-r border-[#6eb8e1]">Status</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#dbe6f0] font-sans">
                  {filteredDiscounts.map((item, idx) => (
                    <tr key={item.id} className={`${idx % 2 === 0 ? "bg-white" : "bg-[#f7fbfe]"} hover:bg-[#eef7fc] transition-colors`}>
                      {/* Code and Name */}
                      <td className="px-4 py-2.5 border-r border-[#dbe6f0]">
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => handleCopyCode(item.code)}
                            className="group flex items-center gap-1 rounded bg-[#f4f5f7] hover:bg-[#eef7fc] px-1.5 py-0.5 text-[11px] font-mono font-medium text-[#0f172a] border border-[#cbd5e1] transition-colors"
                            title="Click to copy code"
                          >
                            <span>{item.code}</span>
                            <Copy className="h-3 w-3 text-[#475569] group-hover:text-[#b85418] opacity-70 group-hover:opacity-100" />
                          </button>
                          <span className="font-medium text-[#0f172a]">{item.name}</span>
                        </div>
                        {item.description && (
                          <p className="mt-0.5 text-[11px] text-[#475569] line-clamp-1">
                            {item.description}
                          </p>
                        )}
                        <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-[#475569]">
                          <Store className="h-3 w-3 text-[#475569]" />
                          <span>{item.store}</span>
                        </div>
                      </td>

                      {/* Type Badge */}
                      <td className="px-4 py-2.5 border-r border-[#dbe6f0]">
                        {item.type === "order" && (
                          <span className="inline-flex items-center gap-1 rounded bg-[#eef7fc] border border-[#cbd5e1] px-2 py-0.5 text-[10px] font-medium text-[#b85418]">
                            <ShoppingCart className="h-3 w-3" />
                            Order Discount
                          </span>
                        )}
                        {item.type === "product" && (
                          <span className="inline-flex items-center gap-1 rounded bg-[#fcf3cf] border border-[#e7ce7e] px-2 py-0.5 text-[10px] font-medium text-[#78350f]">
                            <Boxes className="h-3 w-3" />
                            Product Discount
                          </span>
                        )}
                        {item.type === "customer" && (
                          <span className="inline-flex items-center gap-1 rounded bg-[#e6e8fa] border border-[#c7cbe8] px-2 py-0.5 text-[10px] font-medium text-[#312e81]">
                            <Users className="h-3 w-3" />
                            Customer Discount
                          </span>
                        )}
                      </td>

                      {/* Value & Rules */}
                      <td className="px-4 py-2.5 border-r border-[#dbe6f0]">
                        <div className="flex items-baseline gap-1 font-mono font-medium text-[#0f172a]">
                          {item.method === "percentage" ? (
                            <span className="text-[#0e6b4c] text-sm">{item.value}% OFF</span>
                          ) : (
                            <span className="text-[#0e6b4c] text-sm">₹{item.value} OFF</span>
                          )}
                        </div>
                        <div className="mt-0.5 space-y-0.5 text-[10px] text-[#475569]">
                          {item.type === "order" && (
                            <>
                              {item.minOrderValue ? (
                                <div>Min Cart: <span className="font-mono text-[#0f172a]">₹{item.minOrderValue}</span></div>
                              ) : null}
                              {item.maxDiscountAmount ? (
                                <div>Max Cap: <span className="font-mono text-[#0f172a]">₹{item.maxDiscountAmount}</span></div>
                              ) : null}
                            </>
                          )}
                          {item.type === "product" && (
                            <>
                              <div>Min Qty: <span className="font-mono text-[#0f172a]">{item.minQuantity || 1} unit(s)</span></div>
                            </>
                          )}
                          {item.type === "customer" && (
                            <>
                              {item.minBillAmount ? (
                                <div>Min Bill: <span className="font-mono text-[#0f172a]">₹{item.minBillAmount}</span></div>
                              ) : null}
                              {item.applyOnNonDiscountedOnly && (
                                <div className="text-[#78350f] font-medium">Non-discounted items only</div>
                              )}
                            </>
                          )}
                        </div>
                      </td>

                      {/* Applicability / Target */}
                      <td className="px-4 py-2.5 border-r border-[#dbe6f0]">
                        {item.type === "order" && (
                          <span className="text-[#334155] font-medium">Entire Order Bill Total</span>
                        )}
                        {item.type === "product" && (
                          <div className="text-[11px]">
                            {item.applicableLevel === "all" && (
                              <span className="rounded bg-[#f4f5f7] border border-[#cbd5e1] px-1.5 py-0.5 text-[#334155] font-medium">All Products</span>
                            )}
                            {item.applicableLevel === "category" && (
                              <div>
                                <span className="text-[#475569]">Category: </span>
                                <span className="font-medium text-[#0f172a]">{item.targetCategoryName || "Any"}</span>
                              </div>
                            )}
                            {item.applicableLevel === "product" && (
                              <div>
                                <div className="font-medium text-[#0f172a]">{item.targetProductName || "Selected Product"}</div>
                                {item.targetBarcode && (
                                  <span className="font-mono text-[10px] text-[#475569]">{item.targetBarcode}</span>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                        {item.type === "customer" && (
                          <div className="text-[11px]">
                            {item.customerTarget === "all" && (
                              <span className="rounded bg-[#f4f5f7] border border-[#cbd5e1] px-1.5 py-0.5 text-[#334155] font-medium">All Customers</span>
                            )}
                            {item.customerTarget === "group" && (
                              <div>
                                <span className="text-[#475569]">Group: </span>
                                <span className="font-medium text-[#312e81]">{item.targetCustomerGroup || "Any Group"}</span>
                              </div>
                            )}
                            {item.customerTarget === "tier" && (
                              <div>
                                <span className="text-[#475569]">Tier: </span>
                                <span className="font-medium text-[#312e81]">{item.targetCustomerTier || "Any Tier"}</span>
                              </div>
                            )}
                            {item.customerTarget === "specific_customer" && (
                              <div>
                                <span className="text-[#475569]">Customer: </span>
                                <span className="font-medium text-[#0f172a]">{item.targetCustomerName || item.targetCustomerCode || "Specific"}</span>
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      {/* Validity */}
                      <td className="px-4 py-2.5 border-r border-[#dbe6f0]">
                        <div className="flex items-center gap-1 text-[11px] font-mono text-[#334155]">
                          <Calendar className="h-3 w-3 text-[#475569]" />
                          <span>{item.startDate || "—"}</span>
                        </div>
                        <div className="text-[10px] text-[#475569] pl-4">
                          to {item.endDate || "—"}
                        </div>
                      </td>

                      {/* Usage */}
                      <td className="px-4 py-2.5 border-r border-[#dbe6f0]">
                        <div className="font-mono font-medium text-[#0f172a]">
                          {item.usedCount || 0}
                          <span className="text-[#475569] text-[10px]">
                            {" "}
                            / {item.usageLimit ? item.usageLimit : "∞"}
                          </span>
                        </div>
                        <span className="text-[10px] text-[#475569]">redemptions</span>
                      </td>

                      {/* Status */}
                      <td className="px-4 py-2.5 border-r border-[#dbe6f0]">
                        <button
                          onClick={() => handleToggleStatus(item)}
                          className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium cursor-pointer transition-colors ${
                            item.status === "active"
                              ? "bg-[#ddf7ec] text-[#0e6b4c] border border-[#99d8b5] hover:bg-[#cdebd5]"
                              : "bg-[#f4f5f7] text-[#4d6278] border border-[#cbd5e1] hover:bg-[#eef7fc]"
                          }`}
                          title="Click to toggle status"
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${item.status === "active" ? "bg-[#1e663d]" : "bg-[#8ba9cc]"}`} />
                          <span className="capitalize">{item.status}</span>
                        </button>
                      </td>

                      {/* Actions */}
                      <td className="px-4 py-2.5 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            onClick={() => openEditModal(item)}
                            className="rounded p-1 text-[#475569] hover:bg-[#eef7fc] hover:text-[#b85418] cursor-pointer transition-colors"
                            title="Edit Discount"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => setDiscountToDelete(item)}
                            className="rounded p-1 text-[#475569] hover:bg-[#f6dfe1] hover:text-[#8b1e2b] cursor-pointer transition-colors"
                            title="Delete Discount"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination Controls (24 items per page) */}
            <div className="flex flex-col sm:flex-row items-center justify-between border-t border-[#cbd5e1] bg-[#f4f5f7] px-4 py-2.5 text-xs text-[#475569] gap-2">
              <div className="flex items-center gap-1.5">
                <span>Showing</span>
                <span className="font-mono font-medium text-[#0f172a]">
                  {totalCount === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1}
                </span>
                <span>to</span>
                <span className="font-mono font-medium text-[#0f172a]">
                  {Math.min(currentPage * PAGE_SIZE, totalCount)}
                </span>
                <span>of</span>
                <span className="font-mono font-medium text-[#0f172a]">{totalCount}</span>
                <span>discounts (Limit 24 / page)</span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => handlePageChange(currentPage - 1)}
                  disabled={currentPage <= 1 || loading}
                  className="flex items-center gap-1 rounded border border-[#cbd5e1] bg-white px-2.5 py-1 text-xs font-medium text-[#334155] hover:bg-[#eef7fc] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  <span>Previous</span>
                </button>

                <div className="flex items-center gap-1">
                  {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                    let pageNum = i + 1;
                    if (totalPages > 5 && currentPage > 3) {
                      pageNum = currentPage - 2 + i;
                      if (pageNum > totalPages) pageNum = totalPages - (4 - i);
                    }
                    return (
                      <button
                        key={pageNum}
                        onClick={() => handlePageChange(pageNum)}
                        className={`h-7 w-7 rounded text-xs font-mono font-medium transition-colors cursor-pointer ${
                          currentPage === pageNum
                            ? "border border-[#14532d] bg-[#15803d] text-white font-medium"
                            : "border border-[#cbd5e1] bg-white text-[#334155] hover:bg-[#eef7fc]"
                        }`}
                      >
                        {pageNum}
                      </button>
                    );
                  })}
                </div>

                <button
                  onClick={() => handlePageChange(currentPage + 1)}
                  disabled={currentPage >= totalPages || loading}
                  className="flex items-center gap-1 rounded border border-[#cbd5e1] bg-white px-2.5 py-1 text-xs font-medium text-[#334155] hover:bg-[#eef7fc] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                >
                  <span>Next</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Add / Edit Discount Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#14345c]/35 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="relative w-full max-w-2xl rounded-[3px] border border-[#cbd5e1] bg-white shadow-xl my-8 overflow-hidden">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-[#96410f] bg-[#b85418] text-white px-6 py-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-7 w-7 items-center justify-center rounded bg-white text-[#b85418] border border-[#cbd5e1]">
                  <Tag className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-medium text-white">
                    {modalMode === "add" ? "Create New Discount" : "Edit Discount Rule"}
                  </h2>
                  <p className="text-[11px] text-white/85">
                    Configure promotional rules for orders, products, or customer tiers.
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="rounded p-1 text-white/85 hover:bg-white/15 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-6">
            {formError && (
              <div className="mb-3 flex items-center gap-2 rounded-[3px] bg-[#f6dfe1] border border-[#e2b4b4] p-2.5 text-xs text-[#8b1e2b]">
                <AlertCircle className="h-4 w-4 shrink-0 text-[#8b1e2b]" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleSaveDiscount} className="space-y-4">
              {/* Type Selection (Order, Product, Customer) */}
              <div>
                <label className="block text-xs font-medium text-[#991b1b] mb-1.5">
                  1. Discount Category *
                </label>
                <div className="grid grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setFormData({ 
                        ...formData, 
                        type: "order",
                        code: modalMode === "add" ? generateDiscountCode("order") : formData.code 
                      });
                    }}
                    className={`flex flex-col items-center gap-1.5 rounded-[3px] border p-3 text-center transition-all cursor-pointer ${
                      formData.type === "order"
                        ? "border-[#0284c7] bg-[#eef7fc] text-[#b85418] ring-1 ring-[#0284c7]"
                        : "border-[#cbd5e1] bg-[#f4f5f7] hover:border-[#0284c7] text-[#334155]"
                    }`}
                  >
                    <ShoppingCart className={`h-5 w-5 ${formData.type === "order" ? "text-[#b85418]" : "text-[#475569]"}`} />
                    <span className="text-xs font-medium">Order Discount</span>
                    <span className="text-[10px] text-[#475569]">Cart & Bill total</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setFormData({ 
                        ...formData, 
                        type: "product",
                        code: modalMode === "add" ? generateDiscountCode("product") : formData.code 
                      });
                    }}
                    className={`flex flex-col items-center gap-1.5 rounded-[3px] border p-3 text-center transition-all cursor-pointer ${
                      formData.type === "product"
                        ? "border-[#c59b41] bg-[#fcf3cf] text-[#78350f] ring-1 ring-[#c59b41]"
                        : "border-[#cbd5e1] bg-[#f4f5f7] hover:border-[#c59b41] text-[#334155]"
                    }`}
                  >
                    <Boxes className={`h-5 w-5 ${formData.type === "product" ? "text-[#78350f]" : "text-[#475569]"}`} />
                    <span className="text-xs font-medium">Product Discount</span>
                    <span className="text-[10px] text-[#475569]">Specific item / category</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setFormData({ 
                        ...formData, 
                        type: "customer",
                        code: modalMode === "add" ? generateDiscountCode("customer") : formData.code 
                      });
                    }}
                    className={`flex flex-col items-center gap-1.5 rounded-[3px] border p-3 text-center transition-all cursor-pointer ${
                      formData.type === "customer"
                        ? "border-[#7a63b8] bg-[#e6e8fa] text-[#312e81] ring-1 ring-[#7a63b8]"
                        : "border-[#cbd5e1] bg-[#f4f5f7] hover:border-[#7a63b8] text-[#334155]"
                    }`}
                  >
                    <Users className={`h-5 w-5 ${formData.type === "customer" ? "text-[#312e81]" : "text-[#475569]"}`} />
                    <span className="text-xs font-medium">Customer Discount</span>
                    <span className="text-[10px] text-[#475569]">VIP & member tiers</span>
                  </button>
                </div>
              </div>

              {/* Basic Fields: Name, Code, Method, Value */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Discount Name */}
                <div>
                  <label className="block text-xs font-medium text-[#991b1b] mb-1">
                    Discount Name *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Diwali Bonanza, Flat 200 Off"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  />
                </div>

                {/* Discount Code with Generator */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-medium text-[#991b1b]">
                      Discount Code *
                    </label>
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, code: generateDiscountCode(formData.type) })}
                      className="text-[10px] font-medium text-[#b85418] hover:text-[#0f172a] cursor-pointer flex items-center gap-0.5"
                    >
                      <Sparkles className="h-3 w-3" />
                      Generate Code
                    </button>
                  </div>
                  <input
                    type="text"
                    required
                    placeholder="e.g. DIWALI10, ORD-9821"
                    value={formData.code}
                    onChange={(e) => setFormData({ ...formData, code: e.target.value.toUpperCase() })}
                    className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs font-mono font-medium text-[#0f172a] uppercase focus:border-[#0284c7] focus:outline-hidden"
                  />
                </div>

                {/* Method */}
                <div>
                  <label className="block text-xs font-medium text-[#991b1b] mb-1">
                    Discount Method *
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, method: "percentage" })}
                      className={`flex items-center justify-center gap-1 rounded border py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                        formData.method === "percentage"
                          ? "border-[#99d8b5] bg-[#ddf7ec] text-[#0e6b4c] font-medium"
                          : "border-[#cbd5e1] bg-[#f4f5f7] text-[#334155] hover:bg-[#eef7fc]"
                      }`}
                    >
                      <Percent className="h-3 w-3" />
                      Percentage (%)
                    </button>

                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, method: "fixed" })}
                      className={`flex items-center justify-center gap-1 rounded border py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                        formData.method === "fixed"
                          ? "border-[#99d8b5] bg-[#ddf7ec] text-[#0e6b4c] font-medium"
                          : "border-[#cbd5e1] bg-[#f4f5f7] text-[#334155] hover:bg-[#eef7fc]"
                      }`}
                    >
                      <span>₹ Fixed Amount</span>
                    </button>
                  </div>
                </div>

                {/* Value */}
                <div>
                  <label className="block text-xs font-medium text-[#991b1b] mb-1">
                    Discount Value ({formData.method === "percentage" ? "%" : "₹"}) *
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      required
                      min={1}
                      max={formData.method === "percentage" ? 100 : 999999}
                      value={formData.value || ""}
                      onChange={(e) => setFormData({ ...formData, value: parseFloat(e.target.value) || 0 })}
                      className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs font-mono font-medium text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden pr-8"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-mono text-[#475569]">
                      {formData.method === "percentage" ? "%" : "₹"}
                    </span>
                  </div>
                </div>
              </div>

              {/* Dynamic Type-Specific Rules */}
              <div className="rounded-[3px] border border-[#cbd5e1] bg-[#f4f5f7] p-3.5 space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-medium text-[#0f172a]">
                  <SlidersHorizontal className="h-3.5 w-3.5 text-[#b85418]" />
                  <span>
                    {formData.type === "order" && "Order Discount Rules"}
                    {formData.type === "product" && "Product Discount Rules"}
                    {formData.type === "customer" && "Customer Discount Rules"}
                  </span>
                </div>

                {/* If Order Discount */}
                {formData.type === "order" && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-[#991b1b] mb-1">
                        Minimum Cart / Order Value (₹)
                      </label>
                      <input
                        type="number"
                        min={0}
                        placeholder="0 for no minimum"
                        value={formData.minOrderValue || ""}
                        onChange={(e) => setFormData({ ...formData, minOrderValue: parseFloat(e.target.value) || 0 })}
                        className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                      />
                    </div>

                    <div>
                      <label className="block text-xs text-[#991b1b] mb-1">
                        Maximum Discount Cap (₹)
                      </label>
                      <input
                        type="number"
                        min={0}
                        placeholder="0 for no maximum cap"
                        value={formData.maxDiscountAmount || ""}
                        onChange={(e) => setFormData({ ...formData, maxDiscountAmount: parseFloat(e.target.value) || 0 })}
                        className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                      />
                    </div>
                  </div>
                )}

                {/* If Product Discount */}
                {formData.type === "product" && (
                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs text-[#991b1b] mb-1">
                        Applicable Level
                      </label>
                      <div className="grid grid-cols-3 gap-2">
                        {[
                          { val: "all", label: "All Products" },
                          { val: "category", label: "Specific Category" },
                          { val: "product", label: "Specific Product" },
                        ].map((lvl) => (
                          <button
                            type="button"
                            key={lvl.val}
                            onClick={() => setFormData({ ...formData, applicableLevel: lvl.val as "all" | "category" | "product" })}
                            className={`rounded border py-1 px-2 text-xs font-medium cursor-pointer transition-colors ${
                              formData.applicableLevel === lvl.val
                                ? "border-[#c59b41] bg-[#fcf3cf] text-[#78350f] font-medium"
                                : "border-[#cbd5e1] bg-white text-[#334155] hover:bg-[#eef7fc]"
                            }`}
                          >
                            {lvl.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {formData.applicableLevel === "category" && (
                      <div>
                        <label className="block text-xs text-[#991b1b] mb-1">
                          Select Category
                        </label>
                        <SearchableDropdown
                          size="sm"
                          allowClear
                          placeholder="-- Choose Category --"
                          searchPlaceholder="Search category..."
                          value={formData.targetCategoryId || ""}
                          onChange={(val) => {
                            const selectedCat = categoryOptions.find((c) => c.id === val);
                            setFormData({
                              ...formData,
                              targetCategoryId: val,
                              targetCategoryName: selectedCat ? selectedCat.name : "",
                            });
                          }}
                          options={categoryOptions.map((c) => ({ value: c.id, label: c.name }))}
                        />
                      </div>
                    )}

                    {formData.applicableLevel === "product" && (
                      <div>
                        <label className="block text-xs text-[#991b1b] mb-1">
                          Select Product
                        </label>
                        <SearchableDropdown
                          size="sm"
                          allowClear
                          placeholder="-- Choose Product --"
                          searchPlaceholder="Search product or barcode..."
                          value={formData.targetProductId || ""}
                          onChange={(val) => {
                            const selectedProd = productOptions.find((p) => p.id === val);
                            setFormData({
                              ...formData,
                              targetProductId: val,
                              targetProductName: selectedProd ? selectedProd.name : "",
                              targetBarcode: selectedProd?.barcode || "",
                            });
                          }}
                          options={productOptions.map((p) => {
                            const codePart = [p.shortcode, p.sku, p.barcode].filter(Boolean)[0] || "";
                            return {
                              value: p.id,
                              label: codePart ? `${codePart} — ${p.name}` : p.name,
                              sublabel: p.barcode && p.barcode !== codePart ? `BC: ${p.barcode}` : undefined,
                            };
                          })}
                        />
                      </div>
                    )}

                    <div>
                      <label className="block text-xs text-[#991b1b] mb-1">
                        Minimum Item Quantity (Buy X units)
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={formData.minQuantity || 1}
                        onChange={(e) => setFormData({ ...formData, minQuantity: parseInt(e.target.value) || 1 })}
                        className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                      />
                    </div>
                  </div>
                )}

                {/* If Customer Discount */}
                {formData.type === "customer" && (
                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs text-[#991b1b] mb-1">
                        Target Customer Segment
                      </label>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {[
                          { val: "all", label: "All Customers" },
                          { val: "group", label: "Customer Group" },
                          { val: "tier", label: "Classification Tier" },
                          { val: "specific_customer", label: "Specific Customer" },
                        ].map((t) => (
                          <button
                            type="button"
                            key={t.val}
                            onClick={() => setFormData({ ...formData, customerTarget: t.val as "all" | "group" | "tier" | "specific_customer" })}
                            className={`rounded border py-1 px-2 text-xs font-medium cursor-pointer transition-colors ${
                              formData.customerTarget === t.val
                                ? "border-[#7a63b8] bg-[#e6e8fa] text-[#312e81] font-medium"
                                : "border-[#cbd5e1] bg-white text-[#334155] hover:bg-[#eef7fc]"
                            }`}
                          >
                            {t.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {formData.customerTarget === "group" && (
                      <div>
                        <label className="block text-xs text-[#991b1b] mb-1">
                          Select Customer Group
                        </label>
                        <SearchableDropdown
                          size="sm"
                          value={formData.targetCustomerGroup || "Privilege / VIP"}
                          onChange={(val) => setFormData({ ...formData, targetCustomerGroup: val })}
                          searchPlaceholder="Search customer group..."
                          options={CUSTOMER_GROUPS.map((g) => ({ value: g, label: g }))}
                        />
                      </div>
                    )}

                    {formData.customerTarget === "tier" && (
                      <div>
                        <label className="block text-xs text-[#991b1b] mb-1">
                          Select Classification / Loyalty Tier
                        </label>
                        <SearchableDropdown
                          size="sm"
                          value={formData.targetCustomerTier || "Gold Tier"}
                          onChange={(val) => setFormData({ ...formData, targetCustomerTier: val })}
                          searchPlaceholder="Search tier..."
                          options={CUSTOMER_TIERS.map((t) => ({ value: t, label: t }))}
                        />
                      </div>
                    )}

                    {formData.customerTarget === "specific_customer" && (
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-xs text-[#991b1b] mb-1">
                            Customer Code / Phone
                          </label>
                          <input
                            type="text"
                            placeholder="e.g. MC8539 or 9876543210"
                            value={formData.targetCustomerCode || ""}
                            onChange={(e) => setFormData({ ...formData, targetCustomerCode: e.target.value })}
                            className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-[#991b1b] mb-1">
                            Customer Name
                          </label>
                          <input
                            type="text"
                            placeholder="e.g. Rajesh Sharma"
                            value={formData.targetCustomerName || ""}
                            onChange={(e) => setFormData({ ...formData, targetCustomerName: e.target.value })}
                            className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                          />
                        </div>
                      </div>
                    )}

                    <div className="flex items-center gap-2 pt-1">
                      <input
                        type="checkbox"
                        id="applyOnNonDisc"
                        checked={!!formData.applyOnNonDiscountedOnly}
                        onChange={(e) => setFormData({ ...formData, applyOnNonDiscountedOnly: e.target.checked })}
                        className="h-4 w-4 rounded border-[#cbd5e1] text-[#2e6f52] focus:ring-[#0284c7] cursor-pointer"
                      />
                      <label htmlFor="applyOnNonDisc" className="text-xs text-[#991b1b] cursor-pointer">
                        Apply discount on non-discounted items only
                      </label>
                    </div>
                  </div>
                )}
              </div>

              {/* Store & Date Constraints */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {/* Store Branch */}
                <div>
                  <label className="block text-xs font-medium text-[#991b1b] mb-1">
                    Applicable Store
                  </label>
                  <SearchableDropdown
                    size="sm"
                    value={formData.store}
                    onChange={(val) => setFormData({ ...formData, store: val })}
                    searchPlaceholder="Search store..."
                    options={storeOptions.map((st) => ({ value: st, label: st }))}
                  />
                </div>

                {/* Start Date */}
                <div>
                  <label className="block text-xs font-medium text-[#991b1b] mb-1">
                    Valid From Date
                  </label>
                  <CustomDateTimePicker
                    mode="date"
                    size="sm"
                    allowClear={false}
                    value={formData.startDate}
                    onChange={(val) => setFormData({ ...formData, startDate: val })}
                    placeholder="Select start date..."
                  />
                </div>

                {/* End Date */}
                <div>
                  <label className="block text-xs font-medium text-[#991b1b] mb-1">
                    Valid Until Date
                  </label>
                  <CustomDateTimePicker
                    mode="date"
                    size="sm"
                    allowClear={false}
                    value={formData.endDate}
                    onChange={(val) => setFormData({ ...formData, endDate: val })}
                    placeholder="Select end date..."
                  />
                </div>
              </div>

              {/* Usage Limit and Status */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#991b1b] mb-1">
                    Total Usage Limit (0 for unlimited)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={formData.usageLimit || 0}
                    onChange={(e) => setFormData({ ...formData, usageLimit: parseInt(e.target.value) || 0 })}
                    className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#991b1b] mb-1">
                    Discount Status
                  </label>
                  <SearchableDropdown
                    size="sm"
                    value={formData.status}
                    onChange={(val) => setFormData({ ...formData, status: val as "active" | "inactive" })}
                    searchPlaceholder="Search status..."
                    options={[
                      { value: "active", label: "Active (Available for POS)" },
                      { value: "inactive", label: "Inactive / Paused" },
                    ]}
                  />
                </div>
              </div>

              {/* Description */}
              <div>
                <label className="block text-xs font-medium text-[#991b1b] mb-1">
                  Description / Terms & Conditions
                </label>
                <textarea
                  rows={2}
                  placeholder="Optional terms, e.g. applicable during festive weekend only..."
                  value={formData.description || ""}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden resize-none"
                />
              </div>

              {/* Modal Actions */}
              <div className="flex items-center justify-end gap-2 border-t border-[#cbd5e1] pt-3">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="rounded border border-[#cbd5e1] bg-[#f4f5f7] px-3.5 py-1.5 text-xs font-medium text-[#334155] hover:bg-[#eef7fc] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex items-center gap-1.5 rounded border border-[#14532d] bg-[#15803d] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#166534] disabled:opacity-50 cursor-pointer transition-colors shadow-xs"
                >
                  {saving && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
                  <span>{modalMode === "add" ? "Create Discount" : "Save Changes"}</span>
                </button>
              </div>
            </form>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {discountToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#14345c]/35 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm rounded-[3px] border border-[#cbd5e1] bg-white shadow-xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#96410f] bg-[#b85418] text-white px-4 py-2.5">
              <h3 className="text-xs font-medium text-white uppercase tracking-wider">Delete Discount Rule</h3>
              <button
                onClick={() => setDiscountToDelete(null)}
                className="rounded p-1 text-white/85 hover:bg-white/15 hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="p-5">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-[3px] bg-[#f6dfe1] text-[#8b1e2b] border border-[#e2b4b4] shrink-0">
                <Trash2 className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs text-[#334155]">
                  Are you sure you want to delete <span className="font-medium text-[#0f172a] font-mono">{discountToDelete.code}</span> ({discountToDelete.name})?
                </p>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-end gap-2 border-t border-[#dbe6f0] pt-3">
              <button
                onClick={() => setDiscountToDelete(null)}
                className="rounded border border-[#cbd5e1] bg-[#f4f5f7] px-3 py-1.5 text-xs font-medium text-[#334155] hover:bg-[#eef7fc] cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmDelete}
                className="rounded border border-[#842d31] bg-[#a64449] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#8f383d] cursor-pointer transition-colors"
              >
                Delete Rule
              </button>
            </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
