"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "./AuthContext";
import {
  LayoutDashboard,
  ChevronDown,
  Printer,
  ShoppingCart,
  LogOut,
  User,
  ShieldCheck,
  RefreshCw,
  Boxes,
  FolderTree,
  Award,
  SlidersHorizontal,
  Barcode,
  LayoutTemplate,
  Receipt,
  RotateCcw,
  ArrowLeftRight,
  BarChart3,
  ShoppingBag,
  TrendingUp,
  Building2,
  Warehouse,
  Store,
  Inbox,
  Truck,
  Users,
  Percent,
  Calendar,
  CreditCard,
  QrCode,
  FileText,
  Settings,
  type LucideIcon,
} from "lucide-react";

interface HeaderProps {
  onOpenPrinterModal: () => void;
  connectedPrinter?: string;
  printerMethod?: "webusb" | "bluetooth" | null;
  businessName?: string;
  businessEmail?: string;
  businessLogoUrl?: string;
}

const isTestingEnv =
  String(process.env.NEXT_PUBLIC_IS_TESTING || "")
    .trim()
    .toLowerCase() === "true";

interface TopNavSubItem {
  href: string;
  label: string;
  icon: LucideIcon;
  shortcut?: string;
  badge?: string;
  allowed: boolean;
  isActive: boolean;
}

interface TopNavGroup {
  id: string;
  label: string;
  icon: LucideIcon;
  href?: string;
  shortcut?: string;
  isActive: boolean;
  items: TopNavSubItem[];
}

const HEADER_SHORTCUTS: Array<{ key: string; path: string }> = [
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

export default function Header({
  onOpenPrinterModal,
  connectedPrinter = "",
  printerMethod = null,
  businessName = "Madhu Creations",
  businessEmail = "support@madhucreations.com",
  businessLogoUrl = "",
}: HeaderProps) {
  const pathname = usePathname() || "/";
  const router = useRouter();
  const { user, isAdmin, canView, canEdit, logout } = useAuth();
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isReloading, setIsReloading] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const scheduleCloseMenu = useCallback(() => {
    clearCloseTimer();
    closeTimerRef.current = setTimeout(() => {
      setOpenMenuId(null);
    }, 120);
  }, [clearCloseTimer]);

  const handleOpenMenu = useCallback(
    (id: string) => {
      clearCloseTimer();
      setIsProfileOpen(false);
      setOpenMenuId(id);
    },
    [clearCloseTimer]
  );

  // Close dropdowns automatically on route change
  useEffect(() => {
    queueMicrotask(() => {
      setOpenMenuId(null);
      setIsProfileOpen(false);
    });
    return () => clearCloseTimer();
  }, [pathname, clearCloseTimer]);

  // Global Alt+Key shortcuts for main navigation
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const key = e.key.toLowerCase();
      const match = HEADER_SHORTCUTS.find((item) => item.key === key);
      if (!match || !canView(match.path)) return;
      e.preventDefault();
      router.push(match.path);
    };
    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [canView, router]);

  const handleHardReload = async () => {
    if (isReloading) return;
    setIsReloading(true);
    try {
      if (typeof window !== "undefined") {
        if ("caches" in window) {
          const keys = await window.caches.keys();
          await Promise.all(keys.map((key) => window.caches.delete(key)));
        }
        if ("serviceWorker" in navigator) {
          const reg = await navigator.serviceWorker.getRegistration();
          if (reg) {
            await reg.update();
          }
        }
        try {
          await fetch(window.location.href, { cache: "reload" });
        } catch {
          // Ignore network errors if offline; fallback to reload
        }
      }
    } catch {
      // Ignore cache clear issues and proceed with hard reload
    } finally {
      if (typeof window !== "undefined") {
        window.location.reload();
      }
    }
  };

  const isRouteActive = (path: string) => {
    if (path === "/dashboard" && (pathname === "/dashboard" || pathname === "/")) return true;
    return pathname === path || pathname.startsWith(`${path}/`);
  };

  const displayName = user?.name || "User";
  const initials =
    displayName
      .split(" ")
      .map((p) => p.charAt(0))
      .join("")
      .slice(0, 2)
      .toUpperCase() || "MC";
  const roleLabel = user?.role === "admin" ? "Admin" : "Staff";
  const contactIdentity =
    user?.role === "admin"
      ? user.email || businessEmail
      : user?.mobile
        ? `Mobile: ${user.mobile}`
        : businessEmail;
  const canUsePos = canView("/pos");
  const canUsePurchases = canView("/purchases");
  const canConfigurePrinter = canEdit("/pos") || canEdit("/sales") || canEdit("/settings");

  const menuGroups: TopNavGroup[] = [
    // {
    //   id: "dashboard",
    //   label: "Dashboard",
    //   icon: LayoutDashboard,
    //   href: "/dashboard",
    //   shortcut: "Alt+H",
    //   isActive: isRouteActive("/dashboard"),
    //   items: canView("/dashboard")
    //     ? [
    //         {
    //           href: "/dashboard",
    //           label: "Dashboard Overview",
    //           icon: LayoutDashboard,
    //           shortcut: "Alt+H",
    //           allowed: true,
    //           isActive: isRouteActive("/dashboard"),
    //         },
    //       ]
    //     : [],
    // },
    {
      id: "sales",
      label: "Sales",
      icon: Receipt,
      isActive:
        isRouteActive("/pos") ||
        isRouteActive("/sales") ||
        isRouteActive("/orders") ||
        isRouteActive("/returns") ||
        isRouteActive("/exchanges"),
      items: [
        {
          href: "/pos",
          label: "POS Terminal",
          icon: ShoppingCart,
          shortcut: "Alt+O",
          allowed: canView("/pos"),
          isActive: isRouteActive("/pos"),
        },
        {
          href: "/sales",
          label: "Sales & Invoices",
          icon: Receipt,
          shortcut: "Alt+S",
          allowed: canView("/sales"),
          isActive: pathname === "/sales" || isRouteActive("/orders"),
        },
        {
          href: "/sales/employee-sales",
          label: "Employee Sales",
          icon: Award,
          allowed: canView("/sales/employee-sales"),
          isActive: isRouteActive("/sales/employee-sales"),
        },
        {
          href: "/returns",
          label: "Returns",
          icon: RotateCcw,
          shortcut: "Alt+R",
          allowed: canView("/returns"),
          isActive: pathname === "/returns",
        },
        {
          href: "/exchanges",
          label: "Exchanges",
          icon: ArrowLeftRight,
          shortcut: "Alt+X",
          allowed: canView("/exchanges"),
          isActive: isRouteActive("/exchanges"),
        },
        {
          href: "/returns/report",
          label: "Return & Exchange Report",
          icon: BarChart3,
          allowed: canView("/returns") || canView("/exchanges"),
          isActive: isRouteActive("/returns/report"),
        },
      ].filter((item) => item.allowed),
    },
    {
      id: "products",
      label: "Products",
      icon: Boxes,
      isActive:
        isRouteActive("/products") ||
        isRouteActive("/categories") ||
        isRouteActive("/brands") ||
        isRouteActive("/variants"),
      items: [
        {
          href: "/products",
          label: "Products",
          icon: Boxes,
          shortcut: "Alt+M",
          allowed: canView("/products"),
          isActive: isRouteActive("/products") && !isRouteActive("/products/barcode"),
        },
        {
          href: "/categories",
          label: "Categories",
          icon: FolderTree,
          shortcut: "Alt+K",
          allowed: canView("/categories"),
          isActive: isRouteActive("/categories"),
        },
        {
          href: "/brands",
          label: "Brands",
          icon: Award,
          shortcut: "Alt+G",
          allowed: canView("/brands"),
          isActive: isRouteActive("/brands"),
        },
        {
          href: "/variants",
          label: "Variants",
          icon: SlidersHorizontal,
          shortcut: "Alt+V",
          allowed: canView("/variants"),
          isActive: isRouteActive("/variants"),
        },
        {
          href: "/products/barcode",
          label: "Barcode Generator",
          icon: Barcode,
          shortcut: "Alt+B",
          allowed: canView("/products/barcode"),
          isActive: pathname === "/products/barcode",
        },
        {
          href: "/products/barcode/layouts",
          label: "Barcode Layouts",
          icon: LayoutTemplate,
          shortcut: "Alt+L",
          allowed: canView("/products/barcode"),
          isActive: isRouteActive("/products/barcode/layouts"),
        },
      ].filter((item) => item.allowed),
    },
    {
      id: "purchases",
      label: "Purchases",
      icon: ShoppingBag,
      isActive: isRouteActive("/purchases") || isRouteActive("/suppliers"),
      items: [
        {
          href: "/purchases",
          label: "Purchases",
          icon: ShoppingBag,
          shortcut: "Alt+P",
          allowed: canView("/purchases"),
          isActive: isRouteActive("/purchases") && !isRouteActive("/purchases/analytics"),
        },
        {
          href: "/purchases/analytics",
          label: "Purchase Analytics",
          icon: TrendingUp,
          allowed: canView("/purchases/analytics"),
          isActive: isRouteActive("/purchases/analytics"),
        },
        {
          href: "/suppliers",
          label: "Suppliers",
          icon: Building2,
          shortcut: "Alt+U",
          allowed: canView("/suppliers"),
          isActive: isRouteActive("/suppliers"),
        },
      ].filter((item) => item.allowed),
    },
    {
      id: "stock",
      label: "Stock",
      icon: Warehouse,
      isActive:
        isRouteActive("/inventory") ||
        isRouteActive("/store-room") ||
        isRouteActive("/store-requests") ||
        isRouteActive("/stock-transfer") ||
        isRouteActive("/stores") ||
        isRouteActive("/warehouses"),
      items: [
        {
          href: "/inventory",
          label: "Inventory Stock",
          icon: Warehouse,
          shortcut: "Alt+I",
          allowed: canView("/inventory"),
          isActive: isRouteActive("/inventory"),
        },
        {
          href: "/store-room",
          label: "Store Room",
          icon: Store,
          allowed: canView("/store-room"),
          isActive: isRouteActive("/store-room"),
        },
        {
          href: "/store-requests",
          label: "Store Requests",
          icon: Inbox,
          allowed: canView("/store-requests"),
          isActive: isRouteActive("/store-requests"),
        },
        {
          href: "/stock-transfer",
          label: "Stock Transfer",
          icon: Truck,
          allowed: canView("/stock-transfer"),
          isActive: isRouteActive("/stock-transfer"),
        },
        {
          href: "/stores",
          label: "Stores",
          icon: Store,
          shortcut: "Alt+T",
          allowed: canView("/stores"),
          isActive: isRouteActive("/stores"),
        },
        {
          href: "/warehouses",
          label: "Warehouses",
          icon: Building2,
          shortcut: "Alt+W",
          allowed: canView("/warehouses"),
          isActive: isRouteActive("/warehouses"),
        },
      ].filter((item) => item.allowed),
    },
    {
      id: "customers",
      label: "Customers",
      icon: Users,
      isActive: isRouteActive("/customers") || isRouteActive("/discounts"),
      items: [
        {
          href: "/customers",
          label: "Customers",
          icon: Users,
          shortcut: "Alt+C",
          allowed: canView("/customers"),
          isActive: isRouteActive("/customers"),
        },
        {
          href: "/discounts",
          label: "All Discounts",
          icon: Percent,
          shortcut: "Alt+D",
          allowed: canView("/discounts"),
          isActive: pathname === "/discounts",
        },
        {
          href: "/discounts/order",
          label: "Order Discounts",
          icon: ShoppingCart,
          allowed: canView("/discounts"),
          isActive: isRouteActive("/discounts/order"),
        },
        {
          href: "/discounts/product",
          label: "Product Discounts",
          icon: Boxes,
          allowed: canView("/discounts"),
          isActive: isRouteActive("/discounts/product"),
        },
        {
          href: "/discounts/customer",
          label: "Customer Discounts",
          icon: Users,
          allowed: canView("/discounts"),
          isActive: isRouteActive("/discounts/customer"),
        },
      ].filter((item) => item.allowed),
    },
    {
      id: "employees",
      label: "Employees",
      icon: CreditCard,
      isActive: isRouteActive("/employees") || isRouteActive("/staff"),
      items: [
        {
          href: "/employees",
          label: "Employees",
          icon: Users,
          shortcut: "Alt+E",
          allowed: canView("/employees"),
          isActive: pathname === "/employees",
        },
        {
          href: "/employees/id-cards",
          label: "ID Cards",
          icon: CreditCard,
          allowed: canView("/employees/id-cards"),
          isActive: isRouteActive("/employees/id-cards"),
        },
        {
          href: "/employees/attendance",
          label: "Attendance",
          icon: Calendar,
          allowed: canView("/employees/attendance"),
          isActive: isRouteActive("/employees/attendance"),
        },
        {
          href: "/employees/scan",
          label: "Scan Attendance",
          icon: QrCode,
          allowed: canView("/employees/scan"),
          isActive: isRouteActive("/employees/scan"),
        },
        {
          href: "/staff",
          label: "Staff Access",
          icon: ShieldCheck,
          allowed: isAdmin,
          isActive: isRouteActive("/staff"),
        },
      ].filter((item) => item.allowed),
    },
    {
      id: "reports",
      label: "Reports & Admin",
      icon: Settings,
      isActive: isRouteActive("/analytics") || isRouteActive("/logs") || isRouteActive("/settings"),
      items: [
        {
          href: "/analytics/products",
          label: "Product Analytics",
          icon: Boxes,
          allowed: canView("/analytics"),
          isActive: isRouteActive("/analytics/products"),
        },
        {
          href: "/analytics/categories",
          label: "Category Analytics",
          icon: FolderTree,
          allowed: canView("/analytics"),
          isActive: isRouteActive("/analytics/categories"),
        },
        {
          href: "/analytics/sales",
          label: "Sales Analytics",
          icon: BarChart3,
          shortcut: "Alt+A",
          allowed: canView("/analytics"),
          isActive: pathname === "/analytics" || isRouteActive("/analytics/sales"),
        },
        {
          href: "/logs",
          label: "Audit Logs",
          icon: FileText,
          allowed: canView("/logs"),
          isActive: isRouteActive("/logs"),
        },
        {
          href: "/settings",
          label: "Settings",
          icon: Settings,
          shortcut: "Alt+,",
          badge: "v2.1.1",
          allowed: canView("/settings"),
          isActive: isRouteActive("/settings"),
        },
      ].filter((item) => item.allowed),
    },
  ].filter((group) => group.items.length > 0);

  return (
    <header className="sticky top-0 z-40 flex h-12 md:h-11 w-full items-center justify-between border-b border-[#cbd5e1] bg-white px-3 sm:px-4 select-none font-sans">
      {/* Left: Brand Logo + Horizontal Main Menu Bar with Hover Lists */}
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <Link
          href="/dashboard"
          title={businessName}
          className="flex items-center gap-2 shrink-0 cursor-pointer min-w-0"
        >
          {businessLogoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={businessLogoUrl}
              alt={businessName}
              className="h-8 w-auto max-w-[130px] object-contain shrink-0 border-0 outline-none"
            />
          ) : (
            <div className="flex h-7 w-7 items-center justify-center rounded-[3px] border border-[#96410f] bg-[#b85418] text-white shrink-0">
              <svg
                viewBox="0 0 24 24"
                className="h-4 w-4 fill-current text-white"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M13 2L3 14H12L11 22L21 10H12L13 2Z"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
          )}
          <span className="md:hidden text-sm font-medium text-[#0f172a] tracking-tight truncate max-w-[130px]">
            {businessName}
          </span>
        </Link>

        {isTestingEnv && (
          <span className="inline-flex items-center rounded-[3px] border border-[#e7ce7e] bg-[#fcf3cf] px-1.5 py-0.5 text-[10px] font-medium leading-none text-[#78350f] shrink-0">
            TESTING
          </span>
        )}

        {/* Desktop Main Menu Bar (Hover to view submenu list) */}
        <nav
          aria-label="Main menu"
          className="hidden md:flex items-center gap-0.5 min-w-0 flex-nowrap"
        >
          {menuGroups.map((group) => {
            const GroupIcon = group.icon;
            const isSingleDirect = Boolean(group.href && group.items.length <= 1);
            const isOpen = openMenuId === group.id;

            if (isSingleDirect && group.href) {
              return (
                <Link
                  key={group.id}
                  href={group.href}
                  title={group.shortcut ? `${group.label} (${group.shortcut})` : group.label}
                  className={`inline-flex items-center gap-1.5 rounded-[3px] border px-2 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    group.isActive
                      ? "border-[#83c7ed] bg-[#eef7fc] text-[#0f172a]"
                      : "border-transparent text-[#334155] hover:border-[#cbd5e1] hover:bg-[#f8fafc] hover:text-[#0f172a]"
                  }`}
                >
                  <GroupIcon
                    className={`h-3.5 w-3.5 shrink-0 ${
                      group.isActive ? "text-[#b85418]" : "text-[#64748b]"
                    }`}
                  />
                  <span>{group.label}</span>
                </Link>
              );
            }

            return (
              <div
                key={group.id}
                className="relative"
                onMouseEnter={() => handleOpenMenu(group.id)}
                onMouseLeave={scheduleCloseMenu}
              >
                <button
                  type="button"
                  onClick={() => setOpenMenuId(isOpen ? null : group.id)}
                  className={`inline-flex items-center gap-1 rounded-[3px] border px-2 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    group.isActive || isOpen
                      ? "border-[#83c7ed] bg-[#eef7fc] text-[#0f172a]"
                      : "border-transparent text-[#334155] hover:border-[#cbd5e1] hover:bg-[#f8fafc] hover:text-[#0f172a]"
                  }`}
                >
                  <GroupIcon
                    className={`h-3.5 w-3.5 shrink-0 ${
                      group.isActive || isOpen ? "text-[#b85418]" : "text-[#64748b]"
                    }`}
                  />
                  <span>{group.label}</span>
                  <ChevronDown
                    className={`h-3 w-3 text-[#64748b] transition-transform ${
                      isOpen ? "rotate-180 text-[#b85418]" : ""
                    }`}
                  />
                </button>

                {/* Hover Dropdown List */}
                {isOpen && (
                  <div className="absolute left-0 top-full pt-1 z-50 min-w-[225px]">
                    <div className="rounded-[3px] border border-[#cbd5e1] bg-white shadow-xl overflow-hidden">
                      <div className="flex items-center gap-2 border-b border-[#96410f] bg-[#b85418] px-3 py-1.5 text-white">
                        <GroupIcon className="h-3.5 w-3.5 text-white" />
                        <span className="text-[11px] font-medium tracking-tight">
                          {group.label}
                        </span>
                      </div>
                      <div className="p-1.5 space-y-0.5">
                        {group.items.map((sub) => {
                          const SubIcon = sub.icon;
                          return (
                            <Link
                              key={sub.href}
                              href={sub.href}
                              onClick={() => setOpenMenuId(null)}
                              className={`flex items-center gap-2 rounded-[3px] border px-2.5 py-1.5 text-xs transition-colors cursor-pointer ${
                                sub.isActive
                                  ? "border-[#83c7ed] bg-[#eef7fc] text-[#0f172a] font-medium"
                                  : "border-transparent text-[#334155] hover:bg-[#f1f5f9] hover:text-[#0f172a]"
                              }`}
                            >
                              <SubIcon
                                className={`h-3.5 w-3.5 shrink-0 ${
                                  sub.isActive ? "text-[#b85418]" : "text-[#64748b]"
                                }`}
                              />
                              <span className="flex-1 truncate">{sub.label}</span>
                              {sub.badge && (
                                <span className="rounded-[3px] border border-[#cbd5e1] bg-[#f8fafc] px-1 py-0.2 text-[9px] font-medium text-[#991b1b]">
                                  {sub.badge}
                                </span>
                              )}
                              {sub.shortcut && (
                                <kbd className="rounded-[3px] border border-[#cbd5e1] bg-[#f8fafc] px-1 py-0.2 text-[9px] font-mono text-[#475569]">
                                  {sub.shortcut}
                                </kbd>
                              )}
                            </Link>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </nav>
      </div>

      {/* Right: Icon-Only Quick Actions (POS, Purchases, Connect Printer, Reload) + Profile Menu */}
      <div className="flex items-center gap-1.5 shrink-0">
        {canUsePos && (
          <Link
            href="/pos"
            title="POS Billing Terminal (Alt+O)"
            aria-label="POS Billing Terminal"
            className={`flex h-8 w-8 items-center justify-center rounded-[3px] border transition-colors active:scale-95 cursor-pointer ${
              isRouteActive("/pos")
                ? "border-[#14532d] bg-[#15803d] text-white"
                : "border-[#99d8b5] bg-[#eefcf3] hover:bg-[#ddf7ec] text-[#157444]"
            }`}
          >
            <ShoppingCart className="h-4 w-4" />
          </Link>
        )}

        {canUsePurchases && (
          <Link
            href="/purchases"
            title="Purchases (Alt+P)"
            aria-label="Purchases"
            className={`flex h-8 w-8 items-center justify-center rounded-[3px] border transition-colors active:scale-95 cursor-pointer ${
              isRouteActive("/purchases") && !isRouteActive("/purchases/analytics")
                ? "border-[#96410f] bg-[#b85418] text-white"
                : "border-[#e6c4ae] bg-[#fff7f0] hover:bg-[#ffedd9] text-[#b85418]"
            }`}
          >
            <ShoppingBag className="h-4 w-4" />
          </Link>
        )}

        {canConfigurePrinter && (
          <button
            type="button"
            onClick={onOpenPrinterModal}
            aria-label={connectedPrinter ? `Printer connected: ${connectedPrinter}` : "Connect Printer"}
            title={
              connectedPrinter
                ? `Connected: ${connectedPrinter} (${printerMethod === "bluetooth" ? "Web Bluetooth" : "WebUSB"})`
                : "Connect Thermal Printer"
            }
            className={`relative flex h-8 w-8 items-center justify-center rounded-[3px] border transition-colors active:scale-95 cursor-pointer ${
              connectedPrinter
                ? "border-[#99d8b5] bg-[#eefcf3] hover:bg-[#ddf7ec] text-[#15803d]"
                : "border-[#cbd5e1] bg-[#f8fafc] hover:bg-[#eef7fc] text-[#b85418]"
            }`}
          >
            <Printer className="h-4 w-4" />
            <span
              className={`absolute top-1 right-1 h-1.5 w-1.5 rounded-full ${
                connectedPrinter ? "bg-[#15803d] animate-pulse" : "bg-[#b85418]"
              }`}
            />
          </button>
        )}

        <button
          type="button"
          onClick={() => void handleHardReload()}
          disabled={isReloading}
          title="Hard Reload App"
          aria-label="Hard Reload App"
          className="flex h-8 w-8 items-center justify-center rounded-[3px] border border-[#cbd5e1] bg-white hover:bg-[#f1f5f9] text-[#15803d] transition-colors active:scale-95 cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`h-4 w-4 ${isReloading ? "animate-spin" : ""}`} />
        </button>

        {/* Login Details & Profile Menu */}
        <div className="relative ml-0.5">
          <button
            type="button"
            onClick={() => {
              setOpenMenuId(null);
              setIsProfileOpen(!isProfileOpen);
            }}
            className="flex items-center gap-1.5 rounded-[3px] border border-[#cbd5e1] bg-[#f8fafc] p-0.5 pr-2 hover:bg-[#f1f5f9] cursor-pointer transition-colors focus:outline-hidden"
          >
            <div className="flex h-6 w-6 items-center justify-center rounded-[2px] bg-[#b85418] text-[11px] font-medium text-white uppercase shrink-0">
              {initials}
            </div>
            <div className="hidden sm:flex flex-col text-left">
              <span className="text-[11px] font-medium leading-none text-[#0f172a] max-w-[90px] truncate">
                {displayName}
              </span>
              <span className="text-[9px] text-[#64748b] leading-none mt-0.5">{roleLabel}</span>
            </div>
            <ChevronDown className="h-3 w-3 text-[#64748b] ml-0.5 shrink-0" />
          </button>

          {isProfileOpen && (
            <div
              className="absolute right-0 mt-1.5 w-64 rounded-[3px] border border-[#cbd5e1] bg-white p-0 shadow-lg z-50 text-xs overflow-hidden"
              onClick={() => setIsProfileOpen(false)}
            >
              <div className="border-b border-[#96410f] bg-[#b85418] px-3 py-2 text-white">
                <div className="flex items-center justify-between">
                  <p className="font-medium text-white">{displayName}</p>
                  <span className="rounded-[3px] bg-[#eefcf3] border border-[#99d8b5] px-1.5 py-0.5 text-[10px] font-medium text-[#157444]">
                    {roleLabel}
                  </span>
                </div>
                <p className="text-[10.5px] text-white/85 mt-0.5">{contactIdentity}</p>
              </div>
              <div className="px-3 py-2 border-b border-[#e2e8f0] bg-[#f8fafc]">
                <div className="flex items-center gap-1.5 text-[11px] text-[#334155]">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#15803d]" />
                  <span>
                    {user?.role === "admin"
                      ? `${businessName} • Full Admin Access`
                      : `${businessName} • Role-Based Staff Access`}
                  </span>
                </div>
              </div>

              <div className="px-3 py-2 border-b border-[#e2e8f0] text-[11px]">
                <div className="flex items-center justify-between text-[#64748b] mb-1">
                  <span>Hardware Printer</span>
                  {connectedPrinter ? (
                    <span className="text-[#15803d] font-medium">
                      {printerMethod === "bluetooth" ? "Bluetooth Ready" : "WebUSB Ready"}
                    </span>
                  ) : (
                    <span className="text-[#b85418] font-medium">Not Connected</span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 text-[10px] text-[#334155]">
                  <Printer className="h-3 w-3 text-[#64748b]" />
                  <span className="truncate">{connectedPrinter || "Browser Print Fallback"}</span>
                </div>
              </div>

              <div className="p-1.5">
                <Link
                  href="/profile"
                  className="flex w-full items-center gap-2 rounded-[3px] px-2.5 py-1.5 text-[#1e293b] hover:bg-[#eef7fc] cursor-pointer transition-colors"
                >
                  <User className="h-3.5 w-3.5 text-[#b85418]" />
                  <span>All Menus &amp; Profile</span>
                </Link>
                {canView("/settings") && (
                  <Link
                    href="/settings"
                    className="flex w-full items-center gap-2 rounded-[3px] px-2.5 py-1.5 text-[#1e293b] hover:bg-[#eef7fc] cursor-pointer transition-colors"
                  >
                    <Settings className="h-3.5 w-3.5 text-[#64748b]" />
                    <span>Settings</span>
                  </Link>
                )}
                {canConfigurePrinter && (
                  <button
                    type="button"
                    onClick={onOpenPrinterModal}
                    className="flex w-full items-center gap-2 rounded-[3px] px-2.5 py-1.5 text-[#1e293b] hover:bg-[#eef7fc] cursor-pointer transition-colors"
                  >
                    <Printer className="h-3.5 w-3.5 text-[#64748b]" />
                    <span>Printer Preferences</span>
                  </button>
                )}
              </div>

              <div className="border-t border-[#e2e8f0] p-1.5">
                <button
                  type="button"
                  onClick={() => void logout()}
                  className="flex w-full items-center gap-2 rounded-[3px] px-2.5 py-1.5 text-[#991b1b] hover:bg-[#f6dfe1] cursor-pointer transition-colors"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sign out</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
