"use client";

import { useState, useEffect, useRef, useLayoutEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { doc, onSnapshot } from "firebase/firestore";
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
  LayoutTemplate,
  ArrowLeftRight,
  ShoppingBag,
  Building2,
  TrendingUp,
  PanelLeftClose,
  PanelLeftOpen,
  type LucideIcon,
} from "lucide-react";

const SIDEBAR_COLLAPSED_STORAGE_KEY = "srk_sidebar_collapsed";

interface SubItemMeta {
  href: string;
  label: string;
  icon: LucideIcon;
  shortcut?: string;
  activeIconClass?: string;
  checkActive?: (pathname: string | null, isActive: (p: string) => boolean) => boolean;
}

const SUB_ITEM_META: Record<string, SubItemMeta> = {
  products: {
    href: "/products",
    label: "Products",
    icon: Boxes,
    shortcut: "Alt+M",
    checkActive: (_p, isActive) => isActive("/products") && !isActive("/products/barcode"),
  },
  categories: { href: "/categories", label: "Categories", icon: FolderTree, shortcut: "Alt+K" },
  brands: { href: "/brands", label: "Brands", icon: Award, shortcut: "Alt+G" },
  variants: { href: "/variants", label: "Variants", icon: SlidersHorizontal, shortcut: "Alt+V" },
  inventory: { href: "/inventory", label: "Inventory Stock", icon: Warehouse, shortcut: "Alt+I" },
  store_room: { href: "/store-room", label: "Store Room", icon: Store },
  store_requests: { href: "/store-requests", label: "Store Requests", icon: Inbox },
  stock_transfer: { href: "/stock-transfer", label: "Stock Transfer", icon: Truck },
  discounts_all: {
    href: "/discounts",
    label: "All Discounts",
    icon: Percent,
    shortcut: "Alt+D",
    checkActive: (pathname) => pathname === "/discounts",
  },
  discounts_order: {
    href: "/discounts/order",
    label: "Order Discounts",
    icon: ShoppingCart,
    activeIconClass: "text-blue-700",
  },
  discounts_product: {
    href: "/discounts/product",
    label: "Product Discounts",
    icon: Boxes,
    activeIconClass: "text-amber-700",
  },
  discounts_customer: {
    href: "/discounts/customer",
    label: "Customer Discounts",
    icon: Users,
    activeIconClass: "text-purple-700",
  },
  employees: {
    href: "/employees",
    label: "Employees",
    icon: Users,
    shortcut: "Alt+E",
    checkActive: (pathname) => pathname === "/employees",
  },
  employee_id_cards: {
    href: "/employees/id-cards",
    label: "ID Cards",
    icon: CreditCard,
    activeIconClass: "text-emerald-700",
  },
  employee_attendance: {
    href: "/employees/attendance",
    label: "Attendance",
    icon: Calendar,
    activeIconClass: "text-blue-700",
  },
  employee_scan: {
    href: "/employees/scan",
    label: "Scan Attendance",
    icon: QrCode,
    activeIconClass: "text-emerald-700",
  },
  pos: {
    href: "/pos",
    label: "POS Terminal",
    icon: ShoppingCart,
    shortcut: "Alt+O",
    activeIconClass: "text-emerald-700",
  },
  sales: {
    href: "/sales",
    label: "Sales & Invoices",
    icon: Receipt,
    shortcut: "Alt+S",
    activeIconClass: "text-emerald-700",
    checkActive: (pathname, isActive) => pathname === "/sales" || isActive("/orders"),
  },
  employee_sales: {
    href: "/sales/employee-sales",
    label: "Employee Sales",
    icon: Award,
    activeIconClass: "text-purple-700",
  },
  returns: {
    href: "/returns",
    label: "Returns",
    icon: RotateCcw,
    shortcut: "Alt+R",
    activeIconClass: "text-amber-700",
    checkActive: (pathname) => pathname === "/returns",
  },
  exchanges: {
    href: "/exchanges",
    label: "Exchanges",
    icon: ArrowLeftRight,
    shortcut: "Alt+X",
    activeIconClass: "text-blue-700",
  },
  return_exchange_report: {
    href: "/returns/report",
    label: "Return & Exchange Report",
    icon: BarChart3,
    activeIconClass: "text-emerald-700",
  },
  purchases: {
    href: "/purchases",
    label: "Purchases",
    icon: ShoppingBag,
    shortcut: "Alt+P",
    activeIconClass: "text-emerald-700",
    checkActive: (_p, isActive) => isActive("/purchases") && !isActive("/purchases/analytics"),
  },
  purchase_analytics: {
    href: "/purchases/analytics",
    label: "Purchase Analytics",
    icon: TrendingUp,
    activeIconClass: "text-emerald-700",
  },
  suppliers: {
    href: "/suppliers",
    label: "Suppliers",
    icon: Building2,
    shortcut: "Alt+U",
    activeIconClass: "text-emerald-700",
  },
  analytics_products: {
    href: "/analytics/products",
    label: "Product Analytics",
    icon: Boxes,
    activeIconClass: "text-amber-700",
  },
  analytics_categories: {
    href: "/analytics/categories",
    label: "Category Analytics",
    icon: FolderTree,
    activeIconClass: "text-blue-700",
  },
  analytics_sales: {
    href: "/analytics/sales",
    label: "Sales Analytics",
    icon: BarChart3,
    shortcut: "Alt+A",
    activeIconClass: "text-emerald-700",
    checkActive: (pathname, isActive) => pathname === "/analytics" || isActive("/analytics/sales"),
  },
};

interface HoverPopoverState {
  id: TopLevelMenuId | "arrange_menu" | "staff" | "settings";
  rect: { top: number; right: number; bottom: number; height: number };
}

function SidebarHoverPopover({
  anchorRect,
  onMouseEnter,
  onMouseLeave,
  children,
}: {
  anchorRect: HoverPopoverState["rect"];
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  children: React.ReactNode;
}) {
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const el = popoverRef.current;
    if (!el) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const rect = el.getBoundingClientRect();
    const clampedTop = Math.max(8, Math.min(anchorRect.top, vh - rect.height - 8));
    const preferredLeft = anchorRect.right + 8;
    const clampedLeft = Math.max(8, Math.min(preferredLeft, vw - rect.width - 8));
    el.style.top = `${clampedTop}px`;
    el.style.left = `${clampedLeft}px`;
    el.style.visibility = "visible";
  }, [anchorRect, children]);

  return createPortal(
    <div
      ref={popoverRef}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      style={{
        position: "fixed",
        top: `${anchorRect.top}px`,
        left: `${anchorRect.right + 8}px`,
        maxHeight: "calc(100vh - 16px)",
        visibility: "hidden",
      }}
      className="z-[200] overflow-y-auto overflow-x-visible rounded-[3px] border border-[#cbd5e1] bg-white shadow-xl text-xs select-none"
    >
      {children}
    </div>,
    document.body
  );
}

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
      className={`inline-flex items-center justify-center rounded-[3px] p-0.5 text-[#64748b] hover:text-[#0f172a] hover:bg-[#eef7fc] transition-colors shrink-0 ${
        handleProps.isDragging ? "cursor-grabbing text-[#0f172a]" : "cursor-grab"
      }`}
    >
      <GripVertical className="h-3.5 w-3.5" />
    </span>
  );
}

function ShortcutBadge({ keys }: { keys: string }) {
  return (
    <kbd className="ml-auto shrink-0 rounded-[3px] border border-[#cbd5e1] bg-[#f8fafc] px-1 py-0.5 text-[9px] font-mono font-medium text-[#475569]">
      {keys}
    </kbd>
  );
}

const SIDEBAR_SHORTCUTS: Array<{ key: string; path: string }> = [
  { key: "h", path: "/dashboard" },
  { key: "m", path: "/products" },
  { key: "k", path: "/categories" },
  { key: "g", path: "/brands" },
  { key: "v", path: "/variants" },
  { key: "b", path: "/products/barcode" },
  { key: "l", path: "/products/barcode/layouts" },
  { key: "i", path: "/inventory" },
  { key: "d", path: "/discounts" },
  { key: "e", path: "/employees" },
  { key: "o", path: "/pos" },
  { key: "s", path: "/sales" },
  { key: "p", path: "/purchases" },
  { key: "u", path: "/suppliers" },
  { key: "r", path: "/returns" },
  { key: "x", path: "/exchanges" },
  { key: "t", path: "/stores" },
  { key: "w", path: "/warehouses" },
  { key: "c", path: "/customers" },
  { key: "a", path: "/analytics/sales" },
  { key: ",", path: "/settings" },
];

export default function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const { canView, isAdmin } = useAuth();

  const [isCollapsed, setIsCollapsed] = useState(false);
  const [hoveredMenu, setHoveredMenu] = useState<HoverPopoverState | null>(null);
  const hoverCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [productManagerOpen, setProductManagerOpen] = useState(true);
  const [stockManagerOpen, setStockManagerOpen] = useState(true);
  const [discountManagerOpen, setDiscountManagerOpen] = useState(true);
  const [employeeManagerOpen, setEmployeeManagerOpen] = useState(true);
  const [salesManagerOpen, setSalesManagerOpen] = useState(true);
  const [purchaseManagerOpen, setPurchaseManagerOpen] = useState(true);
  const [returnExchangeOpen, setReturnExchangeOpen] = useState(true);
  const [analyticsOpen, setAnalyticsOpen] = useState(true);

  const clearHoverTimer = useCallback(() => {
    if (hoverCloseTimerRef.current) {
      clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
  }, []);

  const scheduleClosePopover = useCallback(() => {
    clearHoverTimer();
    hoverCloseTimerRef.current = setTimeout(() => {
      setHoveredMenu(null);
    }, 130);
  }, [clearHoverTimer]);

  const openPopoverForElement = useCallback(
    (id: HoverPopoverState["id"], el: HTMLElement | null) => {
      if (!isCollapsed || !el) return;
      clearHoverTimer();
      const r = el.getBoundingClientRect();
      setHoveredMenu({
        id,
        rect: { top: r.top, right: r.right, bottom: r.bottom, height: r.height },
      });
    },
    [clearHoverTimer, isCollapsed]
  );

  const handleToggleCollapse = () => {
    clearHoverTimer();
    setHoveredMenu(null);
    setIsCollapsed((prev) => {
      const next = !prev;
      if (next && isArranging) {
        setDraftOrder(null);
        setIsArranging(false);
      }
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, next ? "true" : "false");
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  useEffect(() => {
    try {
      const stored = localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY);
      if (stored === "true") {
        queueMicrotask(() => setIsCollapsed(true));
      }
    } catch {
      // Ignore storage errors
    }
    return () => clearHoverTimer();
  }, [clearHoverTimer]);

  useEffect(() => {
    queueMicrotask(() => setHoveredMenu(null));
  }, [pathname]);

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

  // Global Alt+Key shortcuts for Sidebar navigation (never disturbs Ctrl+C/V/X/P/S/F)
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const key = e.key.toLowerCase();
      const match = SIDEBAR_SHORTCUTS.find((item) => item.key === key);
      if (!match) return;
      if (!canView(match.path)) return;
      e.preventDefault();
      router.push(match.path);
    };
    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => {
      window.removeEventListener("keydown", handleGlobalKeyDown);
    };
  }, [canView, router]);

  // Subscribe to global saved sidebar order
  useEffect(() => {
    const cached = loadSidebarOrderFromCache();
    queueMicrotask(() => setSavedOrder(cached));

    let unsubOrder: () => void = () => {};

    try {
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
  const showPurchaseAnalytics = canView("/purchases/analytics");
  const showSuppliers = canView("/suppliers");
  const showPurchaseSection = showPurchases || showPurchaseAnalytics || showSuppliers;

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
      case "barcode_layouts":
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
    const dragBorder = isDragging ? "bg-[#eef7fc]" : "";
    const activeSubCls = "bg-[#eef7fc] text-[#0f172a] border border-[#83c7ed] font-medium";
    const idleSubCls = "text-[#334155] hover:bg-[#f1f5f9] hover:text-[#0f172a] border border-transparent";
    switch (subId) {
      case "products": {
        const productsActive = isActive("/products") && !isActive("/products/barcode");
        return (
          <div className={`flex items-center gap-1 rounded ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/products"
              className={`flex-1 flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer transition-colors ${
                productsActive ? activeSubCls : idleSubCls
              }`}
            >
              <Boxes className={`h-3.5 w-3.5 shrink-0 ${productsActive ? "text-[#1e5cb3]" : "text-[#4f77a3]"}`} />
              <span>Products</span>
              <ShortcutBadge keys="Alt+M" />
            </Link>
          </div>
        );
      }
      case "categories":
        return (
          <div className={`flex items-center gap-1 rounded ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/categories"
              className={`flex-1 flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/categories") ? activeSubCls : idleSubCls
              }`}
            >
              <FolderTree className={`h-3.5 w-3.5 shrink-0 ${isActive("/categories") ? "text-[#785415]" : "text-[#947233]"}`} />
              <span>Categories</span>
              <ShortcutBadge keys="Alt+K" />
            </Link>
          </div>
        );
      case "brands":
        return (
          <div className={`flex items-center gap-1 rounded ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/brands"
              className={`flex-1 flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/brands") ? activeSubCls : idleSubCls
              }`}
            >
              <Award className={`h-3.5 w-3.5 shrink-0 ${isActive("/brands") ? "text-[#4d358a]" : "text-[#6b55a3]"}`} />
              <span>Brands</span>
              <ShortcutBadge keys="Alt+G" />
            </Link>
          </div>
        );
      case "variants":
        return (
          <div className={`flex items-center gap-1 rounded ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/variants"
              className={`flex-1 flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/variants") ? activeSubCls : idleSubCls
              }`}
            >
              <SlidersHorizontal className={`h-3.5 w-3.5 shrink-0 ${isActive("/variants") ? "text-[#145561]" : "text-[#3d7b87]"}`} />
              <span>Variants</span>
              <ShortcutBadge keys="Alt+V" />
            </Link>
          </div>
        );
      case "inventory":
        return (
          <div className={`flex items-center gap-1 rounded ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/inventory"
              className={`flex-1 flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/inventory") ? activeSubCls : idleSubCls
              }`}
            >
              <Warehouse className={`h-3.5 w-3.5 shrink-0 ${isActive("/inventory") ? "text-[#1e5cb3]" : "text-[#4f77a3]"}`} />
              <span>Inventory Stock</span>
              <ShortcutBadge keys="Alt+I" />
            </Link>
          </div>
        );
      case "store_room":
        return (
          <div className={`flex items-center gap-1 rounded ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/store-room"
              className={`flex-1 flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/store-room") ? activeSubCls : idleSubCls
              }`}
            >
              <Store className={`h-3.5 w-3.5 shrink-0 ${isActive("/store-room") ? "text-[#1e663d]" : "text-[#458560]"}`} />
              <span>Store Room</span>
            </Link>
          </div>
        );
      case "store_requests":
        return (
          <div className={`flex items-center gap-1 rounded ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/store-requests"
              className={`flex-1 flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/store-requests") ? activeSubCls : idleSubCls
              }`}
            >
              <Inbox className={`h-3.5 w-3.5 shrink-0 ${isActive("/store-requests") ? "text-[#785415]" : "text-[#947233]"}`} />
              <span>Store Requests</span>
            </Link>
          </div>
        );
      case "stock_transfer":
        return (
          <div className={`flex items-center gap-1 rounded ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/stock-transfer"
              className={`flex-1 flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/stock-transfer") ? activeSubCls : idleSubCls
              }`}
            >
              <Truck className={`h-3.5 w-3.5 shrink-0 ${isActive("/stock-transfer") ? "text-[#145561]" : "text-[#3d7b87]"}`} />
              <span>Stock Transfer</span>
            </Link>
          </div>
        );
      case "discounts_all":
        return (
          <div className={`flex items-center gap-1 rounded ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/discounts"
              className={`flex-1 flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer transition-colors ${
                pathname === "/discounts" ? activeSubCls : idleSubCls
              }`}
            >
              <Percent className={`h-3.5 w-3.5 shrink-0 ${pathname === "/discounts" ? "text-[#4d358a]" : "text-[#6b55a3]"}`} />
              <span>All Discounts</span>
              <ShortcutBadge keys="Alt+D" />
            </Link>
          </div>
        );
      case "discounts_order":
        return (
          <div className={`flex items-center gap-1 rounded ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/discounts/order"
              className={`flex-1 flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/discounts/order") ? activeSubCls : idleSubCls
              }`}
            >
              <ShoppingCart className={`h-3.5 w-3.5 shrink-0 ${isActive("/discounts/order") ? "text-[#1e5cb3]" : "text-[#4f77a3]"}`} />
              <span>Order Discounts</span>
            </Link>
          </div>
        );
      case "discounts_product":
        return (
          <div className={`flex items-center gap-1 rounded ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/discounts/product"
              className={`flex-1 flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/discounts/product") ? activeSubCls : idleSubCls
              }`}
            >
              <Boxes className={`h-3.5 w-3.5 shrink-0 ${isActive("/discounts/product") ? "text-[#785415]" : "text-[#947233]"}`} />
              <span>Product Discounts</span>
            </Link>
          </div>
        );
      case "discounts_customer":
        return (
          <div className={`flex items-center gap-1 rounded ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/discounts/customer"
              className={`flex-1 flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/discounts/customer") ? activeSubCls : idleSubCls
              }`}
            >
              <Users className={`h-3.5 w-3.5 shrink-0 ${isActive("/discounts/customer") ? "text-[#4d358a]" : "text-[#6b55a3]"}`} />
              <span>Customer Discounts</span>
            </Link>
          </div>
        );
      case "employees":
        return (
          <div className={`flex items-center gap-1 rounded ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/employees"
              className={`flex-1 flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer transition-colors ${
                pathname === "/employees" ? activeSubCls : idleSubCls
              }`}
            >
              <Users className={`h-3.5 w-3.5 shrink-0 ${pathname === "/employees" ? "text-[#1e5cb3]" : "text-[#4f77a3]"}`} />
              <span>Employees</span>
              <ShortcutBadge keys="Alt+E" />
            </Link>
          </div>
        );
      case "employee_id_cards":
        return (
          <div className={`flex items-center gap-1 rounded ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/employees/id-cards"
              className={`flex-1 flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/employees/id-cards") ? activeSubCls : idleSubCls
              }`}
            >
              <CreditCard className={`h-3.5 w-3.5 shrink-0 ${isActive("/employees/id-cards") ? "text-[#1e663d]" : "text-[#458560]"}`} />
              <span>ID Cards</span>
            </Link>
          </div>
        );
      case "employee_attendance":
        return (
          <div className={`flex items-center gap-1 rounded ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/employees/attendance"
              className={`flex-1 flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/employees/attendance") ? activeSubCls : idleSubCls
              }`}
            >
              <Calendar className={`h-3.5 w-3.5 shrink-0 ${isActive("/employees/attendance") ? "text-[#1e5cb3]" : "text-[#4f77a3]"}`} />
              <span>Attendance</span>
            </Link>
          </div>
        );
      case "employee_scan":
        return (
          <div className={`flex items-center gap-1 rounded ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/employees/scan"
              className={`flex-1 flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/employees/scan") ? activeSubCls : idleSubCls
              }`}
            >
              <QrCode className={`h-3.5 w-3.5 shrink-0 ${isActive("/employees/scan") ? "text-[#1e663d]" : "text-[#458560]"}`} />
              <span>Scan Attendance</span>
            </Link>
          </div>
        );
      case "pos":
        return (
          <div className={`flex items-center gap-1 rounded ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/pos"
              className={`flex-1 flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/pos") ? activeSubCls : idleSubCls
              }`}
            >
              <ShoppingCart className={`h-3.5 w-3.5 shrink-0 ${isActive("/pos") ? "text-[#1e663d]" : "text-[#458560]"}`} />
              <span>POS Terminal</span>
              <ShortcutBadge keys="Alt+O" />
            </Link>
          </div>
        );
      case "sales":
        return (
          <div className={`flex items-center gap-1 rounded ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/sales"
              className={`flex-1 flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer transition-colors ${
                pathname === "/sales" || isActive("/orders") ? activeSubCls : idleSubCls
              }`}
            >
              <Receipt className={`h-3.5 w-3.5 shrink-0 ${pathname === "/sales" || isActive("/orders") ? "text-[#1e5cb3]" : "text-[#4f77a3]"}`} />
              <span>Sales &amp; Invoices</span>
              <ShortcutBadge keys="Alt+S" />
            </Link>
          </div>
        );
      case "employee_sales":
        return (
          <div className={`flex items-center gap-1 rounded ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/sales/employee-sales"
              className={`flex-1 flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/sales/employee-sales") ? activeSubCls : idleSubCls
              }`}
            >
              <Award className={`h-3.5 w-3.5 shrink-0 ${isActive("/sales/employee-sales") ? "text-[#4d358a]" : "text-[#6b55a3]"}`} />
              <span>Employee Sales</span>
            </Link>
          </div>
        );
      case "returns":
        return (
          <div className={`flex items-center gap-1 rounded ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/returns"
              className={`flex-1 flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer transition-colors ${
                pathname === "/returns" ? activeSubCls : idleSubCls
              }`}
            >
              <RotateCcw className={`h-3.5 w-3.5 shrink-0 ${pathname === "/returns" ? "text-[#785415]" : "text-[#947233]"}`} />
              <span>Returns</span>
              <ShortcutBadge keys="Alt+R" />
            </Link>
          </div>
        );
      case "exchanges":
        return (
          <div className={`flex items-center gap-1 rounded ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/exchanges"
              className={`flex-1 flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/exchanges") ? activeSubCls : idleSubCls
              }`}
            >
              <ArrowLeftRight className={`h-3.5 w-3.5 shrink-0 ${isActive("/exchanges") ? "text-[#1e5cb3]" : "text-[#4f77a3]"}`} />
              <span>Exchanges</span>
              <ShortcutBadge keys="Alt+X" />
            </Link>
          </div>
        );
      case "return_exchange_report":
        return (
          <div className={`flex items-center gap-1 rounded ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/returns/report"
              className={`flex-1 flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/returns/report") ? activeSubCls : idleSubCls
              }`}
            >
              <BarChart3 className={`h-3.5 w-3.5 shrink-0 ${isActive("/returns/report") ? "text-[#145561]" : "text-[#3d7b87]"}`} />
              <span>Return &amp; Exchange Report</span>
            </Link>
          </div>
        );
      case "purchases": {
        const purchasesActive =
          isActive("/purchases") && !isActive("/purchases/analytics");
        return (
          <div className={`flex items-center gap-1 rounded ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/purchases"
              className={`flex-1 flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer transition-colors ${
                purchasesActive ? activeSubCls : idleSubCls
              }`}
            >
              <ShoppingBag className={`h-3.5 w-3.5 shrink-0 ${purchasesActive ? "text-[#785415]" : "text-[#947233]"}`} />
              <span>Purchases</span>
              <ShortcutBadge keys="Alt+P" />
            </Link>
          </div>
        );
      }
      case "purchase_analytics":
        return (
          <div className={`flex items-center gap-1 rounded ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/purchases/analytics"
              className={`flex-1 flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/purchases/analytics") ? activeSubCls : idleSubCls
              }`}
            >
              <TrendingUp className={`h-3.5 w-3.5 shrink-0 ${isActive("/purchases/analytics") ? "text-[#1e663d]" : "text-[#458560]"}`} />
              <span>Purchase Analytics</span>
            </Link>
          </div>
        );
      case "suppliers":
        return (
          <div className={`flex items-center gap-1 rounded ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/suppliers"
              className={`flex-1 flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/suppliers") ? activeSubCls : idleSubCls
              }`}
            >
              <Building2 className={`h-3.5 w-3.5 shrink-0 ${isActive("/suppliers") ? "text-[#4d358a]" : "text-[#6b55a3]"}`} />
              <span>Suppliers</span>
              <ShortcutBadge keys="Alt+U" />
            </Link>
          </div>
        );
      case "analytics_products":
        return (
          <div className={`flex items-center gap-1 rounded ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/analytics/products"
              className={`flex-1 flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/analytics/products") ? activeSubCls : idleSubCls
              }`}
            >
              <Boxes className={`h-3.5 w-3.5 shrink-0 ${isActive("/analytics/products") ? "text-[#b85418]" : "text-[#c46b37]"}`} />
              <span>Product Analytics</span>
            </Link>
          </div>
        );
      case "analytics_categories":
        return (
          <div className={`flex items-center gap-1 rounded ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/analytics/categories"
              className={`flex-1 flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/analytics/categories") ? activeSubCls : idleSubCls
              }`}
            >
              <FolderTree className={`h-3.5 w-3.5 shrink-0 ${isActive("/analytics/categories") ? "text-[#1e5cb3]" : "text-[#4f77a3]"}`} />
              <span>Category Analytics</span>
            </Link>
          </div>
        );
      case "analytics_sales": {
        const salesAnalyticsActive =
          pathname === "/analytics" || isActive("/analytics/sales");
        return (
          <div className={`flex items-center gap-1 rounded ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/analytics/sales"
              className={`flex-1 flex items-center gap-2 rounded px-2 py-1.5 cursor-pointer transition-colors ${
                salesAnalyticsActive ? activeSubCls : idleSubCls
              }`}
            >
              <BarChart3 className={`h-3.5 w-3.5 shrink-0 ${salesAnalyticsActive ? "text-[#1e663d]" : "text-[#458560]"}`} />
              <span>Sales Analytics</span>
              <ShortcutBadge keys="Alt+A" />
            </Link>
          </div>
        );
      }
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
        case "return_exchange_report":
          return showReturns || showExchanges;
        case "purchases":
          return showPurchases;
        case "purchase_analytics":
          return showPurchaseAnalytics;
        case "suppliers":
          return showSuppliers;
        case "analytics_products":
        case "analytics_categories":
        case "analytics_sales":
          return showAnalytics;
        default:
          return false;
      }
    });
  };

  const getTopLevelMeta = (
    id: TopLevelMenuId | "arrange_menu" | "staff" | "settings"
  ): {
    label: string;
    icon: LucideIcon;
    href?: string;
    shortcut?: string;
    isActive: boolean;
    activeIconClass?: string;
    inactiveIconClass?: string;
    accordionGroupId?: AccordionGroupId;
  } | null => {
    switch (id) {
      case "dashboard":
        return {
          label: "Dashboard",
          icon: LayoutDashboard,
          href: "/dashboard",
          shortcut: "Alt+H",
          isActive: isActive("/dashboard"),
        };
      case "product_manager":
        return {
          label: "Product Manager",
          icon: Package,
          isActive: isProductManagerActive,
          activeIconClass: "text-emerald-600",
          accordionGroupId: "product_manager",
        };
      case "barcode_generator":
        return {
          label: "Barcode Generator",
          icon: Barcode,
          href: "/products/barcode",
          shortcut: "Alt+B",
          isActive: pathname === "/products/barcode",
          activeIconClass: "text-[#107548]",
        };
      case "barcode_layouts":
        return {
          label: "Barcode Layouts",
          icon: LayoutTemplate,
          href: "/products/barcode/layouts",
          shortcut: "Alt+L",
          isActive: isActive("/products/barcode/layouts"),
          activeIconClass: "text-[#107548]",
        };
      case "stock_manager":
        return {
          label: "Stock Manager",
          icon: Boxes,
          isActive: isStockManagerActive,
          activeIconClass: "text-emerald-600",
          accordionGroupId: "stock_manager",
        };
      case "discount_manager":
        return {
          label: "Discount Manager",
          icon: Tag,
          isActive: isDiscountManagerActive,
          activeIconClass: "text-emerald-600",
          accordionGroupId: "discount_manager",
        };
      case "employee_manager":
        return {
          label: "Employee Manager",
          icon: UserCheck,
          isActive: isEmployeeManagerActive,
          activeIconClass: "text-emerald-600",
          accordionGroupId: "employee_manager",
        };
      case "sales_manager":
        return {
          label: "Sales Manager",
          icon: Receipt,
          isActive: isSalesManagerActive,
          activeIconClass: "text-emerald-600",
          accordionGroupId: "sales_manager",
        };
      case "purchase_manager":
        return {
          label: "Purchase Manager",
          icon: ShoppingBag,
          isActive: isPurchaseManagerActive,
          activeIconClass: "text-emerald-600",
          accordionGroupId: "purchase_manager",
        };
      case "return_exchange_manager":
        return {
          label: "Return & Exchange",
          icon: ArrowLeftRight,
          isActive: isReturnExchangeActive,
          activeIconClass: "text-emerald-600",
          accordionGroupId: "return_exchange_manager",
        };
      case "stores":
        return {
          label: "Stores",
          icon: Store,
          href: "/stores",
          shortcut: "Alt+T",
          isActive: isActive("/stores"),
          activeIconClass: "text-emerald-600",
          inactiveIconClass: "text-emerald-600",
        };
      case "warehouses":
        return {
          label: "Warehouses",
          icon: Warehouse,
          href: "/warehouses",
          shortcut: "Alt+W",
          isActive: isActive("/warehouses"),
          activeIconClass: "text-zinc-900",
          inactiveIconClass: "text-zinc-600",
        };
      case "customers":
        return {
          label: "Customers",
          icon: Users,
          href: "/customers",
          shortcut: "Alt+C",
          isActive: isActive("/customers"),
        };
      case "analytics":
        return {
          label: "Reports & Analytics",
          icon: BarChart3,
          accordionGroupId: "analytics",
          isActive: isActive("/analytics"),
        };
      case "logs":
        return {
          label: "Audit Logs",
          icon: FileText,
          href: "/logs",
          isActive: isActive("/logs"),
        };
      case "arrange_menu":
        return {
          label: isArranging ? "Done Arranging" : "Arrange Menu",
          icon: ArrowUpDown,
          isActive: isArranging,
          activeIconClass: "text-emerald-600",
        };
      case "staff":
        return {
          label: "Staff",
          icon: ShieldCheck,
          href: "/staff",
          isActive: isActive("/staff"),
          activeIconClass: "text-emerald-600",
          inactiveIconClass: "text-emerald-600",
        };
      case "settings":
        return {
          label: "Settings",
          icon: Settings,
          href: "/settings",
          shortcut: "Alt+,",
          isActive: isActive("/settings"),
        };
      default:
        return null;
    }
  };

  const renderCollapsedItem = (id: TopLevelMenuId) => {
    const meta = getTopLevelMeta(id);
    if (!meta) return null;
    const Icon = meta.icon;
    const isHovered = hoveredMenu?.id === id;
    const iconColor = meta.isActive
      ? meta.activeIconClass || "text-zinc-900"
      : meta.inactiveIconClass || "text-zinc-500";
    const baseClasses = `mx-auto flex h-9 w-10 items-center justify-center rounded-[3px] transition-all cursor-pointer ${
      meta.isActive
        ? "bg-[#eef7fc] text-[#b85418] border border-[#83c7ed]"
        : isHovered
        ? "bg-[#f1f5f9] text-[#0f172a]"
        : "text-[#475569] hover:bg-[#f1f5f9] hover:text-[#0f172a]"
    }`;

    if (meta.href) {
      return (
        <Link
          key={id}
          href={meta.href}
          aria-label={meta.label}
          onMouseEnter={(e) => openPopoverForElement(id, e.currentTarget)}
          onMouseLeave={scheduleClosePopover}
          onClick={() => setHoveredMenu(null)}
          className={baseClasses}
        >
          <Icon className={`h-4 w-4 shrink-0 ${iconColor}`} />
        </Link>
      );
    }

    return (
      <button
        key={id}
        type="button"
        aria-label={meta.label}
        onMouseEnter={(e) => openPopoverForElement(id, e.currentTarget)}
        onMouseLeave={scheduleClosePopover}
        onClick={(e) => openPopoverForElement(id, e.currentTarget)}
        className={baseClasses}
      >
        <Icon className={`h-4 w-4 shrink-0 ${iconColor}`} />
      </button>
    );
  };

  const renderHoverPopoverContent = () => {
    if (!hoveredMenu) return null;
    const meta = getTopLevelMeta(hoveredMenu.id);
    if (!meta) return null;
    const HeaderIcon = meta.icon;
    const subItems = meta.accordionGroupId ? getVisibleSubItems(meta.accordionGroupId) : [];

    if (meta.accordionGroupId) {
      return (
        <div className="min-w-[215px] max-w-[260px] pb-1.5">
          <div className="flex items-center gap-2 border-b border-[#96410f] px-3 py-2 bg-[#b85418] text-white">
            <HeaderIcon className="h-4 w-4 shrink-0 text-white" />
            <span className="font-medium text-white truncate">{meta.label}</span>
          </div>
          <div className="p-1.5 space-y-0.5">
            {subItems.length === 0 ? (
              <div className="px-2.5 py-2 text-[11px] text-zinc-400">No items available</div>
            ) : (
              subItems.map((subId) => {
                const sub = SUB_ITEM_META[subId];
                if (!sub) return null;
                const SubIcon = sub.icon;
                const subActive = sub.checkActive
                  ? sub.checkActive(pathname, isActive)
                  : isActive(sub.href);
                return (
                  <Link
                    key={subId}
                    href={sub.href}
                    onClick={() => setHoveredMenu(null)}
                    className={`flex items-center gap-2 rounded-[3px] px-2.5 py-1.5 transition-colors ${
                      subActive
                        ? "bg-[#eef7fc] text-[#0f172a] border border-[#83c7ed] font-medium"
                        : "text-[#334155] hover:bg-[#f1f5f9] hover:text-[#0f172a]"
                    }`}
                  >
                    <SubIcon
                      className={`h-3.5 w-3.5 shrink-0 ${
                        subActive ? "text-[#b85418]" : "text-[#64748b]"
                      }`}
                    />
                    <span className="flex-1 truncate">{sub.label}</span>
                    {sub.shortcut && <ShortcutBadge keys={sub.shortcut} />}
                  </Link>
                );
              })
            )}
          </div>
        </div>
      );
    }

    return (
      <div className="min-w-[170px] px-3 py-2 flex items-center gap-2.5">
        <HeaderIcon
          className={`h-4 w-4 shrink-0 ${
            meta.isActive ? "text-[#b85418]" : "text-[#475569]"
          }`}
        />
        <span className="font-medium text-[#0f172a] whitespace-nowrap">{meta.label}</span>
        {hoveredMenu.id === "settings" && (
          <span className="rounded-[3px] border border-[#cbd5e1] bg-[#f8fafc] px-1.5 py-0.5 text-[10px] font-medium text-[#991b1b]">
            v2.1.1
          </span>
        )}
        {meta.shortcut && <ShortcutBadge keys={meta.shortcut} />}
      </div>
    );
  };

  const renderTopLevelItem = (
    id: TopLevelMenuId,
    dragHandleProps: DragHandleProps | null,
    isDragging: boolean
  ) => {
    const rowHighlight = isDragging ? "bg-[#eef7fc] rounded-[3px]" : "";
    const activeParentCls = "bg-[#eef7fc] text-[#0f172a] border border-[#83c7ed] font-medium";
    const idleParentCls = "text-[#334155] hover:bg-[#f1f5f9] hover:text-[#0f172a] border border-transparent";
    const activeAccordionCls = "text-[#0f172a] bg-[#f1f5f9] border border-[#cbd5e1]";
    const idleAccordionCls = "text-[#334155] hover:bg-[#f8fafc] hover:text-[#0f172a] border border-transparent";
    const subTreeWrapCls = "mt-1 ml-3.5 pl-2 border-l border-[#d1d5db] space-y-0.5";

    switch (id) {
      case "dashboard":
        return (
          <div className={`flex items-center gap-1 rounded ${rowHighlight}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/dashboard"
              className={`flex-1 flex items-center gap-2.5 rounded px-2.5 py-1.5 font-medium cursor-pointer transition-all ${
                isActive("/dashboard") ? activeParentCls : idleParentCls
              }`}
            >
              <LayoutDashboard className={`h-4 w-4 shrink-0 ${isActive("/dashboard") ? "text-[#1e5cb3]" : "text-[#4472a6]"}`} />
              <span>Dashboard</span>
              <ShortcutBadge keys="Alt+H" />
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
                className={`flex-1 flex items-center justify-between rounded px-2.5 py-1.5 font-medium cursor-pointer transition-all ${
                  isProductManagerActive ? activeAccordionCls : idleAccordionCls
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Package className={`h-4 w-4 shrink-0 ${isProductManagerActive ? "text-[#785415]" : "text-[#947233]"}`} />
                  <span className="font-medium">Product Manager</span>
                </div>
                {productManagerOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 text-[#5a7696]" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-[#5a7696]" />
                )}
              </button>
            </div>

            {productManagerOpen && (
              <SortableMenuList
                items={subItems}
                enabled={isAdmin && isArranging}
                onReorder={(next) => handleSubItemReorder("product_manager", next)}
                className={subTreeWrapCls}
                renderItem={(subId, subHandle, subDragging) =>
                  renderSubItem(subId, subHandle, subDragging)
                }
              />
            )}
          </div>
        );
      }

      case "barcode_generator": {
        const bcGenActive = pathname === "/products/barcode";
        return (
          <div className={`flex items-center gap-1 rounded ${rowHighlight}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/products/barcode"
              className={`flex-1 flex items-center gap-2.5 rounded px-2.5 py-1.5 font-medium cursor-pointer transition-all ${
                bcGenActive ? activeParentCls : idleParentCls
              }`}
            >
              <Barcode className={`h-4 w-4 shrink-0 ${bcGenActive ? "text-[#1e663d]" : "text-[#458560]"}`} />
              <span className="truncate">Barcode Generator</span>
              <ShortcutBadge keys="Alt+B" />
            </Link>
          </div>
        );
      }

      case "barcode_layouts": {
        const bcLayoutsActive = isActive("/products/barcode/layouts");
        return (
          <div className={`flex items-center gap-1 rounded ${rowHighlight}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/products/barcode/layouts"
              className={`flex-1 flex items-center gap-2.5 rounded px-2.5 py-1.5 font-medium cursor-pointer transition-all ${
                bcLayoutsActive ? activeParentCls : idleParentCls
              }`}
            >
              <LayoutTemplate className={`h-4 w-4 shrink-0 ${bcLayoutsActive ? "text-[#145561]" : "text-[#3d7b87]"}`} />
              <span className="truncate">Barcode Layouts</span>
              <ShortcutBadge keys="Alt+L" />
            </Link>
          </div>
        );
      }

      case "stock_manager": {
        const subItems = getVisibleSubItems("stock_manager");
        return (
          <div className={`pt-0.5 ${rowHighlight}`}>
            <div className="flex items-center gap-1">
              <DragHandle handleProps={dragHandleProps} />
              <button
                type="button"
                onClick={() => setStockManagerOpen(!stockManagerOpen)}
                className={`flex-1 flex items-center justify-between rounded px-2.5 py-1.5 font-medium cursor-pointer transition-all ${
                  isStockManagerActive ? activeAccordionCls : idleAccordionCls
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Boxes className={`h-4 w-4 shrink-0 ${isStockManagerActive ? "text-[#145561]" : "text-[#3d7b87]"}`} />
                  <span className="font-medium">Stock Manager</span>
                </div>
                {stockManagerOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 text-[#5a7696]" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-[#5a7696]" />
                )}
              </button>
            </div>

            {stockManagerOpen && (
              <SortableMenuList
                items={subItems}
                enabled={isAdmin && isArranging}
                onReorder={(next) => handleSubItemReorder("stock_manager", next)}
                className={subTreeWrapCls}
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
                className={`flex-1 flex items-center justify-between rounded px-2.5 py-1.5 font-medium cursor-pointer transition-all ${
                  isDiscountManagerActive ? activeAccordionCls : idleAccordionCls
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Tag className={`h-4 w-4 shrink-0 ${isDiscountManagerActive ? "text-[#4d358a]" : "text-[#6b55a3]"}`} />
                  <span className="font-medium">Discount Manager</span>
                </div>
                {discountManagerOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 text-[#5a7696]" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-[#5a7696]" />
                )}
              </button>
            </div>

            {discountManagerOpen && (
              <SortableMenuList
                items={subItems}
                enabled={isAdmin && isArranging}
                onReorder={(next) => handleSubItemReorder("discount_manager", next)}
                className={subTreeWrapCls}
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
                className={`flex-1 flex items-center justify-between rounded px-2.5 py-1.5 font-medium cursor-pointer transition-all ${
                  isEmployeeManagerActive ? activeAccordionCls : idleAccordionCls
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <UserCheck className={`h-4 w-4 shrink-0 ${isEmployeeManagerActive ? "text-[#1e5cb3]" : "text-[#4f77a3]"}`} />
                  <span className="font-medium">Employee Manager</span>
                </div>
                {employeeManagerOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 text-[#5a7696]" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-[#5a7696]" />
                )}
              </button>
            </div>

            {employeeManagerOpen && (
              <SortableMenuList
                items={subItems}
                enabled={isAdmin && isArranging}
                onReorder={(next) => handleSubItemReorder("employee_manager", next)}
                className={subTreeWrapCls}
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
                className={`flex-1 flex items-center justify-between rounded px-2.5 py-1.5 font-medium cursor-pointer transition-all ${
                  isSalesManagerActive ? activeAccordionCls : idleAccordionCls
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Receipt className={`h-4 w-4 shrink-0 ${isSalesManagerActive ? "text-[#1e663d]" : "text-[#458560]"}`} />
                  <span className="font-medium">Sales Manager</span>
                </div>
                {salesManagerOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 text-[#5a7696]" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-[#5a7696]" />
                )}
              </button>
            </div>

            {salesManagerOpen && (
              <SortableMenuList
                items={subItems}
                enabled={isAdmin && isArranging}
                onReorder={(next) => handleSubItemReorder("sales_manager", next)}
                className={subTreeWrapCls}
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
                className={`flex-1 flex items-center justify-between rounded px-2.5 py-1.5 font-medium cursor-pointer transition-all ${
                  isPurchaseManagerActive ? activeAccordionCls : idleAccordionCls
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <ShoppingBag
                    className={`h-4 w-4 shrink-0 ${isPurchaseManagerActive ? "text-[#785415]" : "text-[#947233]"}`}
                  />
                  <span className="font-medium truncate">Purchase Manager</span>
                </div>
                {purchaseManagerOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 text-[#5a7696]" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-[#5a7696]" />
                )}
              </button>
            </div>

            {purchaseManagerOpen && (
              <SortableMenuList
                items={subItems}
                enabled={isAdmin && isArranging}
                onReorder={(next) => handleSubItemReorder("purchase_manager", next)}
                className={subTreeWrapCls}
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
                className={`flex-1 flex items-center justify-between rounded px-2.5 py-1.5 font-medium cursor-pointer transition-all ${
                  isReturnExchangeActive ? activeAccordionCls : idleAccordionCls
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <ArrowLeftRight
                    className={`h-4 w-4 shrink-0 ${isReturnExchangeActive ? "text-[#4d358a]" : "text-[#6b55a3]"}`}
                  />
                  <span className="font-medium truncate">Return &amp; Exchange</span>
                </div>
                {returnExchangeOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 text-[#5a7696]" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-[#5a7696]" />
                )}
              </button>
            </div>

            {returnExchangeOpen && (
              <SortableMenuList
                items={subItems}
                enabled={isAdmin && isArranging}
                onReorder={(next) => handleSubItemReorder("return_exchange_manager", next)}
                className={subTreeWrapCls}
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
          <div className={`flex items-center gap-1 rounded ${rowHighlight}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/stores"
              className={`flex-1 flex items-center gap-2.5 rounded px-2.5 py-1.5 font-medium cursor-pointer transition-colors ${
                isActive("/stores") ? activeParentCls : idleParentCls
              }`}
            >
              <Store className="h-4 w-4 text-[#458560]" />
              <span>Stores</span>
              <ShortcutBadge keys="Alt+T" />
            </Link>
          </div>
        );

      case "warehouses":
        return (
          <div className={`flex items-center gap-1 rounded ${rowHighlight}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/warehouses"
              className={`flex-1 flex items-center gap-2.5 rounded px-2.5 py-1.5 font-medium cursor-pointer transition-colors ${
                isActive("/warehouses") ? activeParentCls : idleParentCls
              }`}
            >
              <Warehouse className="h-4 w-4 text-[#3d7b87]" />
              <span>Warehouses</span>
              <ShortcutBadge keys="Alt+W" />
            </Link>
          </div>
        );

      case "customers":
        return (
          <div className={`flex items-center gap-1 rounded ${rowHighlight}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/customers"
              className={`flex-1 flex items-center gap-2.5 rounded px-2.5 py-1.5 font-medium cursor-pointer transition-colors ${
                isActive("/customers") ? activeParentCls : idleParentCls
              }`}
            >
              <Users className="h-4 w-4 text-[#4f77a3]" />
              <span>Customers</span>
              <ShortcutBadge keys="Alt+C" />
            </Link>
          </div>
        );

      case "analytics": {
        const subItems = getVisibleSubItems("analytics");
        return (
          <div className={`pt-0.5 ${rowHighlight}`}>
            <div className="flex items-center gap-1">
              <DragHandle handleProps={dragHandleProps} />
              <button
                type="button"
                onClick={() => setAnalyticsOpen(!analyticsOpen)}
                className={`flex-1 flex items-center justify-between rounded px-2.5 py-1.5 font-medium cursor-pointer transition-all ${
                  isActive("/analytics") ? activeAccordionCls : idleAccordionCls
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <BarChart3
                    className={`h-4 w-4 shrink-0 ${isActive("/analytics") ? "text-[#6b55a3]" : "text-[#6b55a3]"}`}
                  />
                  <span className="font-medium truncate">Reports &amp; Analytics</span>
                </div>
                {analyticsOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 text-[#5a7696]" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-[#5a7696]" />
                )}
              </button>
            </div>

            {analyticsOpen && (
              <SortableMenuList
                items={subItems}
                enabled={isAdmin && isArranging}
                onReorder={(next) => handleSubItemReorder("analytics", next)}
                className={subTreeWrapCls}
                renderItem={(subId, subHandle, subDragging) =>
                  renderSubItem(subId, subHandle, subDragging)
                }
              />
            )}
          </div>
        );
      }

      case "logs":
        return (
          <div className={`flex items-center gap-1 rounded ${rowHighlight}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/logs"
              className={`flex-1 flex items-center gap-2.5 rounded px-2.5 py-1.5 font-medium cursor-pointer transition-colors ${
                isActive("/logs") ? activeParentCls : idleParentCls
              }`}
            >
              <FileText className="h-4 w-4 text-[#5a7391]" />
              <span>Audit Logs</span>
            </Link>
          </div>
        );

      default:
        return null;
    }
  };

  return (
    <>
      <aside
        className={`hidden md:flex ${
          isCollapsed ? "w-16" : "w-56"
        } shrink-0 border-r border-[#cbd5e1] bg-[#f8fafc] flex-col justify-between h-full text-xs select-none transition-[width] duration-200 ease-in-out`}
      >
        {/* Top Collapse / Expand Strip */}
        <div
          className={`flex items-center border-b border-[#cbd5e1] bg-[#f1f5f9] shrink-0 ${
            isCollapsed ? "justify-center px-2 py-2" : "justify-between px-3 py-2"
          }`}
        >
          {!isCollapsed && (
            <span className="text-[10px] font-medium uppercase tracking-wider text-[#991b1b]">
              Navigation
            </span>
          )}
          <button
            type="button"
            onClick={handleToggleCollapse}
            title={isCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
            aria-label={isCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
            className="flex h-7 w-7 items-center justify-center rounded-[3px] border border-[#cbd5e1] bg-white text-[#475569] hover:bg-[#eef7fc] hover:text-[#0f172a] transition-colors cursor-pointer"
          >
            {isCollapsed ? (
              <PanelLeftOpen className="h-3.5 w-3.5" />
            ) : (
              <PanelLeftClose className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        {/* Admin-only Arrange Menu Top Bar */}
        {!isCollapsed && isAdmin && isArranging && (
          <div className="border-b border-[#99d8b5] bg-[#eefcf3] px-2.5 py-2 space-y-1.5 shrink-0">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-[#157444]">Drag items to reorder</span>
              <button
                type="button"
                onClick={handleResetDefault}
                className="inline-flex items-center gap-1 text-[10px] font-medium text-[#475569] hover:text-[#0f172a] cursor-pointer"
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
                className="flex-1 flex items-center justify-center gap-1 rounded-[3px] border border-[#14532d] bg-[#15803d] hover:bg-[#166534] py-1 text-[11px] font-medium text-white disabled:opacity-50 cursor-pointer transition-colors"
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
                className="rounded-[3px] border border-[#cbd5e1] bg-white px-2 py-1 text-[11px] font-medium text-[#334155] hover:bg-[#f1f5f9] cursor-pointer"
                title="Cancel reordering"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {!isCollapsed && orderNotice && !isArranging && (
          <div className="border-b border-[#99d8b5] bg-[#ddf7ec] px-3 py-1.5 text-[11px] font-medium text-[#157444] flex items-center justify-between shrink-0">
            <span>Menu order {orderNotice}</span>
            <Check className="h-3.5 w-3.5 text-[#15803d]" />
          </div>
        )}

        {/* Primary Navigation List (Smooth FLIP Sortable for Admin when expanded; Compact Icons when collapsed) */}
        <div
          className={`flex-1 overflow-y-auto py-3 ${isCollapsed ? "px-1.5 space-y-1.5" : "px-2"}`}
          onScroll={() => {
            if (isCollapsed && hoveredMenu) setHoveredMenu(null);
          }}
        >
          {isCollapsed ? (
            visibleTopLevelIds.map((id) => renderCollapsedItem(id))
          ) : (
            <SortableMenuList
              items={visibleTopLevelIds}
              enabled={isAdmin && isArranging}
              onReorder={handleTopLevelReorder}
              className="space-y-1"
              renderItem={(id, dragHandleProps, isDragging) =>
                renderTopLevelItem(id, dragHandleProps, isDragging)
              }
            />
          )}
        </div>

        {/* Pinned Bottom Navigation: Arrange Menu (Admin-only), Staff (Admin-only), Settings */}
        {(isAdmin || showSettings) && (
          <div className={`border-t border-[#cbd5e1] ${isCollapsed ? "p-1.5 space-y-1.5" : "p-2 space-y-1"} bg-[#f1f5f9]`}>
            {isAdmin && (
              <button
                type="button"
                aria-label={isArranging ? "Done Arranging" : "Arrange Menu"}
                onMouseEnter={(e) => isCollapsed && openPopoverForElement("arrange_menu", e.currentTarget)}
                onMouseLeave={scheduleClosePopover}
                onClick={() => {
                  if (isCollapsed) {
                    setHoveredMenu(null);
                    setIsCollapsed(false);
                    try {
                      localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, "false");
                    } catch {
                      // Ignore storage errors
                    }
                    setDraftOrder(normalizeSidebarOrder(savedOrder));
                    setIsArranging(true);
                    return;
                  }
                  if (isArranging) {
                    handleCancelArrange();
                  } else {
                    setDraftOrder(normalizeSidebarOrder(savedOrder));
                    setIsArranging(true);
                  }
                }}
                className={
                  isCollapsed
                    ? `mx-auto flex h-9 w-10 items-center justify-center rounded-[3px] transition-colors cursor-pointer ${
                        hoveredMenu?.id === "arrange_menu"
                          ? "bg-[#eef7fc] text-[#0f172a]"
                          : "text-[#475569] hover:bg-[#e2e8f0] hover:text-[#0f172a]"
                      }`
                    : `flex w-full items-center justify-between rounded-[3px] px-2.5 py-2 font-medium cursor-pointer transition-colors ${
                        isArranging
                          ? "bg-[#ddf7ec] text-[#157444] border border-[#99d8b5]"
                          : "text-[#334155] hover:bg-white hover:text-[#0f172a]"
                      }`
                }
              >
                {isCollapsed ? (
                  <ArrowUpDown className="h-4 w-4 text-[#475569]" />
                ) : (
                  <>
                    <div className="flex items-center gap-2.5">
                      <ArrowUpDown className={`h-4 w-4 ${isArranging ? "text-[#15803d]" : "text-[#64748b]"}`} />
                      <span>{isArranging ? "Done Arranging" : "Arrange Menu"}</span>
                    </div>
                    {hasUnsavedChanges && (
                      <span className="h-2 w-2 rounded-full bg-[#15803d] animate-pulse" />
                    )}
                  </>
                )}
              </button>
            )}

            {isAdmin && (
              <Link
                href="/staff"
                aria-label="Staff"
                onMouseEnter={(e) => isCollapsed && openPopoverForElement("staff", e.currentTarget)}
                onMouseLeave={scheduleClosePopover}
                onClick={() => setHoveredMenu(null)}
                className={
                  isCollapsed
                    ? `mx-auto flex h-9 w-10 items-center justify-center rounded-[3px] transition-colors cursor-pointer ${
                        isActive("/staff")
                          ? "bg-[#eef7fc] text-[#b85418] border border-[#83c7ed]"
                          : hoveredMenu?.id === "staff"
                          ? "bg-[#e2e8f0] text-[#0f172a]"
                          : "text-[#475569] hover:bg-[#e2e8f0] hover:text-[#0f172a]"
                      }`
                    : `flex items-center gap-2.5 rounded-[3px] px-2.5 py-2 font-medium cursor-pointer transition-colors ${
                        isActive("/staff")
                          ? "bg-[#eef7fc] text-[#0f172a] border border-[#83c7ed] font-medium"
                          : "text-[#334155] hover:bg-white hover:text-[#0f172a]"
                      }`
                }
              >
                <ShieldCheck className="h-4 w-4 text-[#15803d]" />
                {!isCollapsed && <span>Staff</span>}
              </Link>
            )}

            {showSettings && (
              <Link
                href="/settings"
                aria-label="Settings"
                onMouseEnter={(e) => isCollapsed && openPopoverForElement("settings", e.currentTarget)}
                onMouseLeave={scheduleClosePopover}
                onClick={() => setHoveredMenu(null)}
                className={
                  isCollapsed
                    ? `mx-auto flex h-9 w-10 items-center justify-center rounded-[3px] transition-colors cursor-pointer ${
                        isActive("/settings")
                          ? "bg-[#eef7fc] text-[#b85418] border border-[#83c7ed]"
                          : hoveredMenu?.id === "settings"
                          ? "bg-[#e2e8f0] text-[#0f172a]"
                          : "text-[#475569] hover:bg-[#e2e8f0] hover:text-[#0f172a]"
                      }`
                    : `flex items-center gap-2.5 rounded-[3px] px-2.5 py-2 font-medium cursor-pointer transition-colors ${
                        isActive("/settings")
                          ? "bg-[#eef7fc] text-[#0f172a] border border-[#83c7ed] font-medium"
                          : "text-[#334155] hover:bg-white hover:text-[#0f172a]"
                      }`
                }
              >
                <Settings className={`h-4 w-4 ${isActive("/settings") ? "text-[#b85418]" : "text-[#64748b]"}`} />
                {!isCollapsed && (
                  <>
                    <span>Settings</span>
                    <span className="rounded-[3px] border border-[#cbd5e1] bg-white px-1.5 py-0.5 text-[10px] font-medium text-[#991b1b]">
                      v2.1.1
                    </span>
                    <ShortcutBadge keys="Alt+," />
                  </>
                )}
              </Link>
            )}
          </div>
        )}
      </aside>

      {/* Portal Floating Popover (Never clipped, rendered at top z-index over everything) */}
      {typeof document !== "undefined" && isCollapsed && hoveredMenu && (
        <SidebarHoverPopover
          anchorRect={hoveredMenu.rect}
          onMouseEnter={clearHoverTimer}
          onMouseLeave={scheduleClosePopover}
        >
          {renderHoverPopoverContent()}
        </SidebarHoverPopover>
      )}
    </>
  );
}
