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
        accentClass: "bg-emerald-50 text-[#107548] border-emerald-200",
      },
      {
        href: "/pos",
        label: "POS Billing",
        subtitle: "Scan & settle bills",
        icon: ShoppingCart,
        accentClass: "bg-emerald-100 text-emerald-800 border-emerald-300",
      },
      {
        href: "/sales",
        label: "Sales & Invoices",
        subtitle: "Bills & receipts",
        icon: Receipt,
        accentClass: "bg-blue-50 text-blue-700 border-blue-200",
      },
      {
        href: "/sales/employee-sales",
        label: "Employee Sales",
        subtitle: "Staff sales totals",
        icon: Award,
        accentClass: "bg-amber-50 text-amber-700 border-amber-200",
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
        accentClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
      },
      {
        href: "/purchases/analytics",
        label: "Purchase Analytics",
        subtitle: "Monthly spend & trends",
        icon: TrendingUp,
        accentClass: "bg-indigo-50 text-indigo-700 border-indigo-200",
      },
      {
        href: "/suppliers",
        label: "Suppliers",
        subtitle: "Vendor directory",
        icon: Building2,
        accentClass: "bg-zinc-100 text-zinc-700 border-zinc-200",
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
        accentClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
      },
      {
        href: "/products/add",
        label: "Add Product",
        subtitle: "Create new SKU",
        icon: Plus,
        accentClass: "bg-teal-50 text-teal-700 border-teal-200",
      },
      {
        href: "/products/barcode",
        label: "Barcode Generator",
        subtitle: "Print label stickers",
        icon: Barcode,
        accentClass: "bg-zinc-100 text-zinc-800 border-zinc-200",
      },
      {
        href: "/products/barcode/layouts",
        label: "Barcode Layouts",
        subtitle: "Default, Size & Offer",
        icon: LayoutTemplate,
        accentClass: "bg-purple-50 text-purple-700 border-purple-200",
      },
      {
        href: "/categories",
        label: "Categories",
        subtitle: "Product groups",
        icon: FolderTree,
        accentClass: "bg-sky-50 text-sky-700 border-sky-200",
      },
      {
        href: "/brands",
        label: "Brands",
        subtitle: "Brand labels",
        icon: Tag,
        accentClass: "bg-rose-50 text-rose-700 border-rose-200",
      },
      {
        href: "/variants",
        label: "Variants",
        subtitle: "Sizes & colors",
        icon: SlidersHorizontal,
        accentClass: "bg-orange-50 text-orange-700 border-orange-200",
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
        accentClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
      },
      {
        href: "/store-room",
        label: "Store Room",
        subtitle: "Shelf locations",
        icon: Store,
        accentClass: "bg-zinc-100 text-zinc-700 border-zinc-200",
      },
      {
        href: "/store-requests",
        label: "Store Requests",
        subtitle: "Stock replenishment",
        icon: Inbox,
        accentClass: "bg-amber-50 text-amber-700 border-amber-200",
      },
      {
        href: "/stock-transfer",
        label: "Stock Transfer",
        subtitle: "Move inventory",
        icon: Truck,
        accentClass: "bg-blue-50 text-blue-700 border-blue-200",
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
        accentClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
      },
      {
        href: "/discounts/order",
        label: "Order Discounts",
        subtitle: "Bill total offers",
        icon: Percent,
        accentClass: "bg-teal-50 text-teal-700 border-teal-200",
      },
      {
        href: "/discounts/product",
        label: "Product Discounts",
        subtitle: "Item level offers",
        icon: Tag,
        accentClass: "bg-indigo-50 text-indigo-700 border-indigo-200",
      },
      {
        href: "/discounts/customer",
        label: "Customer Discounts",
        subtitle: "Loyalty promos",
        icon: Users,
        accentClass: "bg-purple-50 text-purple-700 border-purple-200",
      },
      {
        href: "/returns",
        label: "Returns",
        subtitle: "Refunds & restock",
        icon: RotateCcw,
        accentClass: "bg-rose-50 text-rose-700 border-rose-200",
      },
      {
        href: "/exchanges",
        label: "Exchanges",
        subtitle: "Swap & credit notes",
        icon: ArrowLeftRight,
        accentClass: "bg-blue-50 text-blue-700 border-blue-200",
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
        accentClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
      },
      {
        href: "/employees/id-cards",
        label: "Employee ID Cards",
        subtitle: "Printable QR badges",
        icon: CreditCard,
        accentClass: "bg-sky-50 text-sky-700 border-sky-200",
      },
      {
        href: "/employees/attendance",
        label: "Attendance",
        subtitle: "Daily logs",
        icon: Calendar,
        accentClass: "bg-amber-50 text-amber-700 border-amber-200",
      },
      {
        href: "/employees/scan",
        label: "Scan Attendance",
        subtitle: "QR check-in",
        icon: QrCode,
        accentClass: "bg-purple-50 text-purple-700 border-purple-200",
      },
      {
        href: "/customers",
        label: "Customers",
        subtitle: "Buyers & khata",
        icon: Users,
        accentClass: "bg-zinc-100 text-zinc-800 border-zinc-200",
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
        accentClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
      },
      {
        href: "/warehouses",
        label: "Warehouses",
        subtitle: "Storage depots",
        icon: Warehouse,
        accentClass: "bg-zinc-100 text-zinc-700 border-zinc-200",
      },
      {
        href: "/analytics",
        label: "Analytics",
        subtitle: "Sales insights",
        icon: BarChart3,
        accentClass: "bg-indigo-50 text-indigo-700 border-indigo-200",
      },
      {
        href: "/logs",
        label: "Audit Logs",
        subtitle: "System events",
        icon: FileText,
        accentClass: "bg-zinc-100 text-zinc-700 border-zinc-200",
      },
      {
        href: "/staff",
        label: "Staff Accounts",
        subtitle: "Roles & permissions",
        icon: ShieldCheck,
        accentClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
        adminOnly: true,
      },
      {
        href: "/settings",
        label: "Settings",
        subtitle: "Store & printer config",
        icon: Settings,
        accentClass: "bg-zinc-100 text-zinc-800 border-zinc-200",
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
    <div className="flex-1 bg-zinc-50/60 min-h-full p-4 sm:p-6 space-y-6 font-sans select-none">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Top Section: Card-Based Login Profile */}
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#107548] text-lg font-extrabold text-white shadow-xs">
                {initials}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="text-base sm:text-lg font-bold text-zinc-900 truncate">
                    {displayName}
                  </h1>
                  <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#107548]">
                    {roleLabel}
                  </span>
                </div>
                <p className="text-xs font-mono text-zinc-500 mt-0.5 truncate">
                  {identityText}
                </p>
                <div className="flex items-center gap-1.5 text-[11px] text-zinc-600 mt-1">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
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
                  className="flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100 px-3 py-2 text-[11px] font-semibold text-[#107548] cursor-pointer transition-colors"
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
                className="flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 px-3 py-2 text-[11px] font-semibold text-zinc-700 cursor-pointer transition-colors"
              >
                <RefreshCw
                  className={`h-4 w-4 shrink-0 text-zinc-600 ${
                    reloading ? "animate-spin" : ""
                  }`}
                />
                <span>Refresh</span>
              </button>

              <button
                type="button"
                onClick={() => void logout()}
                className="flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 px-3 py-2 text-[11px] font-semibold text-rose-700 cursor-pointer transition-colors"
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
                <h2 className="px-1 text-[11px] font-bold uppercase tracking-wider text-zinc-500 font-mono">
                  {group.title}
                </h2>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                  {visibleItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        className="group rounded-2xl border border-zinc-200 bg-white p-3.5 shadow-2xs hover:border-emerald-300 hover:shadow-sm active:scale-[0.98] transition-all flex flex-col justify-between gap-3 cursor-pointer"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div
                            className={`flex h-10 w-10 items-center justify-center rounded-xl border ${item.accentClass}`}
                          >
                            <Icon className="h-5 w-5" />
                          </div>
                          <ChevronRight className="h-4 w-4 text-zinc-300 group-hover:text-emerald-600 transition-colors shrink-0 mt-1" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs sm:text-sm font-bold text-zinc-900 truncate group-hover:text-[#107548] transition-colors">
                            {item.label}
                          </div>
                          <div className="text-[11px] text-zinc-500 truncate mt-0.5">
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
