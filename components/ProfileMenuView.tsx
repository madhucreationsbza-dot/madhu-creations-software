"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeftRight,
  Award,
  BarChart3,
  Barcode,
  Boxes,
  Building2,
  Calendar,
  ChevronRight,
  CreditCard,
  FileText,
  FolderTree,
  Inbox,
  LayoutDashboard,
  LayoutTemplate,
  LogOut,
  Package,
  Percent,
  Plus,
  Printer,
  QrCode,
  Receipt,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Store,
  Tag,
  TrendingUp,
  Truck,
  UserCheck,
  Users,
  Warehouse,
  type LucideIcon,
} from "lucide-react";
import { useAuth } from "./AuthContext";
import { getStoreSettings, subscribeStoreSettings } from "@/lib/storeSettings";
import { getPrinterState, subscribePrinterState } from "@/lib/thermalPrinter";

interface MenuCardDef {
  href: string;
  label: string;
  subtitle: string;
  icon: LucideIcon;
  accentClass: string;
  adminOnly?: boolean;
}

interface MenuGroupDef {
  title: string;
  items: MenuCardDef[];
}

const MENU_GROUPS: MenuGroupDef[] = [
  {
    title: "Core Operations",
    items: [
      {
        href: "/dashboard",
        label: "Dashboard",
        subtitle: "Overview & metrics",
        icon: LayoutDashboard,
        accentClass: "bg-[#ddf7ec] text-[#0e6b4c] border-[#99d8b5]",
      },
      {
        href: "/pos",
        label: "POS Billing",
        subtitle: "Scan & settle bills",
        icon: ShoppingCart,
        accentClass: "bg-[#ddf7ec] text-[#0e6b4c] border-[#99d8b5]",
      },
      {
        href: "/sales",
        label: "Sales & Invoices",
        subtitle: "Bills & receipts",
        icon: Receipt,
        accentClass: "bg-[#eef7fc] text-[#b85418] border-[#cbd5e1]",
      },
      {
        href: "/sales/employee-sales",
        label: "Employee Sales",
        subtitle: "Staff sales totals",
        icon: Award,
        accentClass: "bg-[#fcf3cf] text-[#78350f] border-[#e7ce7e]",
      },
    ],
  },
  {
    title: "Purchases & Suppliers",
    items: [
      {
        href: "/purchases",
        label: "Purchases",
        subtitle: "Add stock & barcodes",
        icon: ShoppingBag,
        accentClass: "bg-[#ddf7ec] text-[#0e6b4c] border-[#99d8b5]",
      },
      {
        href: "/purchases/analytics",
        label: "Purchase Analytics",
        subtitle: "Monthly spend & trends",
        icon: TrendingUp,
        accentClass: "bg-[#e6e8fa] text-[#312e81] border-[#c7cbe8]",
      },
      {
        href: "/suppliers",
        label: "Suppliers",
        subtitle: "Vendor directory",
        icon: Building2,
        accentClass: "bg-[#eef7fc] text-[#b85418] border-[#cbd5e1]",
      },
    ],
  },
  {
    title: "Products & Barcodes",
    items: [
      {
        href: "/products",
        label: "Products",
        subtitle: "Catalog & items",
        icon: Package,
        accentClass: "bg-[#ddf7ec] text-[#0e6b4c] border-[#99d8b5]",
      },
      {
        href: "/products/add",
        label: "Add Product",
        subtitle: "Create new SKU",
        icon: Plus,
        accentClass: "bg-[#eef7fc] text-[#b85418] border-[#cbd5e1]",
      },
      {
        href: "/products/barcode",
        label: "Barcode Generator",
        subtitle: "Print label stickers",
        icon: Barcode,
        accentClass: "bg-[#f4f5f7] text-[#334155] border-[#cbd5e1]",
      },
      {
        href: "/products/barcode/layouts",
        label: "Barcode Layouts",
        subtitle: "Default, Size & Offer",
        icon: LayoutTemplate,
        accentClass: "bg-[#e6e8fa] text-[#312e81] border-[#c7cbe8]",
      },
      {
        href: "/categories",
        label: "Categories",
        subtitle: "Product groups",
        icon: FolderTree,
        accentClass: "bg-[#eef7fc] text-[#b85418] border-[#cbd5e1]",
      },
      {
        href: "/brands",
        label: "Brands",
        subtitle: "Brand labels",
        icon: Tag,
        accentClass: "bg-[#f6dfe1] text-[#8b1e2b] border-[#e2b4b4]",
      },
      {
        href: "/variants",
        label: "Variants",
        subtitle: "Sizes & colors",
        icon: SlidersHorizontal,
        accentClass: "bg-[#fcf3cf] text-[#78350f] border-[#e7ce7e]",
      },
    ],
  },
  {
    title: "Inventory & Stock",
    items: [
      {
        href: "/inventory",
        label: "Inventory Stock",
        subtitle: "Multi-store levels",
        icon: Boxes,
        accentClass: "bg-[#ddf7ec] text-[#0e6b4c] border-[#99d8b5]",
      },
      {
        href: "/store-room",
        label: "Store Room",
        subtitle: "Shelf locations",
        icon: Store,
        accentClass: "bg-[#f4f5f7] text-[#334155] border-[#cbd5e1]",
      },
      {
        href: "/store-requests",
        label: "Store Requests",
        subtitle: "Stock replenishment",
        icon: Inbox,
        accentClass: "bg-[#fcf3cf] text-[#78350f] border-[#e7ce7e]",
      },
      {
        href: "/stock-transfer",
        label: "Stock Transfer",
        subtitle: "Move inventory",
        icon: Truck,
        accentClass: "bg-[#eef7fc] text-[#b85418] border-[#cbd5e1]",
      },
    ],
  },
  {
    title: "Discounts, Returns & Exchanges",
    items: [
      {
        href: "/discounts",
        label: "Discounts & Coupons",
        subtitle: "All promo rules",
        icon: Percent,
        accentClass: "bg-[#ddf7ec] text-[#0e6b4c] border-[#99d8b5]",
      },
      {
        href: "/discounts/order",
        label: "Order Discounts",
        subtitle: "Bill total offers",
        icon: Percent,
        accentClass: "bg-[#eef7fc] text-[#b85418] border-[#cbd5e1]",
      },
      {
        href: "/discounts/product",
        label: "Product Discounts",
        subtitle: "Item level offers",
        icon: Tag,
        accentClass: "bg-[#fcf3cf] text-[#78350f] border-[#e7ce7e]",
      },
      {
        href: "/discounts/customer",
        label: "Customer Discounts",
        subtitle: "Loyalty promos",
        icon: Users,
        accentClass: "bg-[#e6e8fa] text-[#312e81] border-[#c7cbe8]",
      },
      {
        href: "/returns",
        label: "Returns",
        subtitle: "Refunds & restock",
        icon: RotateCcw,
        accentClass: "bg-[#f6dfe1] text-[#8b1e2b] border-[#e2b4b4]",
      },
      {
        href: "/exchanges",
        label: "Exchanges",
        subtitle: "Swap & credit notes",
        icon: ArrowLeftRight,
        accentClass: "bg-[#eef7fc] text-[#b85418] border-[#cbd5e1]",
      },
    ],
  },
  {
    title: "Employees & Customers",
    items: [
      {
        href: "/employees",
        label: "Employees",
        subtitle: "Staff directory & pay",
        icon: UserCheck,
        accentClass: "bg-[#ddf7ec] text-[#0e6b4c] border-[#99d8b5]",
      },
      {
        href: "/employees/id-cards",
        label: "Employee ID Cards",
        subtitle: "Printable QR badges",
        icon: CreditCard,
        accentClass: "bg-[#eef7fc] text-[#b85418] border-[#cbd5e1]",
      },
      {
        href: "/employees/attendance",
        label: "Attendance",
        subtitle: "Daily logs",
        icon: Calendar,
        accentClass: "bg-[#fcf3cf] text-[#78350f] border-[#e7ce7e]",
      },
      {
        href: "/employees/scan",
        label: "Scan Attendance",
        subtitle: "QR check-in",
        icon: QrCode,
        accentClass: "bg-[#e6e8fa] text-[#312e81] border-[#c7cbe8]",
      },
      {
        href: "/customers",
        label: "Customers",
        subtitle: "Buyers & khata",
        icon: Users,
        accentClass: "bg-[#eef7fc] text-[#b85418] border-[#cbd5e1]",
      },
    ],
  },
  {
    title: "Stores, Reports & System",
    items: [
      {
        href: "/stores",
        label: "Stores",
        subtitle: "Retail branches",
        icon: Store,
        accentClass: "bg-[#ddf7ec] text-[#0e6b4c] border-[#99d8b5]",
      },
      {
        href: "/warehouses",
        label: "Warehouses",
        subtitle: "Storage depots",
        icon: Warehouse,
        accentClass: "bg-[#f4f5f7] text-[#334155] border-[#cbd5e1]",
      },
      {
        href: "/analytics/products",
        label: "Product Analytics",
        subtitle: "Product-wise bills & totals",
        icon: Boxes,
        accentClass: "bg-[#eef7fc] text-[#b85418] border-[#cbd5e1]",
      },
      {
        href: "/analytics/categories",
        label: "Category Analytics",
        subtitle: "Category-wise bills & totals",
        icon: FolderTree,
        accentClass: "bg-[#e6e8fa] text-[#312e81] border-[#c7cbe8]",
      },
      {
        href: "/analytics/sales",
        label: "Sales Analytics",
        subtitle: "Bills, exchange & return refunds",
        icon: BarChart3,
        accentClass: "bg-[#ddf7ec] text-[#0e6b4c] border-[#99d8b5]",
      },
      {
        href: "/logs",
        label: "Audit Logs",
        subtitle: "System events",
        icon: FileText,
        accentClass: "bg-[#fcf3cf] text-[#78350f] border-[#e7ce7e]",
      },
      {
        href: "/staff",
        label: "Staff Accounts",
        subtitle: "Roles & permissions",
        icon: ShieldCheck,
        accentClass: "bg-[#ddf7ec] text-[#0e6b4c] border-[#99d8b5]",
        adminOnly: true,
      },
      {
        href: "/settings",
        label: "Settings",
        subtitle: "Store & printer config",
        icon: Settings,
        accentClass: "bg-[#eef7fc] text-[#b85418] border-[#cbd5e1]",
      },
    ],
  },
];

export default function ProfileMenuView() {
  const { user, isAdmin, canView, canEdit, logout } = useAuth();
  const [businessName, setBusinessName] = useState(
    () => getStoreSettings().profile.businessName || "Madhu Creations"
  );
  const [printerName, setPrinterName] = useState(
    () => getPrinterState().deviceName || ""
  );
  const [reloading, setReloading] = useState(false);

  useEffect(() => {
    const unsubStore = subscribeStoreSettings((s) => {
      if (s.profile.businessName?.trim()) {
        setBusinessName(s.profile.businessName.trim());
      }
    });
    const unsubPrinter = subscribePrinterState((p) => {
      setPrinterName(p.isConnected ? p.deviceName : "");
    });
    return () => {
      unsubStore();
      unsubPrinter();
    };
  }, []);

  const displayName = user?.name || "User";
  const initials =
    displayName
      .split(" ")
      .map((w) => w.charAt(0))
      .join("")
      .slice(0, 2)
      .toUpperCase() || "MC";
  const roleLabel = user?.role === "admin" ? "Administrator" : "Staff Account";
  const identityText =
    user?.role === "admin"
      ? user.email || "Admin Portal"
      : user?.mobile
        ? `Mobile: ${user.mobile}`
        : `ID: ${user?.id || "Staff"}`;

  const canConfigurePrinter =
    canEdit("/pos") || canEdit("/sales") || canEdit("/settings");

  const handleHardRefresh = () => {
    setReloading(true);
    window.location.reload();
  };

  return (
    <div className="flex-1 bg-[#f3f5f8] text-[#0f172a] min-h-full font-sans select-none">
      {/* Classic Steel-Blue Page Header Strip */}
      <div className="border-b border-[#96410f] bg-[#b85418] text-white px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h1 className="text-lg font-medium tracking-tight text-white">
            Workspace Menu &amp; Profile
          </h1>
          <span className="rounded border border-[#cbd5e1] bg-white/85 px-2 py-0.5 text-[10px] font-mono font-medium text-[#b85418]">
            {roleLabel}
          </span>
        </div>
        <span className="text-xs font-mono text-white/85">{businessName}</span>
      </div>

      <div className="w-full p-4 sm:p-6 space-y-6">
        {/* Top Section: Card-Based Login Profile */}
        <div className="rounded-[3px] border border-[#cbd5e1] bg-white p-5 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[3px] border border-[#14532d] bg-[#15803d] text-lg font-medium text-white shadow-xs">
                {initials}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-base sm:text-lg font-medium text-[#0f172a] truncate">
                    {displayName}
                  </h2>
                  <span className="rounded bg-[#ddf7ec] border border-[#99d8b5] px-2.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-[#0e6b4c]">
                    {roleLabel}
                  </span>
                </div>
                <p className="text-xs font-mono text-[#475569] mt-0.5 truncate">
                  {identityText}
                </p>
                <div className="flex items-center gap-1.5 text-[11px] text-[#334155] mt-1">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#0e6b4c] shrink-0" />
                  <span className="truncate">
                    {businessName} •{" "}
                    {isAdmin ? "Full System Access" : "Permission-Based Access"}
                  </span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 sm:flex sm:items-center gap-2 shrink-0">
              {canConfigurePrinter && (
                <button
                  type="button"
                  onClick={() =>
                    window.dispatchEvent(new CustomEvent("srk:open-printer-modal"))
                  }
                  className="flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 rounded border border-[#cbd5e1] bg-[#eef7fc] hover:bg-[#eef7fc] px-3 py-2 text-[11px] font-medium text-[#b85418] cursor-pointer transition-colors"
                >
                  <Printer className="h-4 w-4 shrink-0" />
                  <span className="truncate max-w-[90px]">
                    {printerName || "Printer"}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={handleHardRefresh}
                disabled={reloading}
                className="flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 rounded border border-[#cbd5e1] bg-[#f4f5f7] hover:bg-[#eef7fc] px-3 py-2 text-[11px] font-medium text-[#334155] cursor-pointer transition-colors"
              >
                <RefreshCw
                  className={`h-4 w-4 shrink-0 text-[#475569] ${
                    reloading ? "animate-spin" : ""
                  }`}
                />
                <span>Refresh</span>
              </button>

              <button
                type="button"
                onClick={() => void logout()}
                className="flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 rounded border border-[#e2b4b4] bg-[#f6dfe1] hover:bg-[#f6dfe1] px-3 py-2 text-[11px] font-medium text-[#8b1e2b] cursor-pointer transition-colors"
              >
                <LogOut className="h-4 w-4 shrink-0" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        </div>

        {/* All Menus Section: Card-Based Navigation for Every Permitted Menu */}
        <div className="space-y-5">
          {MENU_GROUPS.map((group) => {
            const visibleItems = group.items.filter((item) => {
              if (item.adminOnly && !isAdmin) return false;
              return canView(item.href);
            });
            if (visibleItems.length === 0) return null;

            return (
              <section key={group.title} className="space-y-2.5">
                <h2 className="px-1 text-[11px] font-medium uppercase tracking-wider text-[#0f172a] font-mono">
                  {group.title}
                </h2>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                  {visibleItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        className="group rounded-[3px] border border-[#cbd5e1] bg-white p-3.5 shadow-xs hover:border-[#0284c7] hover:bg-[#f7fbfe] active:scale-[0.98] transition-all flex flex-col justify-between gap-3 cursor-pointer"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div
                            className={`flex h-10 w-10 items-center justify-center rounded-[3px] border ${item.accentClass}`}
                          >
                            <Icon className="h-5 w-5" />
                          </div>
                          <ChevronRight className="h-4 w-4 text-[#8ba9cc] group-hover:text-[#b85418] transition-colors shrink-0 mt-1" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs sm:text-sm font-medium text-[#0f172a] truncate group-hover:text-[#b85418] transition-colors">
                            {item.label}
                          </div>
                          <div className="text-[11px] text-[#475569] truncate mt-0.5">
                            {item.subtitle}
                          </div>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
