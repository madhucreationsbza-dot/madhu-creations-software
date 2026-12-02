"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { collection, doc, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "./AuthContext";
import SortableMenuList, { type DragHandleProps } from "./SortableMenuList";
import {
  AccordionGroupId,
  DEFAULT_SIDEBAR_ORDER,
  SidebarOrderConfig,
  TopLevelMenuId,
  loadSidebarOrderFromCache,
  normalizeSidebarOrder,
  saveSidebarOrderToCache,
} from "@/lib/sidebarOrder";
import {
  LayoutDashboard,
  Package,
  Boxes,
  FolderTree,
  SlidersHorizontal,
  ChevronDown,
  ChevronRight,
  ShoppingCart,
  Receipt,
  Users,
  Warehouse,
  Store,
  BarChart3,
  Settings,
  FileText,
  Inbox,
  Truck,
  Tag,
  Percent,
  UserCheck,
  QrCode,
  Calendar,
  CreditCard,
  Award,
  ShieldCheck,
  GripVertical,
  ArrowUpDown,
  Check,
  RotateCcw,
  X,
  RefreshCw,
  Barcode,
  ArrowLeftRight,
  ShoppingBag,
  Building2,
} from "lucide-react";

function DragHandle({ handleProps }: { handleProps: DragHandleProps | null }) {
  if (!handleProps) return null;
  return (
    <span
      role="button"
      tabIndex={-1}
      data-drag-handle={handleProps["data-drag-handle"]}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      title="Drag to reorder"
      className={`inline-flex items-center justify-center rounded p-0.5 text-zinc-400 hover:text-emerald-700 hover:bg-emerald-50 transition-colors shrink-0 ${
        handleProps.isDragging ? "cursor-grabbing text-emerald-700" : "cursor-grab"
      }`}
    >
      <GripVertical className="h-3.5 w-3.5" />
    </span>
  );
}

export default function Sidebar() {
  const pathname = usePathname();
  const { canView, isAdmin } = useAuth();

  const [productManagerOpen, setProductManagerOpen] = useState(true);
  const [stockManagerOpen, setStockManagerOpen] = useState(true);
  const [discountManagerOpen, setDiscountManagerOpen] = useState(true);
  const [employeeManagerOpen, setEmployeeManagerOpen] = useState(true);
  const [salesManagerOpen, setSalesManagerOpen] = useState(true);
  const [purchaseManagerOpen, setPurchaseManagerOpen] = useState(true);
  const [returnExchangeOpen, setReturnExchangeOpen] = useState(true);

  const [productCount, setProductCount] = useState<number | null>(null);
  const [categoryCount, setCategoryCount] = useState<number | null>(null);
  const [brandCount, setBrandCount] = useState<number | null>(null);
  const [variantCount, setVariantCount] = useState<number | null>(null);
  const [storeCount, setStoreCount] = useState<number | null>(null);
  const [warehouseCount, setWarehouseCount] = useState<number | null>(null);
  const [discountCount, setDiscountCount] = useState<number | null>(null);
  const [employeeCount, setEmployeeCount] = useState<number | null>(null);
  const [salesCount, setSalesCount] = useState<number | null>(null);
  const [supplierCount, setSupplierCount] = useState<number | null>(null);

  // Saved + Draft Menu Order (Drag-and-drop is Admin-only; hydrate cache in effect to avoid SSR mismatch)
  const [savedOrder, setSavedOrder] = useState<SidebarOrderConfig>(() => normalizeSidebarOrder());
  const [draftOrder, setDraftOrder] = useState<SidebarOrderConfig | null>(null);
  const [isArranging, setIsArranging] = useState(false);
  const [savingOrder, setSavingOrder] = useState(false);
  const [orderNotice, setOrderNotice] = useState<string | null>(null);

  const activeOrder = isAdmin && draftOrder ? draftOrder : savedOrder;
  const hasUnsavedChanges =
    isAdmin &&
    draftOrder !== null &&
    JSON.stringify({ topLevel: draftOrder.topLevel, subItems: draftOrder.subItems }) !==
      JSON.stringify({ topLevel: savedOrder.topLevel, subItems: savedOrder.subItems });

  // Subscribe to Firestore counts & global saved sidebar order
  useEffect(() => {
    const cached = loadSidebarOrderFromCache();
    queueMicrotask(() => setSavedOrder(cached));

    let unsubProd: () => void = () => {};
    let unsubCat: () => void = () => {};
    let unsubBrand: () => void = () => {};
    let unsubVar: () => void = () => {};
    let unsubStores: () => void = () => {};
    let unsubWarehouses: () => void = () => {};
    let unsubDiscounts: () => void = () => {};
    let unsubEmployees: () => void = () => {};
    let unsubSales: () => void = () => {};
    let unsubSuppliers: () => void = () => {};
    let unsubOrder: () => void = () => {};

    try {
      unsubProd = onSnapshot(collection(db, "products"), (snap) => {
        setProductCount(snap.size);
      }, (err) => console.warn("Product listener notice:", err));

      unsubCat = onSnapshot(collection(db, "categories"), (snap) => {
        setCategoryCount(snap.size);
      }, (err) => console.warn("Category listener notice:", err));

      unsubBrand = onSnapshot(collection(db, "brands"), (snap) => {
        setBrandCount(snap.size);
      }, (err) => console.warn("Brand listener notice:", err));

      unsubVar = onSnapshot(collection(db, "variants"), (snap) => {
        setVariantCount(snap.size);
      }, (err) => console.warn("Variant listener notice:", err));

      unsubStores = onSnapshot(collection(db, "stores"), (snap) => {
        setStoreCount(snap.size);
      }, (err) => console.warn("Store listener notice:", err));

      unsubWarehouses = onSnapshot(collection(db, "warehouses"), (snap) => {
        setWarehouseCount(snap.size);
      }, (err) => console.warn("Warehouse listener notice:", err));

      unsubDiscounts = onSnapshot(collection(db, "discounts"), (snap) => {
        setDiscountCount(snap.size);
      }, (err) => console.warn("Discounts listener notice:", err));

      unsubEmployees = onSnapshot(collection(db, "employees"), (snap) => {
        setEmployeeCount(snap.size);
      }, (err) => console.warn("Employees listener notice:", err));

      unsubSales = onSnapshot(collection(db, "sales"), (snap) => {
        setSalesCount(snap.size);
      }, (err) => console.warn("Sales listener notice:", err));

      unsubSuppliers = onSnapshot(collection(db, "suppliers"), (snap) => {
        setSupplierCount(snap.size);
      }, (err) => console.warn("Suppliers listener notice:", err));

      unsubOrder = onSnapshot(
        doc(db, "settings", "sidebarOrder"),
        (snap) => {
          if (snap.exists()) {
            const normalized = normalizeSidebarOrder(snap.data() as Partial<SidebarOrderConfig>);
            setSavedOrder(normalized);
            saveSidebarOrderToCache(normalized);
          }
        },
        (err) => console.warn("Sidebar order listener notice:", err)
      );
    } catch (e) {
      console.warn("Firestore listeners error:", e);
    }

    return () => {
      unsubProd();
      unsubCat();
      unsubBrand();
      unsubVar();
      unsubStores();
      unsubWarehouses();
      unsubDiscounts();
      unsubEmployees();
      unsubSales();
      unsubSuppliers();
      unsubOrder();
    };
  }, []);

  const isActive = (path: string) => {
    if (path === "/dashboard" && (pathname === "/dashboard" || pathname === "/")) return true;
    return pathname === path || pathname?.startsWith(path + "/");
  };

  // Visibility per permissions
  const showProducts = canView("/products");
  const showBarcodeGenerator = canView("/products/barcode");
  const showCategories = canView("/categories");
  const showBrands = canView("/brands");
  const showVariants = canView("/variants");
  const showProductSection = showProducts || showCategories || showBrands || showVariants;

  const showInventory = canView("/inventory");
  const showStoreRoom = canView("/store-room");
  const showStoreRequests = canView("/store-requests");
  const showStockTransfer = canView("/stock-transfer");
  const showStockSection = showInventory || showStoreRoom || showStoreRequests || showStockTransfer;

  const showDiscounts = canView("/discounts");

  const showEmployees = canView("/employees");
  const showIdCards = canView("/employees/id-cards");
  const showAttendance = canView("/employees/attendance");
  const showScan = canView("/employees/scan");
  const showEmployeeSection = showEmployees || showIdCards || showAttendance || showScan;

  const showPos = canView("/pos");
  const showSales = canView("/sales");
  const showEmployeeSales = canView("/sales/employee-sales");
  const showSalesSection = showPos || showSales || showEmployeeSales;

  const showPurchases = canView("/purchases");
  const showSuppliers = canView("/suppliers");
  const showPurchaseSection = showPurchases || showSuppliers;

  const showReturns = canView("/returns");
  const showExchanges = canView("/exchanges");
  const showReturnExchangeSection = showReturns || showExchanges;

  const showStores = canView("/stores");
  const showWarehouses = canView("/warehouses");
  const showCustomers = canView("/customers");
  const showAnalytics = canView("/analytics");
  const showLogs = canView("/logs");
  const showSettings = canView("/settings");

  const isProductManagerActive =
    isActive("/products") || isActive("/categories") || isActive("/brands") || isActive("/variants");
  const isStockManagerActive =
    isActive("/inventory") ||
    isActive("/store-room") ||
    isActive("/store-requests") ||
    isActive("/stock-transfer");
  const isDiscountManagerActive = isActive("/discounts");
  const isEmployeeManagerActive = isActive("/employees");
  const isSalesManagerActive = isActive("/pos") || isActive("/sales") || isActive("/orders");
  const isPurchaseManagerActive = isActive("/purchases") || isActive("/suppliers");
  const isReturnExchangeActive = isActive("/returns") || isActive("/exchanges");

  // Reorder Handlers (Admin-only)
  const handleTopLevelReorder = (nextTopLevel: TopLevelMenuId[]) => {
    if (!isAdmin) return;
    setDraftOrder((prev) => {
      const base = prev || savedOrder;
      return { ...base, topLevel: nextTopLevel };
    });
  };

  const handleSubItemReorder = (groupId: AccordionGroupId, nextVisibleSubIds: string[]) => {
    if (!isAdmin) return;
    setDraftOrder((prev) => {
      const base = prev || savedOrder;
      const fullCurrent = base.subItems[groupId] || [];
      const hidden = fullCurrent.filter((id) => !nextVisibleSubIds.includes(id));
      return {
        ...base,
        subItems: {
          ...base.subItems,
          [groupId]: [...nextVisibleSubIds, ...hidden],
        },
      };
    });
  };

  const handleSaveOrder = async () => {
    if (!isAdmin || !draftOrder) return;
    setSavingOrder(true);
    setOrderNotice(null);
    try {
      const res = await fetch("/api/settings/sidebar-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draftOrder),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        order?: SidebarOrderConfig;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.order) {
        throw new Error(data.error || "Failed to save sidebar order");
      }
      setSavedOrder(data.order);
      saveSidebarOrderToCache(data.order);
      setDraftOrder(null);
      setIsArranging(false);
      setOrderNotice("Saved!");
      setTimeout(() => setOrderNotice(null), 2500);
    } catch (err) {
      setOrderNotice(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSavingOrder(false);
    }
  };

  const handleCancelArrange = () => {
    setDraftOrder(null);
    setIsArranging(false);
    setOrderNotice(null);
  };

  const handleResetDefault = () => {
    if (!isAdmin) return;
    setDraftOrder(normalizeSidebarOrder(DEFAULT_SIDEBAR_ORDER));
  };

  const visibleTopLevelIds = activeOrder.topLevel.filter((id) => {
    switch (id) {
      case "dashboard":
        return canView("/dashboard");
      case "product_manager":
        return showProductSection;
      case "barcode_generator":
        return showBarcodeGenerator;
      case "stock_manager":
        return showStockSection;
      case "discount_manager":
        return showDiscounts;
      case "employee_manager":
        return showEmployeeSection;
      case "sales_manager":
        return showSalesSection;
      case "purchase_manager":
        return showPurchaseSection;
      case "return_exchange_manager":
        return showReturnExchangeSection;
      case "stores":
        return showStores;
      case "warehouses":
        return showWarehouses;
      case "customers":
        return showCustomers;
      case "analytics":
        return showAnalytics;
      case "logs":
        return showLogs;
      default:
        return false;
    }
  });

  const renderSubItem = (
    subId: string,
    dragHandleProps: DragHandleProps | null,
    isDragging: boolean
  ) => {
    const dragBorder = isDragging ? "bg-emerald-50/50" : "";
    switch (subId) {
      case "products": {
        const productsActive = isActive("/products") && !isActive("/products/barcode");
        return (
          <div className={`flex items-center gap-1 rounded-md ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/products"
              className={`flex-1 flex items-center justify-between rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                productsActive
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <div className="flex items-center gap-2">
                <Boxes className={`h-3.5 w-3.5 shrink-0 ${productsActive ? "text-zinc-900" : "text-zinc-400"}`} />
                <span>Products</span>
              </div>
              <span
                suppressHydrationWarning
                className="text-[10px] text-zinc-600 font-mono font-medium bg-zinc-100 px-1.5 py-0.2 rounded border border-zinc-200"
              >
                {productCount !== null ? productCount : "—"}
              </span>
            </Link>
          </div>
        );
      }
      case "categories":
        return (
          <div className={`flex items-center gap-1 rounded-md ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/categories"
              className={`flex-1 flex items-center justify-between rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/categories")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <div className="flex items-center gap-2">
                <FolderTree className={`h-3.5 w-3.5 shrink-0 ${isActive("/categories") ? "text-zinc-900" : "text-zinc-400"}`} />
                <span>Categories</span>
              </div>
              <span
                suppressHydrationWarning
                className="text-[10px] text-emerald-700 font-mono font-medium bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200/50"
              >
                {categoryCount !== null ? categoryCount : "—"}
              </span>
            </Link>
          </div>
        );
      case "brands":
        return (
          <div className={`flex items-center gap-1 rounded-md ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/brands"
              className={`flex-1 flex items-center justify-between rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/brands")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <div className="flex items-center gap-2">
                <Award className={`h-3.5 w-3.5 shrink-0 ${isActive("/brands") ? "text-zinc-900" : "text-zinc-400"}`} />
                <span>Brands</span>
              </div>
              <span
                suppressHydrationWarning
                className="text-[10px] text-emerald-700 font-mono font-medium bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200/50"
              >
                {brandCount !== null ? brandCount : "—"}
              </span>
            </Link>
          </div>
        );
      case "variants":
        return (
          <div className={`flex items-center gap-1 rounded-md ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/variants"
              className={`flex-1 flex items-center justify-between rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/variants")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <div className="flex items-center gap-2">
                <SlidersHorizontal className={`h-3.5 w-3.5 shrink-0 ${isActive("/variants") ? "text-zinc-900" : "text-zinc-400"}`} />
                <span>Variants</span>
              </div>
              <span
                suppressHydrationWarning
                className="text-[10px] text-emerald-700 font-mono font-medium bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200/50"
              >
                {variantCount !== null ? variantCount : "—"}
              </span>
            </Link>
          </div>
        );
      case "inventory":
        return (
          <div className={`flex items-center gap-1 rounded-md ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/inventory"
              className={`flex-1 flex items-center gap-2 rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/inventory")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <Warehouse className={`h-3.5 w-3.5 shrink-0 ${isActive("/inventory") ? "text-zinc-900" : "text-zinc-400"}`} />
              <span>Inventory Stock</span>
            </Link>
          </div>
        );
      case "store_room":
        return (
          <div className={`flex items-center gap-1 rounded-md ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/store-room"
              className={`flex-1 flex items-center gap-2 rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/store-room")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <Store className={`h-3.5 w-3.5 shrink-0 ${isActive("/store-room") ? "text-zinc-900" : "text-zinc-400"}`} />
              <span>Store Room</span>
            </Link>
          </div>
        );
      case "store_requests":
        return (
          <div className={`flex items-center gap-1 rounded-md ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/store-requests"
              className={`flex-1 flex items-center gap-2 rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/store-requests")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <Inbox className={`h-3.5 w-3.5 shrink-0 ${isActive("/store-requests") ? "text-zinc-900" : "text-zinc-400"}`} />
              <span>Store Requests</span>
            </Link>
          </div>
        );
      case "stock_transfer":
        return (
          <div className={`flex items-center gap-1 rounded-md ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/stock-transfer"
              className={`flex-1 flex items-center gap-2 rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/stock-transfer")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <Truck className={`h-3.5 w-3.5 shrink-0 ${isActive("/stock-transfer") ? "text-zinc-900" : "text-zinc-400"}`} />
              <span>Stock Transfer</span>
            </Link>
          </div>
        );
      case "discounts_all":
        return (
          <div className={`flex items-center gap-1 rounded-md ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/discounts"
              className={`flex-1 flex items-center justify-between rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                pathname === "/discounts"
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <div className="flex items-center gap-2">
                <Percent className={`h-3.5 w-3.5 shrink-0 ${pathname === "/discounts" ? "text-zinc-900" : "text-zinc-400"}`} />
                <span>All Discounts</span>
              </div>
              <span
                suppressHydrationWarning
                className="text-[10px] text-emerald-700 font-mono font-medium bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200/50"
              >
                {discountCount !== null ? discountCount : "—"}
              </span>
            </Link>
          </div>
        );
      case "discounts_order":
        return (
          <div className={`flex items-center gap-1 rounded-md ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/discounts/order"
              className={`flex-1 flex items-center gap-2 rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/discounts/order")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <ShoppingCart className={`h-3.5 w-3.5 shrink-0 ${isActive("/discounts/order") ? "text-blue-700" : "text-zinc-400"}`} />
              <span>Order Discounts</span>
            </Link>
          </div>
        );
      case "discounts_product":
        return (
          <div className={`flex items-center gap-1 rounded-md ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/discounts/product"
              className={`flex-1 flex items-center gap-2 rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/discounts/product")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <Boxes className={`h-3.5 w-3.5 shrink-0 ${isActive("/discounts/product") ? "text-amber-700" : "text-zinc-400"}`} />
              <span>Product Discounts</span>
            </Link>
          </div>
        );
      case "discounts_customer":
        return (
          <div className={`flex items-center gap-1 rounded-md ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/discounts/customer"
              className={`flex-1 flex items-center gap-2 rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/discounts/customer")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <Users className={`h-3.5 w-3.5 shrink-0 ${isActive("/discounts/customer") ? "text-purple-700" : "text-zinc-400"}`} />
              <span>Customer Discounts</span>
            </Link>
          </div>
        );
      case "employees":
        return (
          <div className={`flex items-center gap-1 rounded-md ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/employees"
              className={`flex-1 flex items-center justify-between rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                pathname === "/employees"
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <div className="flex items-center gap-2">
                <Users className={`h-3.5 w-3.5 shrink-0 ${pathname === "/employees" ? "text-zinc-900" : "text-zinc-400"}`} />
                <span>Employees</span>
              </div>
              <span
                suppressHydrationWarning
                className="text-[10px] text-emerald-700 font-mono font-medium bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200/50"
              >
                {employeeCount !== null ? employeeCount : "—"}
              </span>
            </Link>
          </div>
        );
      case "employee_id_cards":
        return (
          <div className={`flex items-center gap-1 rounded-md ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/employees/id-cards"
              className={`flex-1 flex items-center gap-2 rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/employees/id-cards")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <CreditCard className={`h-3.5 w-3.5 shrink-0 ${isActive("/employees/id-cards") ? "text-emerald-700" : "text-zinc-400"}`} />
              <span>ID Cards</span>
            </Link>
          </div>
        );
      case "employee_attendance":
        return (
          <div className={`flex items-center gap-1 rounded-md ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/employees/attendance"
              className={`flex-1 flex items-center gap-2 rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/employees/attendance")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <Calendar className={`h-3.5 w-3.5 shrink-0 ${isActive("/employees/attendance") ? "text-blue-700" : "text-zinc-400"}`} />
              <span>Attendance</span>
            </Link>
          </div>
        );
      case "employee_scan":
        return (
          <div className={`flex items-center gap-1 rounded-md ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/employees/scan"
              className={`flex-1 flex items-center gap-2 rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/employees/scan")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <QrCode className={`h-3.5 w-3.5 shrink-0 ${isActive("/employees/scan") ? "text-emerald-700" : "text-zinc-400"}`} />
              <span>Scan Attendance</span>
            </Link>
          </div>
        );
      case "pos":
        return (
          <div className={`flex items-center gap-1 rounded-md ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/pos"
              className={`flex-1 flex items-center gap-2 rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/pos")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <ShoppingCart className={`h-3.5 w-3.5 shrink-0 ${isActive("/pos") ? "text-emerald-700" : "text-zinc-400"}`} />
              <span>POS Terminal</span>
            </Link>
          </div>
        );
      case "sales":
        return (
          <div className={`flex items-center gap-1 rounded-md ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/sales"
              className={`flex-1 flex items-center justify-between rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                pathname === "/sales" || isActive("/orders")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <div className="flex items-center gap-2">
                <Receipt className={`h-3.5 w-3.5 shrink-0 ${pathname === "/sales" || isActive("/orders") ? "text-emerald-700" : "text-zinc-400"}`} />
                <span>Sales &amp; Invoices</span>
              </div>
              <span
                suppressHydrationWarning
                className="text-[10px] text-zinc-600 font-mono font-medium bg-zinc-100 px-1.5 py-0.2 rounded border border-zinc-200"
              >
                {salesCount !== null ? salesCount : "—"}
              </span>
            </Link>
          </div>
        );
      case "employee_sales":
        return (
          <div className={`flex items-center gap-1 rounded-md ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/sales/employee-sales"
              className={`flex-1 flex items-center gap-2 rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/sales/employee-sales")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <Award className={`h-3.5 w-3.5 shrink-0 ${isActive("/sales/employee-sales") ? "text-purple-700" : "text-zinc-400"}`} />
              <span>Employee Sales</span>
            </Link>
          </div>
        );
      case "returns":
        return (
          <div className={`flex items-center gap-1 rounded-md ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/returns"
              className={`flex-1 flex items-center gap-2 rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/returns")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <RotateCcw className={`h-3.5 w-3.5 shrink-0 ${isActive("/returns") ? "text-amber-700" : "text-zinc-400"}`} />
              <span>Returns</span>
            </Link>
          </div>
        );
      case "exchanges":
        return (
          <div className={`flex items-center gap-1 rounded-md ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/exchanges"
              className={`flex-1 flex items-center gap-2 rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/exchanges")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <ArrowLeftRight className={`h-3.5 w-3.5 shrink-0 ${isActive("/exchanges") ? "text-blue-700" : "text-zinc-400"}`} />
              <span>Exchanges</span>
            </Link>
          </div>
        );
      case "purchases":
        return (
          <div className={`flex items-center gap-1 rounded-md ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/purchases"
              className={`flex-1 flex items-center gap-2 rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/purchases")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <ShoppingBag className={`h-3.5 w-3.5 shrink-0 ${isActive("/purchases") ? "text-emerald-700" : "text-zinc-400"}`} />
              <span>Purchases</span>
            </Link>
          </div>
        );
      case "suppliers":
        return (
          <div className={`flex items-center gap-1 rounded-md ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/suppliers"
              className={`flex-1 flex items-center justify-between rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/suppliers")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <div className="flex items-center gap-2">
                <Building2 className={`h-3.5 w-3.5 shrink-0 ${isActive("/suppliers") ? "text-emerald-700" : "text-zinc-400"}`} />
                <span>Suppliers</span>
              </div>
              <span
                suppressHydrationWarning
                className="text-[10px] text-emerald-700 font-mono font-medium bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200/50"
              >
                {supplierCount !== null ? supplierCount : "—"}
              </span>
            </Link>
          </div>
        );
      default:
        return null;
    }
  };

  const getVisibleSubItems = (groupId: AccordionGroupId): string[] => {
    const raw = activeOrder.subItems[groupId] || [];
    return raw.filter((subId) => {
      switch (subId) {
        case "products":
          return showProducts;
        case "categories":
          return showCategories;
        case "brands":
          return showBrands;
        case "variants":
          return showVariants;
        case "inventory":
          return showInventory;
        case "store_room":
          return showStoreRoom;
        case "store_requests":
          return showStoreRequests;
        case "stock_transfer":
          return showStockTransfer;
        case "discounts_all":
        case "discounts_order":
        case "discounts_product":
        case "discounts_customer":
          return showDiscounts;
        case "employees":
          return showEmployees;
        case "employee_id_cards":
          return showIdCards;
        case "employee_attendance":
          return showAttendance;
        case "employee_scan":
          return showScan;
        case "pos":
          return showPos;
        case "sales":
          return showSales;
        case "employee_sales":
          return showEmployeeSales;
        case "returns":
          return showReturns;
        case "exchanges":
          return showExchanges;
        case "purchases":
          return showPurchases;
        case "suppliers":
          return showSuppliers;
        default:
          return false;
      }
    });
  };

  const renderTopLevelItem = (
    id: TopLevelMenuId,
    dragHandleProps: DragHandleProps | null,
    isDragging: boolean
  ) => {
    const rowHighlight = isDragging ? "bg-emerald-50/40 rounded-lg" : "";

    switch (id) {
      case "dashboard":
        return (
          <div className={`flex items-center gap-1 rounded-md ${rowHighlight}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/dashboard"
              className={`flex-1 flex items-center gap-2.5 rounded-md px-2.5 py-1.5 font-medium cursor-pointer transition-all ${
                isActive("/dashboard")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <LayoutDashboard className={`h-4 w-4 shrink-0 ${isActive("/dashboard") ? "text-zinc-900" : "text-zinc-500"}`} />
              <span>Dashboard</span>
            </Link>
          </div>
        );

      case "product_manager": {
        const subItems = getVisibleSubItems("product_manager");
        return (
          <div className={`pt-0.5 ${rowHighlight}`}>
            <div className="flex items-center gap-1">
              <DragHandle handleProps={dragHandleProps} />
              <button
                type="button"
                onClick={() => setProductManagerOpen(!productManagerOpen)}
                className={`flex-1 flex items-center justify-between rounded-md px-2.5 py-1.5 font-medium cursor-pointer transition-all ${
                  isProductManagerActive
                    ? "text-zinc-900 bg-zinc-50/70"
                    : "text-zinc-700 hover:bg-zinc-50 hover:text-zinc-900"
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Package className={`h-4 w-4 shrink-0 ${isProductManagerActive ? "text-emerald-600" : "text-zinc-500"}`} />
                  <span className="font-medium">Product Manager</span>
                </div>
                {productManagerOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
                )}
              </button>
            </div>

            {productManagerOpen && (
              <SortableMenuList
                items={subItems}
                enabled={isAdmin && isArranging}
                onReorder={(next) => handleSubItemReorder("product_manager", next)}
                className="mt-1 ml-4 pl-2 border-l border-zinc-200/80 space-y-0.5"
                renderItem={(subId, subHandle, subDragging) =>
                  renderSubItem(subId, subHandle, subDragging)
                }
              />
            )}
          </div>
        );
      }

      case "barcode_generator":
        return (
          <div className={`flex items-center gap-1 rounded-md ${rowHighlight}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/products/barcode"
              className={`flex-1 flex items-center gap-2.5 rounded-md px-2.5 py-1.5 font-medium cursor-pointer transition-all ${
                isActive("/products/barcode")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <Barcode className={`h-4 w-4 shrink-0 ${isActive("/products/barcode") ? "text-[#107548]" : "text-zinc-500"}`} />
              <span>Barcode Generator</span>
            </Link>
          </div>
        );

      case "stock_manager": {
        const subItems = getVisibleSubItems("stock_manager");
        return (
          <div className={`pt-0.5 ${rowHighlight}`}>
            <div className="flex items-center gap-1">
              <DragHandle handleProps={dragHandleProps} />
              <button
                type="button"
                onClick={() => setStockManagerOpen(!stockManagerOpen)}
                className={`flex-1 flex items-center justify-between rounded-md px-2.5 py-1.5 font-medium cursor-pointer transition-all ${
                  isStockManagerActive
                    ? "text-zinc-900 bg-zinc-50/70"
                    : "text-zinc-700 hover:bg-zinc-50 hover:text-zinc-900"
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Boxes className={`h-4 w-4 shrink-0 ${isStockManagerActive ? "text-emerald-600" : "text-zinc-500"}`} />
                  <span className="font-medium">Stock Manager</span>
                </div>
                {stockManagerOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
                )}
              </button>
            </div>

            {stockManagerOpen && (
              <SortableMenuList
                items={subItems}
                enabled={isAdmin && isArranging}
                onReorder={(next) => handleSubItemReorder("stock_manager", next)}
                className="mt-1 ml-4 pl-2 border-l border-zinc-200/80 space-y-0.5"
                renderItem={(subId, subHandle, subDragging) =>
                  renderSubItem(subId, subHandle, subDragging)
                }
              />
            )}
          </div>
        );
      }

      case "discount_manager": {
        const subItems = getVisibleSubItems("discount_manager");
        return (
          <div className={`pt-0.5 ${rowHighlight}`}>
            <div className="flex items-center gap-1">
              <DragHandle handleProps={dragHandleProps} />
              <button
                type="button"
                onClick={() => setDiscountManagerOpen(!discountManagerOpen)}
                className={`flex-1 flex items-center justify-between rounded-md px-2.5 py-1.5 font-medium cursor-pointer transition-all ${
                  isDiscountManagerActive
                    ? "text-zinc-900 bg-zinc-50/70"
                    : "text-zinc-700 hover:bg-zinc-50 hover:text-zinc-900"
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Tag className={`h-4 w-4 shrink-0 ${isDiscountManagerActive ? "text-emerald-600" : "text-zinc-500"}`} />
                  <span className="font-medium">Discount Manager</span>
                </div>
                {discountManagerOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
                )}
              </button>
            </div>

            {discountManagerOpen && (
              <SortableMenuList
                items={subItems}
                enabled={isAdmin && isArranging}
                onReorder={(next) => handleSubItemReorder("discount_manager", next)}
                className="mt-1 ml-4 pl-2 border-l border-zinc-200/80 space-y-0.5"
                renderItem={(subId, subHandle, subDragging) =>
                  renderSubItem(subId, subHandle, subDragging)
                }
              />
            )}
          </div>
        );
      }

      case "employee_manager": {
        const subItems = getVisibleSubItems("employee_manager");
        return (
          <div className={`pt-0.5 ${rowHighlight}`}>
            <div className="flex items-center gap-1">
              <DragHandle handleProps={dragHandleProps} />
              <button
                type="button"
                onClick={() => setEmployeeManagerOpen(!employeeManagerOpen)}
                className={`flex-1 flex items-center justify-between rounded-md px-2.5 py-1.5 font-medium cursor-pointer transition-all ${
                  isEmployeeManagerActive
                    ? "text-zinc-900 bg-zinc-50/70"
                    : "text-zinc-700 hover:bg-zinc-50 hover:text-zinc-900"
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <UserCheck className={`h-4 w-4 shrink-0 ${isEmployeeManagerActive ? "text-emerald-600" : "text-zinc-500"}`} />
                  <span className="font-medium">Employee Manager</span>
                </div>
                {employeeManagerOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
                )}
              </button>
            </div>

            {employeeManagerOpen && (
              <SortableMenuList
                items={subItems}
                enabled={isAdmin && isArranging}
                onReorder={(next) => handleSubItemReorder("employee_manager", next)}
                className="mt-1 ml-4 pl-2 border-l border-zinc-200/80 space-y-0.5"
                renderItem={(subId, subHandle, subDragging) =>
                  renderSubItem(subId, subHandle, subDragging)
                }
              />
            )}
          </div>
        );
      }

      case "sales_manager": {
        const subItems = getVisibleSubItems("sales_manager");
        return (
          <div className={`pt-0.5 ${rowHighlight}`}>
            <div className="flex items-center gap-1">
              <DragHandle handleProps={dragHandleProps} />
              <button
                type="button"
                onClick={() => setSalesManagerOpen(!salesManagerOpen)}
                className={`flex-1 flex items-center justify-between rounded-md px-2.5 py-1.5 font-medium cursor-pointer transition-all ${
                  isSalesManagerActive
                    ? "text-zinc-900 bg-zinc-50/70"
                    : "text-zinc-700 hover:bg-zinc-50 hover:text-zinc-900"
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Receipt className={`h-4 w-4 shrink-0 ${isSalesManagerActive ? "text-emerald-600" : "text-zinc-500"}`} />
                  <span className="font-medium">Sales Manager</span>
                </div>
                <div className="flex items-center gap-1.5">
                  {showSales && (
                    <span
                      suppressHydrationWarning
                      className="text-[10px] text-zinc-600 font-mono font-medium bg-zinc-100 px-1.5 py-0.2 rounded border border-zinc-200"
                    >
                      {salesCount !== null ? salesCount : "—"}
                    </span>
                  )}
                  {salesManagerOpen ? (
                    <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
                  )}
                </div>
              </button>
            </div>

            {salesManagerOpen && (
              <SortableMenuList
                items={subItems}
                enabled={isAdmin && isArranging}
                onReorder={(next) => handleSubItemReorder("sales_manager", next)}
                className="mt-1 pl-4 pr-1 space-y-0.5 border-l-2 border-zinc-100 ml-4"
                renderItem={(subId, subHandle, subDragging) =>
                  renderSubItem(subId, subHandle, subDragging)
                }
              />
            )}
          </div>
        );
      }

      case "purchase_manager": {
        const subItems = getVisibleSubItems("purchase_manager");
        return (
          <div className={`pt-0.5 ${rowHighlight}`}>
            <div className="flex items-center gap-1">
              <DragHandle handleProps={dragHandleProps} />
              <button
                type="button"
                onClick={() => setPurchaseManagerOpen(!purchaseManagerOpen)}
                className={`flex-1 flex items-center justify-between rounded-md px-2.5 py-1.5 font-medium cursor-pointer transition-all ${
                  isPurchaseManagerActive
                    ? "text-zinc-900 bg-zinc-50/70"
                    : "text-zinc-700 hover:bg-zinc-50 hover:text-zinc-900"
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <ShoppingBag
                    className={`h-4 w-4 shrink-0 ${isPurchaseManagerActive ? "text-emerald-600" : "text-zinc-500"}`}
                  />
                  <span className="font-medium truncate">Purchase Manager</span>
                </div>
                {purchaseManagerOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
                )}
              </button>
            </div>

            {purchaseManagerOpen && (
              <SortableMenuList
                items={subItems}
                enabled={isAdmin && isArranging}
                onReorder={(next) => handleSubItemReorder("purchase_manager", next)}
                className="mt-1 ml-4 pl-2 border-l border-zinc-200/80 space-y-0.5"
                renderItem={(subId, subHandle, subDragging) =>
                  renderSubItem(subId, subHandle, subDragging)
                }
              />
            )}
          </div>
        );
      }

      case "return_exchange_manager": {
        const subItems = getVisibleSubItems("return_exchange_manager");
        return (
          <div className={`pt-0.5 ${rowHighlight}`}>
            <div className="flex items-center gap-1">
              <DragHandle handleProps={dragHandleProps} />
              <button
                type="button"
                onClick={() => setReturnExchangeOpen(!returnExchangeOpen)}
                className={`flex-1 flex items-center justify-between rounded-md px-2.5 py-1.5 font-medium cursor-pointer transition-all ${
                  isReturnExchangeActive
                    ? "text-zinc-900 bg-zinc-50/70"
                    : "text-zinc-700 hover:bg-zinc-50 hover:text-zinc-900"
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <ArrowLeftRight
                    className={`h-4 w-4 shrink-0 ${isReturnExchangeActive ? "text-emerald-600" : "text-zinc-500"}`}
                  />
                  <span className="font-medium truncate">Return &amp; Exchange</span>
                </div>
                {returnExchangeOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
                )}
              </button>
            </div>

            {returnExchangeOpen && (
              <SortableMenuList
                items={subItems}
                enabled={isAdmin && isArranging}
                onReorder={(next) => handleSubItemReorder("return_exchange_manager", next)}
                className="mt-1 ml-4 pl-2 border-l border-zinc-200/80 space-y-0.5"
                renderItem={(subId, subHandle, subDragging) =>
                  renderSubItem(subId, subHandle, subDragging)
                }
              />
            )}
          </div>
        );
      }

      case "stores":
        return (
          <div className={`flex items-center gap-1 rounded-md ${rowHighlight}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/stores"
              className={`flex-1 flex items-center justify-between rounded-md px-2.5 py-1.5 font-medium cursor-pointer transition-colors ${
                isActive("/stores")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Store className="h-4 w-4 text-emerald-600" />
                <span>Stores</span>
              </div>
              <span
                suppressHydrationWarning
                className="text-[10px] text-zinc-600 font-mono font-medium bg-zinc-100 px-1.5 py-0.2 rounded border border-zinc-200"
              >
                {storeCount !== null ? storeCount : "—"}
              </span>
            </Link>
          </div>
        );

      case "warehouses":
        return (
          <div className={`flex items-center gap-1 rounded-md ${rowHighlight}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/warehouses"
              className={`flex-1 flex items-center justify-between rounded-md px-2.5 py-1.5 font-medium cursor-pointer transition-colors ${
                isActive("/warehouses")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Warehouse className="h-4 w-4 text-zinc-600" />
                <span>Warehouses</span>
              </div>
              <span
                suppressHydrationWarning
                className="text-[10px] text-zinc-600 font-mono font-medium bg-zinc-100 px-1.5 py-0.2 rounded border border-zinc-200"
              >
                {warehouseCount !== null ? warehouseCount : "—"}
              </span>
            </Link>
          </div>
        );

      case "customers":
        return (
          <div className={`flex items-center gap-1 rounded-md ${rowHighlight}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/customers"
              className={`flex-1 flex items-center gap-2.5 rounded-md px-2.5 py-1.5 font-medium cursor-pointer transition-colors ${
                isActive("/customers")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <Users className="h-4 w-4 text-zinc-500" />
              <span>Customers</span>
            </Link>
          </div>
        );

      case "analytics":
        return (
          <div className={`flex items-center gap-1 rounded-md ${rowHighlight}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/analytics"
              className={`flex-1 flex items-center gap-2.5 rounded-md px-2.5 py-1.5 font-medium cursor-pointer transition-colors ${
                isActive("/analytics")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <BarChart3 className="h-4 w-4 text-zinc-500" />
              <span>Analytics</span>
            </Link>
          </div>
        );

      case "logs":
        return (
          <div className={`flex items-center gap-1 rounded-md ${rowHighlight}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/logs"
              className={`flex-1 flex items-center gap-2.5 rounded-md px-2.5 py-1.5 font-medium cursor-pointer transition-colors ${
                isActive("/logs")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <FileText className="h-4 w-4 text-zinc-500" />
              <span>Audit Logs</span>
            </Link>
          </div>
        );

      default:
        return null;
    }
  };

  return (
    <aside className="w-56 shrink-0 border-r border-zinc-200 bg-white flex flex-col justify-between h-full text-xs select-none">
      {/* Admin-only Arrange Menu Top Bar */}
      {isAdmin && isArranging && (
        <div className="border-b border-emerald-200 bg-emerald-50/70 px-2.5 py-2 space-y-1.5 shrink-0">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-emerald-900">Drag items to reorder</span>
            <button
              type="button"
              onClick={handleResetDefault}
              className="inline-flex items-center gap-1 text-[10px] font-medium text-zinc-600 hover:text-zinc-900 cursor-pointer"
              title="Reset to default menu order"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset</span>
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleSaveOrder()}
              disabled={savingOrder || !hasUnsavedChanges}
              className="flex-1 flex items-center justify-center gap-1 rounded-md bg-[#107548] hover:bg-[#0d603a] py-1 text-[11px] font-semibold text-white disabled:opacity-50 cursor-pointer transition-colors"
            >
              {savingOrder ? (
                <RefreshCw className="h-3 w-3 animate-spin" />
              ) : (
                <Check className="h-3 w-3" />
              )}
              <span>{savingOrder ? "Saving..." : "Save Order"}</span>
            </button>
            <button
              type="button"
              onClick={handleCancelArrange}
              className="rounded-md border border-zinc-200 bg-white px-2 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
              title="Cancel reordering"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {orderNotice && !isArranging && (
        <div className="border-b border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] font-medium text-emerald-800 flex items-center justify-between shrink-0">
          <span>Menu order {orderNotice}</span>
          <Check className="h-3.5 w-3.5 text-emerald-600" />
        </div>
      )}

      {/* Primary Navigation List (Smooth FLIP Sortable for Admin) */}
      <div className="flex-1 overflow-y-auto py-3 px-2">
        <SortableMenuList
          items={visibleTopLevelIds}
          enabled={isAdmin && isArranging}
          onReorder={handleTopLevelReorder}
          className="space-y-1"
          renderItem={(id, dragHandleProps, isDragging) =>
            renderTopLevelItem(id, dragHandleProps, isDragging)
          }
        />
      </div>

      {/* Pinned Bottom Navigation: Arrange Menu (Admin-only), Staff (Admin-only), Settings */}
      {(isAdmin || showSettings) && (
        <div className="border-t border-zinc-200 p-2 space-y-1 bg-zinc-50/50">
          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                if (isArranging) {
                  handleCancelArrange();
                } else {
                  setDraftOrder(normalizeSidebarOrder(savedOrder));
                  setIsArranging(true);
                }
              }}
              className={`flex w-full items-center justify-between rounded-md px-2.5 py-2 font-medium cursor-pointer transition-colors ${
                isArranging
                  ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                  : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <ArrowUpDown className={`h-4 w-4 ${isArranging ? "text-emerald-600" : "text-zinc-500"}`} />
                <span>{isArranging ? "Done Arranging" : "Arrange Menu"}</span>
              </div>
              {hasUnsavedChanges && (
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
              )}
            </button>
          )}

          {isAdmin && (
            <Link
              href="/staff"
              className={`flex items-center gap-2.5 rounded-md px-2.5 py-2 font-medium cursor-pointer transition-colors ${
                isActive("/staff")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
              }`}
            >
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              <span>Staff</span>
            </Link>
          )}

          {showSettings && (
            <Link
              href="/settings"
              className={`flex items-center gap-2.5 rounded-md px-2.5 py-2 font-medium cursor-pointer transition-colors ${
                isActive("/settings")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
              }`}
            >
              <Settings className="h-4 w-4 text-zinc-500" />
              <span>Settings</span>
            </Link>
          )}
        </div>
      )}
    </aside>
  );
}
