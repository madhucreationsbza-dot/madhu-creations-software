"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "./AuthContext";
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
} from "lucide-react";

export default function Sidebar() {
  const pathname = usePathname();
  const { canView, isAdmin } = useAuth();

  const [productManagerOpen, setProductManagerOpen] = useState(true);
  const [stockManagerOpen, setStockManagerOpen] = useState(true);
  const [discountManagerOpen, setDiscountManagerOpen] = useState(true);
  const [employeeManagerOpen, setEmployeeManagerOpen] = useState(true);
  const [salesManagerOpen, setSalesManagerOpen] = useState(true);
  const [productCount, setProductCount] = useState<number | null>(null);
  const [categoryCount, setCategoryCount] = useState<number | null>(null);
  const [variantCount, setVariantCount] = useState<number | null>(null);
  const [storeCount, setStoreCount] = useState<number | null>(null);
  const [warehouseCount, setWarehouseCount] = useState<number | null>(null);
  const [discountCount, setDiscountCount] = useState<number | null>(null);
  const [employeeCount, setEmployeeCount] = useState<number | null>(null);
  const [salesCount, setSalesCount] = useState<number | null>(null);

  useEffect(() => {
    let unsubProd: () => void = () => {};
    let unsubCat: () => void = () => {};
    let unsubVar: () => void = () => {};
    let unsubStores: () => void = () => {};
    let unsubWarehouses: () => void = () => {};
    let unsubDiscounts: () => void = () => {};
    let unsubEmployees: () => void = () => {};
    let unsubSales: () => void = () => {};

    try {
      unsubProd = onSnapshot(collection(db, "products"), (snap) => {
        setProductCount(snap.size);
      }, (err) => console.warn("Product listener notice:", err));

      unsubCat = onSnapshot(collection(db, "categories"), (snap) => {
        setCategoryCount(snap.size);
      }, (err) => console.warn("Category listener notice:", err));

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
    } catch (e) {
      console.warn("Firestore listeners error:", e);
    }

    return () => {
      unsubProd();
      unsubCat();
      unsubVar();
      unsubStores();
      unsubWarehouses();
      unsubDiscounts();
      unsubEmployees();
      unsubSales();
    };
  }, []);

  const isActive = (path: string) => {
    if (path === "/dashboard" && (pathname === "/dashboard" || pathname === "/")) return true;
    return pathname === path || pathname?.startsWith(path + "/");
  };

  const showProducts = canView("/products");
  const showCategories = canView("/categories");
  const showVariants = canView("/variants");
  const showProductSection = showProducts || showCategories || showVariants;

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

  const showStores = canView("/stores");
  const showWarehouses = canView("/warehouses");
  const showCustomers = canView("/customers");
  const showOperationsSection = showStores || showWarehouses || showCustomers;

  const showAnalytics = canView("/analytics");
  const showLogs = canView("/logs");
  const showInsightsSection = showAnalytics || showLogs;

  const showSettings = canView("/settings");

  const isProductManagerActive = isActive("/products") || isActive("/categories") || isActive("/variants");
  const isStockManagerActive =
    isActive("/inventory") ||
    isActive("/store-room") ||
    isActive("/store-requests") ||
    isActive("/stock-transfer");
  const isDiscountManagerActive = isActive("/discounts");
  const isEmployeeManagerActive = isActive("/employees");
  const isSalesManagerActive = isActive("/pos") || isActive("/sales") || isActive("/orders");

  return (
    <aside className="w-56 shrink-0 border-r border-zinc-200 bg-white flex flex-col justify-between h-full text-xs select-none">
      {/* Primary Navigation List */}
      <div className="flex-1 overflow-y-auto py-3 px-2 space-y-1">
        {canView("/dashboard") && (
          <Link
            href="/dashboard"
            className={`flex items-center gap-2.5 rounded-md px-2.5 py-1.5 font-medium cursor-pointer transition-all ${
              isActive("/dashboard")
                ? "bg-zinc-100 text-zinc-900 font-semibold"
                : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
            }`}
          >
            <LayoutDashboard className={`h-4 w-4 shrink-0 ${isActive("/dashboard") ? "text-zinc-900" : "text-zinc-500"}`} />
            <span>Dashboard</span>
          </Link>
        )}

        {/* Product Manager Accordion */}
        {showProductSection && (
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setProductManagerOpen(!productManagerOpen)}
              className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 font-medium cursor-pointer transition-all ${
                isProductManagerActive
                  ? "text-zinc-900 bg-zinc-50/70"
                  : "text-zinc-700 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Package className={`h-4 w-4 shrink-0 ${isProductManagerActive ? "text-emerald-600" : "text-zinc-500"}`} />
                <span className="font-medium">Product Manager</span>
              </div>
              <div className="flex items-center gap-1">
                {productManagerOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
                )}
              </div>
            </button>

            {productManagerOpen && (
              <div className="mt-1 ml-4 pl-2 border-l border-zinc-200/80 space-y-0.5">
                {showProducts && (
                  <Link
                    href="/products"
                    className={`flex items-center justify-between rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                      isActive("/products")
                        ? "bg-zinc-100 text-zinc-900 font-semibold"
                        : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <Boxes className={`h-3.5 w-3.5 shrink-0 ${isActive("/products") ? "text-zinc-900" : "text-zinc-400"}`} />
                      <span>Products</span>
                    </div>
                    <span
                      suppressHydrationWarning
                      className="text-[10px] text-zinc-600 font-mono font-medium bg-zinc-100 px-1.5 py-0.2 rounded border border-zinc-200"
                    >
                      {productCount !== null ? productCount : "—"}
                    </span>
                  </Link>
                )}

                {showCategories && (
                  <Link
                    href="/categories"
                    className={`flex items-center justify-between rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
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
                )}

                {showVariants && (
                  <Link
                    href="/variants"
                    className={`flex items-center justify-between rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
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
                )}
              </div>
            )}
          </div>
        )}

        {/* Stock Manager Accordion */}
        {showStockSection && (
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setStockManagerOpen(!stockManagerOpen)}
              className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 font-medium cursor-pointer transition-all ${
                isStockManagerActive
                  ? "text-zinc-900 bg-zinc-50/70"
                  : "text-zinc-700 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Boxes className={`h-4 w-4 shrink-0 ${isStockManagerActive ? "text-emerald-600" : "text-zinc-500"}`} />
                <span className="font-medium">Stock Manager</span>
              </div>
              <div className="flex items-center gap-1">
                {stockManagerOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
                )}
              </div>
            </button>

            {stockManagerOpen && (
              <div className="mt-1 ml-4 pl-2 border-l border-zinc-200/80 space-y-0.5">
                {showInventory && (
                  <Link
                    href="/inventory"
                    className={`flex items-center justify-between rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                      isActive("/inventory")
                        ? "bg-zinc-100 text-zinc-900 font-semibold"
                        : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <Warehouse className={`h-3.5 w-3.5 shrink-0 ${isActive("/inventory") ? "text-zinc-900" : "text-zinc-400"}`} />
                      <span>Inventory Stock</span>
                    </div>
                  </Link>
                )}

                {showStoreRoom && (
                  <Link
                    href="/store-room"
                    className={`flex items-center justify-between rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                      isActive("/store-room")
                        ? "bg-zinc-100 text-zinc-900 font-semibold"
                        : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <Store className={`h-3.5 w-3.5 shrink-0 ${isActive("/store-room") ? "text-zinc-900" : "text-zinc-400"}`} />
                      <span>Store Room</span>
                    </div>
                  </Link>
                )}

                {showStoreRequests && (
                  <Link
                    href="/store-requests"
                    className={`flex items-center justify-between rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                      isActive("/store-requests")
                        ? "bg-zinc-100 text-zinc-900 font-semibold"
                        : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <Inbox className={`h-3.5 w-3.5 shrink-0 ${isActive("/store-requests") ? "text-zinc-900" : "text-zinc-400"}`} />
                      <span>Store Requests</span>
                    </div>
                  </Link>
                )}

                {showStockTransfer && (
                  <Link
                    href="/stock-transfer"
                    className={`flex items-center justify-between rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                      isActive("/stock-transfer")
                        ? "bg-zinc-100 text-zinc-900 font-semibold"
                        : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <Truck className={`h-3.5 w-3.5 shrink-0 ${isActive("/stock-transfer") ? "text-zinc-900" : "text-zinc-400"}`} />
                      <span>Stock Transfer</span>
                    </div>
                  </Link>
                )}
              </div>
            )}
          </div>
        )}

        {/* Discount Manager Accordion */}
        {showDiscounts && (
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setDiscountManagerOpen(!discountManagerOpen)}
              className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 font-medium cursor-pointer transition-all ${
                isDiscountManagerActive
                  ? "text-zinc-900 bg-zinc-50/70"
                  : "text-zinc-700 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Tag className={`h-4 w-4 shrink-0 ${isDiscountManagerActive ? "text-emerald-600" : "text-zinc-500"}`} />
                <span className="font-medium">Discount Manager</span>
              </div>
              <div className="flex items-center gap-1">
                {discountManagerOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
                )}
              </div>
            </button>

            {discountManagerOpen && (
              <div className="mt-1 ml-4 pl-2 border-l border-zinc-200/80 space-y-0.5">
                <Link
                  href="/discounts"
                  className={`flex items-center justify-between rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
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

                <Link
                  href="/discounts/order"
                  className={`flex items-center justify-between rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                    isActive("/discounts/order")
                      ? "bg-zinc-100 text-zinc-900 font-semibold"
                      : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <ShoppingCart className={`h-3.5 w-3.5 shrink-0 ${isActive("/discounts/order") ? "text-blue-700" : "text-zinc-400"}`} />
                    <span>Order Discounts</span>
                  </div>
                </Link>

                <Link
                  href="/discounts/product"
                  className={`flex items-center justify-between rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                    isActive("/discounts/product")
                      ? "bg-zinc-100 text-zinc-900 font-semibold"
                      : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Boxes className={`h-3.5 w-3.5 shrink-0 ${isActive("/discounts/product") ? "text-amber-700" : "text-zinc-400"}`} />
                    <span>Product Discounts</span>
                  </div>
                </Link>

                <Link
                  href="/discounts/customer"
                  className={`flex items-center justify-between rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                    isActive("/discounts/customer")
                      ? "bg-zinc-100 text-zinc-900 font-semibold"
                      : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Users className={`h-3.5 w-3.5 shrink-0 ${isActive("/discounts/customer") ? "text-purple-700" : "text-zinc-400"}`} />
                    <span>Customer Discounts</span>
                  </div>
                </Link>
              </div>
            )}
          </div>
        )}

        {/* Employee Manager Accordion */}
        {showEmployeeSection && (
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setEmployeeManagerOpen(!employeeManagerOpen)}
              className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 font-medium cursor-pointer transition-all ${
                isEmployeeManagerActive
                  ? "text-zinc-900 bg-zinc-50/70"
                  : "text-zinc-700 hover:bg-zinc-50 hover:text-zinc-900"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <UserCheck className={`h-4 w-4 shrink-0 ${isEmployeeManagerActive ? "text-emerald-600" : "text-zinc-500"}`} />
                <span className="font-medium">Employee Manager</span>
              </div>
              <div className="flex items-center gap-1">
                {employeeManagerOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
                )}
              </div>
            </button>

            {employeeManagerOpen && (
              <div className="mt-1 ml-4 pl-2 border-l border-zinc-200/80 space-y-0.5">
                {showEmployees && (
                  <Link
                    href="/employees"
                    className={`flex items-center justify-between rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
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
                )}

                {showIdCards && (
                  <Link
                    href="/employees/id-cards"
                    className={`flex items-center justify-between rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                      isActive("/employees/id-cards")
                        ? "bg-zinc-100 text-zinc-900 font-semibold"
                        : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <CreditCard className={`h-3.5 w-3.5 shrink-0 ${isActive("/employees/id-cards") ? "text-emerald-700" : "text-zinc-400"}`} />
                      <span>ID Cards</span>
                    </div>
                  </Link>
                )}

                {showAttendance && (
                  <Link
                    href="/employees/attendance"
                    className={`flex items-center justify-between rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                      isActive("/employees/attendance")
                        ? "bg-zinc-100 text-zinc-900 font-semibold"
                        : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <Calendar className={`h-3.5 w-3.5 shrink-0 ${isActive("/employees/attendance") ? "text-blue-700" : "text-zinc-400"}`} />
                      <span>Attendance</span>
                    </div>
                  </Link>
                )}

                {showScan && (
                  <Link
                    href="/employees/scan"
                    className={`flex items-center justify-between rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                      isActive("/employees/scan")
                        ? "bg-zinc-100 text-zinc-900 font-semibold"
                        : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <QrCode className={`h-3.5 w-3.5 shrink-0 ${isActive("/employees/scan") ? "text-emerald-700" : "text-zinc-400"}`} />
                      <span>Scan Attendance</span>
                    </div>
                  </Link>
                )}
              </div>
            )}
          </div>
        )}

        {/* Sales Manager Accordion */}
        {showSalesSection && (
          <>
            <div className="my-2 border-t border-zinc-200/80" />
            <div className="pt-0.5">
              <button
                type="button"
                onClick={() => setSalesManagerOpen(!salesManagerOpen)}
                className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 font-medium cursor-pointer transition-all ${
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

              {salesManagerOpen && (
                <div className="mt-1 pl-6 pr-1 space-y-0.5 border-l-2 border-zinc-100 ml-4 animate-fadeIn">
                  {showPos && (
                    <Link
                      href="/pos"
                      className={`flex items-center justify-between rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                        isActive("/pos")
                          ? "bg-zinc-100 text-zinc-900 font-semibold"
                          : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <ShoppingCart className={`h-3.5 w-3.5 shrink-0 ${isActive("/pos") ? "text-emerald-700" : "text-zinc-400"}`} />
                        <span>POS Terminal</span>
                      </div>
                    </Link>
                  )}

                  {showSales && (
                    <Link
                      href="/sales"
                      className={`flex items-center justify-between rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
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
                  )}

                  {showEmployeeSales && (
                    <Link
                      href="/sales/employee-sales"
                      className={`flex items-center justify-between rounded-md px-2 py-1.5 cursor-pointer transition-colors ${
                        isActive("/sales/employee-sales")
                          ? "bg-zinc-100 text-zinc-900 font-semibold"
                          : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <Award className={`h-3.5 w-3.5 shrink-0 ${isActive("/sales/employee-sales") ? "text-purple-700" : "text-zinc-400"}`} />
                        <span>Employee Sales</span>
                      </div>
                    </Link>
                  )}
                </div>
              )}
            </div>
          </>
        )}

        {/* Retail Operations & Locations */}
        {showOperationsSection && (
          <>
            <div className="my-2 border-t border-zinc-200/80" />
            <div className="space-y-0.5">
              {showStores && (
                <Link
                  href="/stores"
                  className={`flex items-center justify-between rounded-md px-2.5 py-1.5 font-medium cursor-pointer transition-colors ${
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
              )}

              {showWarehouses && (
                <Link
                  href="/warehouses"
                  className={`flex items-center justify-between rounded-md px-2.5 py-1.5 font-medium cursor-pointer transition-colors ${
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
              )}

              {showCustomers && (
                <Link
                  href="/customers"
                  className={`flex items-center gap-2.5 rounded-md px-2.5 py-1.5 font-medium cursor-pointer transition-colors ${
                    isActive("/customers")
                      ? "bg-zinc-100 text-zinc-900 font-semibold"
                      : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
                  }`}
                >
                  <Users className="h-4 w-4 text-zinc-500" />
                  <span>Customers</span>
                </Link>
              )}
            </div>
          </>
        )}

        {/* Insights & Logs */}
        {showInsightsSection && (
          <>
            <div className="my-2 border-t border-zinc-200/80" />
            <div className="space-y-0.5">
              {showAnalytics && (
                <Link
                  href="/analytics"
                  className={`flex items-center gap-2.5 rounded-md px-2.5 py-1.5 font-medium cursor-pointer transition-colors ${
                    isActive("/analytics")
                      ? "bg-zinc-100 text-zinc-900 font-semibold"
                      : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
                  }`}
                >
                  <BarChart3 className="h-4 w-4 text-zinc-500" />
                  <span>Analytics</span>
                </Link>
              )}

              {showLogs && (
                <Link
                  href="/logs"
                  className={`flex items-center gap-2.5 rounded-md px-2.5 py-1.5 font-medium cursor-pointer transition-colors ${
                    isActive("/logs")
                      ? "bg-zinc-100 text-zinc-900 font-semibold"
                      : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
                  }`}
                >
                  <FileText className="h-4 w-4 text-zinc-500" />
                  <span>Audit Logs</span>
                </Link>
              )}
            </div>
          </>
        )}
      </div>

      {/* Pinned Bottom Navigation: Staff (Admin-only) & Settings */}
      {(isAdmin || showSettings) && (
        <div className="border-t border-zinc-200 p-2 space-y-1 bg-zinc-50/50">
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
