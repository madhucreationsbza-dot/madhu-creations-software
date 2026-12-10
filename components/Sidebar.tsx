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
      className="z-[200] overflow-y-auto overflow-x-visible rounded-xl border border-zinc-200 bg-white shadow-xl ring-1 ring-black/5 text-xs select-none"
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
      className={`inline-flex items-center justify-center rounded p-0.5 text-zinc-400 hover:text-emerald-700 hover:bg-emerald-50 transition-colors shrink-0 ${
        handleProps.isDragging ? "cursor-grabbing text-emerald-700" : "cursor-grab"
      }`}
    >
      <GripVertical className="h-3.5 w-3.5" />
    </span>
  );
}

function ShortcutBadge({ keys }: { keys: string }) {
  return (
    <kbd className="ml-auto shrink-0 rounded border border-zinc-200/80 bg-zinc-50 px-1 py-0.5 text-[9px] font-mono font-medium text-zinc-400">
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
  { key: "a", path: "/analytics" },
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
    const dragBorder = isDragging ? "bg-emerald-50/50" : "";
    switch (subId) {
      case "products": {
        const productsActive = isActive("/products") && !isActive("/products/barcode");
        return (
          <div className={`flex items-center gap-1 rounded-md ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/products"
              className={`flex-1 flex items-center gap-2 rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                productsActive
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <Boxes className={`h-3.5 w-3.5 shrink-0 ${productsActive ? "text-zinc-900" : "text-zinc-400"}`} />
              <span>Products</span>
              <ShortcutBadge keys="Alt+M" />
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
              className={`flex-1 flex items-center gap-2 rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/categories")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <FolderTree className={`h-3.5 w-3.5 shrink-0 ${isActive("/categories") ? "text-zinc-900" : "text-zinc-400"}`} />
              <span>Categories</span>
              <ShortcutBadge keys="Alt+K" />
            </Link>
          </div>
        );
      case "brands":
        return (
          <div className={`flex items-center gap-1 rounded-md ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/brands"
              className={`flex-1 flex items-center gap-2 rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/brands")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <Award className={`h-3.5 w-3.5 shrink-0 ${isActive("/brands") ? "text-zinc-900" : "text-zinc-400"}`} />
              <span>Brands</span>
              <ShortcutBadge keys="Alt+G" />
            </Link>
          </div>
        );
      case "variants":
        return (
          <div className={`flex items-center gap-1 rounded-md ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/variants"
              className={`flex-1 flex items-center gap-2 rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/variants")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <SlidersHorizontal className={`h-3.5 w-3.5 shrink-0 ${isActive("/variants") ? "text-zinc-900" : "text-zinc-400"}`} />
              <span>Variants</span>
              <ShortcutBadge keys="Alt+V" />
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
              <ShortcutBadge keys="Alt+I" />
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
              className={`flex-1 flex items-center gap-2 rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                pathname === "/discounts"
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <Percent className={`h-3.5 w-3.5 shrink-0 ${pathname === "/discounts" ? "text-zinc-900" : "text-zinc-400"}`} />
              <span>All Discounts</span>
              <ShortcutBadge keys="Alt+D" />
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
              className={`flex-1 flex items-center gap-2 rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                pathname === "/employees"
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <Users className={`h-3.5 w-3.5 shrink-0 ${pathname === "/employees" ? "text-zinc-900" : "text-zinc-400"}`} />
              <span>Employees</span>
              <ShortcutBadge keys="Alt+E" />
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
              <ShortcutBadge keys="Alt+O" />
            </Link>
          </div>
        );
      case "sales":
        return (
          <div className={`flex items-center gap-1 rounded-md ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/sales"
              className={`flex-1 flex items-center gap-2 rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                pathname === "/sales" || isActive("/orders")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <Receipt className={`h-3.5 w-3.5 shrink-0 ${pathname === "/sales" || isActive("/orders") ? "text-emerald-700" : "text-zinc-400"}`} />
              <span>Sales &amp; Invoices</span>
              <ShortcutBadge keys="Alt+S" />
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
                pathname === "/returns"
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <RotateCcw className={`h-3.5 w-3.5 shrink-0 ${pathname === "/returns" ? "text-amber-700" : "text-zinc-400"}`} />
              <span>Returns</span>
              <ShortcutBadge keys="Alt+R" />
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
              <ShortcutBadge keys="Alt+X" />
            </Link>
          </div>
        );
      case "return_exchange_report":
        return (
          <div className={`flex items-center gap-1 rounded-md ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/returns/report"
              className={`flex-1 flex items-center gap-2 rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/returns/report")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <BarChart3 className={`h-3.5 w-3.5 shrink-0 ${isActive("/returns/report") ? "text-emerald-700" : "text-zinc-400"}`} />
              <span>Return &amp; Exchange Report</span>
            </Link>
          </div>
        );
      case "purchases": {
        const purchasesActive =
          isActive("/purchases") && !isActive("/purchases/analytics");
        return (
          <div className={`flex items-center gap-1 rounded-md ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/purchases"
              className={`flex-1 flex items-center gap-2 rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                purchasesActive
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <ShoppingBag className={`h-3.5 w-3.5 shrink-0 ${purchasesActive ? "text-emerald-700" : "text-zinc-400"}`} />
              <span>Purchases</span>
              <ShortcutBadge keys="Alt+P" />
            </Link>
          </div>
        );
      }
      case "purchase_analytics":
        return (
          <div className={`flex items-center gap-1 rounded-md ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/purchases/analytics"
              className={`flex-1 flex items-center gap-2 rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/purchases/analytics")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <TrendingUp className={`h-3.5 w-3.5 shrink-0 ${isActive("/purchases/analytics") ? "text-emerald-700" : "text-zinc-400"}`} />
              <span>Purchase Analytics</span>
            </Link>
          </div>
        );
      case "suppliers":
        return (
          <div className={`flex items-center gap-1 rounded-md ${dragBorder}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/suppliers"
              className={`flex-1 flex items-center gap-2 rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                isActive("/suppliers")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <Building2 className={`h-3.5 w-3.5 shrink-0 ${isActive("/suppliers") ? "text-emerald-700" : "text-zinc-400"}`} />
              <span>Suppliers</span>
              <ShortcutBadge keys="Alt+U" />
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
        case "return_exchange_report":
          return showReturns || showExchanges;
        case "purchases":
          return showPurchases;
        case "purchase_analytics":
          return showPurchaseAnalytics;
        case "suppliers":
          return showSuppliers;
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
          label: "Analytics",
          icon: BarChart3,
          href: "/analytics",
          shortcut: "Alt+A",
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
    const baseClasses = `mx-auto flex h-9 w-10 items-center justify-center rounded-lg transition-all cursor-pointer ${
      meta.isActive
        ? "bg-emerald-50 text-[#107548] border border-emerald-200/80 shadow-2xs"
        : isHovered
        ? "bg-zinc-100 text-zinc-900"
        : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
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
        <div className="min-w-[215px] max-w-[260px] py-1.5">
          <div className="flex items-center gap-2 border-b border-zinc-100 px-3 py-2 bg-zinc-50/80">
            <HeaderIcon
              className={`h-4 w-4 shrink-0 ${meta.isActive ? "text-emerald-600" : "text-zinc-500"}`}
            />
            <span className="font-bold text-zinc-900 truncate">{meta.label}</span>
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
                    className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 transition-colors ${
                      subActive
                        ? "bg-emerald-50 text-[#107548] font-semibold"
                        : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                    }`}
                  >
                    <SubIcon
                      className={`h-3.5 w-3.5 shrink-0 ${
                        subActive ? sub.activeIconClass || "text-[#107548]" : "text-zinc-400"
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
            meta.isActive ? meta.activeIconClass || "text-[#107548]" : meta.inactiveIconClass || "text-zinc-500"
          }`}
        />
        <span className="font-semibold text-zinc-900 whitespace-nowrap">{meta.label}</span>
        {hoveredMenu.id === "settings" && (
          <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-zinc-600">
            v2.1.0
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

      case "barcode_generator": {
        const bcGenActive = pathname === "/products/barcode";
        return (
          <div className={`flex items-center gap-1 rounded-md ${rowHighlight}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/products/barcode"
              className={`flex-1 flex items-center gap-2.5 rounded-md px-2.5 py-1.5 font-medium cursor-pointer transition-all ${
                bcGenActive
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <Barcode className={`h-4 w-4 shrink-0 ${bcGenActive ? "text-[#107548]" : "text-zinc-500"}`} />
              <span className="truncate">Barcode Generator</span>
              <ShortcutBadge keys="Alt+B" />
            </Link>
          </div>
        );
      }

      case "barcode_layouts": {
        const bcLayoutsActive = isActive("/products/barcode/layouts");
        return (
          <div className={`flex items-center gap-1 rounded-md ${rowHighlight}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/products/barcode/layouts"
              className={`flex-1 flex items-center gap-2.5 rounded-md px-2.5 py-1.5 font-medium cursor-pointer transition-all ${
                bcLayoutsActive
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <LayoutTemplate className={`h-4 w-4 shrink-0 ${bcLayoutsActive ? "text-[#107548]" : "text-zinc-500"}`} />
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
                {salesManagerOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
                )}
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
              className={`flex-1 flex items-center gap-2.5 rounded-md px-2.5 py-1.5 font-medium cursor-pointer transition-colors ${
                isActive("/stores")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <Store className="h-4 w-4 text-emerald-600" />
              <span>Stores</span>
              <ShortcutBadge keys="Alt+T" />
            </Link>
          </div>
        );

      case "warehouses":
        return (
          <div className={`flex items-center gap-1 rounded-md ${rowHighlight}`}>
            <DragHandle handleProps={dragHandleProps} />
            <Link
              href="/warehouses"
              className={`flex-1 flex items-center gap-2.5 rounded-md px-2.5 py-1.5 font-medium cursor-pointer transition-colors ${
                isActive("/warehouses")
                  ? "bg-zinc-100 text-zinc-900 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <Warehouse className="h-4 w-4 text-zinc-600" />
              <span>Warehouses</span>
              <ShortcutBadge keys="Alt+W" />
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
              <ShortcutBadge keys="Alt+C" />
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
              <ShortcutBadge keys="Alt+A" />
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
    <>
      <aside
        className={`hidden md:flex ${
          isCollapsed ? "w-16" : "w-56"
        } shrink-0 border-r border-zinc-200 bg-white flex-col justify-between h-full text-xs select-none transition-[width] duration-200 ease-in-out`}
      >
        {/* Top Collapse / Expand Strip */}
        <div
          className={`flex items-center border-b border-zinc-100 shrink-0 ${
            isCollapsed ? "justify-center px-2 py-2" : "justify-between px-3 py-2"
          }`}
        >
          {!isCollapsed && (
            <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
              Navigation
            </span>
          )}
          <button
            type="button"
            onClick={handleToggleCollapse}
            title={isCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
            aria-label={isCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
            className="flex h-7 w-7 items-center justify-center rounded-md border border-zinc-200/80 bg-zinc-50 text-zinc-500 hover:bg-emerald-50 hover:border-emerald-200 hover:text-[#107548] transition-colors cursor-pointer"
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

        {!isCollapsed && orderNotice && !isArranging && (
          <div className="border-b border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] font-medium text-emerald-800 flex items-center justify-between shrink-0">
            <span>Menu order {orderNotice}</span>
            <Check className="h-3.5 w-3.5 text-emerald-600" />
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
          <div className={`border-t border-zinc-200 ${isCollapsed ? "p-1.5 space-y-1.5" : "p-2 space-y-1"} bg-zinc-50/50`}>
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
                    ? `mx-auto flex h-9 w-10 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                        hoveredMenu?.id === "arrange_menu"
                          ? "bg-zinc-200/70 text-zinc-900"
                          : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                      }`
                    : `flex w-full items-center justify-between rounded-md px-2.5 py-2 font-medium cursor-pointer transition-colors ${
                        isArranging
                          ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                          : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                      }`
                }
              >
                {isCollapsed ? (
                  <ArrowUpDown className="h-4 w-4 text-zinc-500" />
                ) : (
                  <>
                    <div className="flex items-center gap-2.5">
                      <ArrowUpDown className={`h-4 w-4 ${isArranging ? "text-emerald-600" : "text-zinc-500"}`} />
                      <span>{isArranging ? "Done Arranging" : "Arrange Menu"}</span>
                    </div>
                    {hasUnsavedChanges && (
                      <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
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
                    ? `mx-auto flex h-9 w-10 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                        isActive("/staff")
                          ? "bg-emerald-50 text-[#107548] border border-emerald-200/80"
                          : hoveredMenu?.id === "staff"
                          ? "bg-zinc-100 text-zinc-900"
                          : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                      }`
                    : `flex items-center gap-2.5 rounded-md px-2.5 py-2 font-medium cursor-pointer transition-colors ${
                        isActive("/staff")
                          ? "bg-zinc-100 text-zinc-900 font-semibold"
                          : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                      }`
                }
              >
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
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
                    ? `mx-auto flex h-9 w-10 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                        isActive("/settings")
                          ? "bg-emerald-50 text-[#107548] border border-emerald-200/80"
                          : hoveredMenu?.id === "settings"
                          ? "bg-zinc-100 text-zinc-900"
                          : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                      }`
                    : `flex items-center gap-2.5 rounded-md px-2.5 py-2 font-medium cursor-pointer transition-colors ${
                        isActive("/settings")
                          ? "bg-zinc-100 text-zinc-900 font-semibold"
                          : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                      }`
                }
              >
                <Settings className={`h-4 w-4 ${isActive("/settings") ? "text-[#107548]" : "text-zinc-500"}`} />
                {!isCollapsed && (
                  <>
                    <span>Settings</span>
                    <span className="rounded bg-zinc-200/70 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-zinc-600">
                      v2.1.0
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
