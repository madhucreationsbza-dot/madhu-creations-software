export type UserRole = "admin" | "staff";
export type PageAccessLevel = "view" | "edit";
export type PagePermissionsMap = Record<string, PageAccessLevel>;

export interface SoftwarePageDef {
  key: string;
  label: string;
  group: string;
  description: string;
}

export const SOFTWARE_PAGES: SoftwarePageDef[] = [
  { key: "/dashboard", label: "Dashboard", group: "Overview", description: "System overview and quick links" },
  { key: "/pos", label: "POS Terminal", group: "Sales & Billing", description: "Barcode billing, cart, and bill settlement" },
  { key: "/sales", label: "Sales & Invoices", group: "Sales & Billing", description: "Sales ledger, A4 invoices, and thermal receipts" },
  { key: "/sales/employee-sales", label: "Employee Sales", group: "Sales & Billing", description: "Staff-wise sales attribution" },
  { key: "/returns", label: "Returns", group: "Return & Exchange Manager", description: "Search bills, record customer returns & restore stock" },
  { key: "/exchanges", label: "Exchanges", group: "Return & Exchange Manager", description: "Process exchanges, restore stock & issue POS exchange credits" },
  { key: "/products", label: "Products", group: "Product Manager", description: "Product catalog (Edit also allows Add Product)" },
  { key: "/products/barcode", label: "Barcode Generator", group: "Product Manager", description: "Search products and print custom barcode stickers" },
  { key: "/categories", label: "Categories", group: "Product Manager", description: "Product categories and tax groups" },
  { key: "/brands", label: "Brands", group: "Product Manager", description: "Product brands and manufacturer directory" },
  { key: "/variants", label: "Variants", group: "Product Manager", description: "Sizes, colors, and variant attributes" },
  { key: "/purchases", label: "Purchases", group: "Purchase Manager", description: "Excel-style purchase entry, offline save, stock & product sync" },
  { key: "/purchases/analytics", label: "Purchase Analytics", group: "Purchase Manager", description: "Monthly purchase spend, supplier totals & third-party commissions" },
  { key: "/suppliers", label: "Suppliers", group: "Purchase Manager", description: "Supplier directory, third-party flag & commission settings" },
  { key: "/inventory", label: "Inventory Stock", group: "Stock Manager", description: "Multi-location inventory matrix" },
  { key: "/store-room", label: "Store Room", group: "Stock Manager", description: "Store room and shelf locations" },
  { key: "/store-requests", label: "Store Requests", group: "Stock Manager", description: "Store replenishment requests" },
  { key: "/stock-transfer", label: "Stock Transfer", group: "Stock Manager", description: "Warehouse-to-store transfers" },
  { key: "/discounts", label: "Discounts & Coupons", group: "Discount Manager", description: "Order, product, and customer discounts" },
  { key: "/employees", label: "Employees", group: "Employee Manager", description: "Employee directory and advances" },
  { key: "/employees/id-cards", label: "Employee ID Cards", group: "Employee Manager", description: "Printable QR ID cards" },
  { key: "/employees/attendance", label: "Attendance", group: "Employee Manager", description: "Daily staff attendance records" },
  { key: "/employees/scan", label: "Scan Attendance", group: "Employee Manager", description: "QR attendance scanner" },
  { key: "/stores", label: "Stores", group: "Operations", description: "Retail outlet locations" },
  { key: "/warehouses", label: "Warehouses", group: "Operations", description: "Warehouse locations" },
  { key: "/customers", label: "Customers", group: "Operations", description: "Customer directory and khata profiles" },
  { key: "/analytics", label: "Analytics", group: "Insights", description: "Sales and business analytics" },
  { key: "/logs", label: "Audit Logs", group: "Insights", description: "System activity logs" },
  { key: "/settings", label: "Settings", group: "Configuration", description: "Business profile, thermal printer, and invoice setup" },
];

export function normalizePathname(pathname: string): string {
  if (!pathname) return "/";
  if (pathname.length > 1 && pathname.endsWith("/")) {
    return pathname.slice(0, -1);
  }
  return pathname;
}

export function resolvePageKeyForPath(pathname: string): {
  key: string;
  requiresEdit: boolean;
  adminOnly?: boolean;
} | null {
  const path = normalizePathname(pathname);

  if (path === "/staff" || path.startsWith("/staff/")) {
    return { key: "/staff", requiresEdit: true, adminOnly: true };
  }

  if (path === "/" || path === "/dashboard" || path.startsWith("/dashboard/")) {
    return { key: "/dashboard", requiresEdit: false };
  }

  if (path === "/products/add") {
    return { key: "/products", requiresEdit: true };
  }
  if (path === "/products/barcode" || path.startsWith("/products/barcode/")) {
    return { key: "/products/barcode", requiresEdit: false };
  }
  if (path === "/products" || path.startsWith("/products/")) {
    return { key: "/products", requiresEdit: false };
  }

  if (path === "/orders" || path.startsWith("/orders/")) {
    return { key: "/sales", requiresEdit: false };
  }
  if (path === "/sales/employee-sales" || path.startsWith("/sales/employee-sales/")) {
    return { key: "/sales/employee-sales", requiresEdit: false };
  }
  if (path === "/sales" || path.startsWith("/sales/")) {
    return { key: "/sales", requiresEdit: false };
  }

  if (path === "/employees/id-cards" || path.startsWith("/employees/id-cards/")) {
    return { key: "/employees/id-cards", requiresEdit: false };
  }
  if (path === "/employees/attendance" || path.startsWith("/employees/attendance/")) {
    return { key: "/employees/attendance", requiresEdit: false };
  }
  if (path === "/employees/scan" || path.startsWith("/employees/scan/")) {
    return { key: "/employees/scan", requiresEdit: false };
  }
  if (path === "/employees" || path.startsWith("/employees/")) {
    return { key: "/employees", requiresEdit: false };
  }

  // Exact or prefix match for remaining canonical pages
  const sorted = [...SOFTWARE_PAGES].sort((a, b) => b.key.length - a.key.length);
  for (const page of sorted) {
    if (path === page.key || path.startsWith(`${page.key}/`)) {
      return { key: page.key, requiresEdit: false };
    }
  }

  return null;
}

export function getRouteAccessLevel(
  role: UserRole,
  permissions: PagePermissionsMap,
  pathname: string
): "edit" | "view" | "none" {
  if (role === "admin") return "edit";

  const norm = normalizePathname(pathname);
  if (norm === "/profile" || norm.startsWith("/profile/")) {
    return "view";
  }

  const resolved = resolvePageKeyForPath(pathname);
  if (!resolved) return "none";
  if (resolved.adminOnly) return "none";

  const level =
    permissions[resolved.key] ??
    (resolved.key === "/products/barcode" ? permissions["/products"] : undefined);
  if (!level) return "none";
  if (resolved.requiresEdit && level !== "edit") return "none";
  return level;
}

export function canAccessRoute(
  role: UserRole,
  permissions: PagePermissionsMap,
  pathname: string
): boolean {
  return getRouteAccessLevel(role, permissions, pathname) !== "none";
}

export function getDefaultLandingRoute(
  role: UserRole,
  permissions: PagePermissionsMap
): string {
  if (role === "admin") return "/dashboard";

  // Prefer dashboard or POS first if permitted, otherwise first permitted page
  if (permissions["/dashboard"]) return "/dashboard";
  if (permissions["/pos"]) return "/pos";

  for (const page of SOFTWARE_PAGES) {
    if (permissions[page.key]) {
      return page.key;
    }
  }

  return "/unauthorized";
}

export function normalizeMobileNumber(mobile: string): string {
  const digits = mobile.replace(/\D/g, "");
  if (digits.length > 10 && digits.startsWith("91")) {
    return digits.slice(-10);
  }
  return digits;
}
