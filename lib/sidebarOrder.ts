export type TopLevelMenuId =
  | "dashboard"
  | "product_manager"
  | "barcode_generator"
  | "barcode_layouts"
  | "stock_manager"
  | "discount_manager"
  | "employee_manager"
  | "sales_manager"
  | "purchase_manager"
  | "return_exchange_manager"
  | "stores"
  | "warehouses"
  | "customers"
  | "analytics"
  | "logs";

export type AccordionGroupId =
  | "product_manager"
  | "stock_manager"
  | "discount_manager"
  | "employee_manager"
  | "sales_manager"
  | "purchase_manager"
  | "return_exchange_manager"
  | "analytics";

export interface SidebarOrderConfig {
  topLevel: TopLevelMenuId[];
  subItems: Record<AccordionGroupId, string[]>;
  updatedAt?: string;
}

export const DEFAULT_SIDEBAR_ORDER: SidebarOrderConfig = {
  topLevel: [
    "dashboard",
    "product_manager",
    "barcode_generator",
    "barcode_layouts",
    "stock_manager",
    "discount_manager",
    "employee_manager",
    "sales_manager",
    "purchase_manager",
    "return_exchange_manager",
    "stores",
    "warehouses",
    "customers",
    "analytics",
    "logs",
  ],
  subItems: {
    product_manager: ["products", "categories", "brands", "variants"],
    stock_manager: ["inventory", "store_room", "store_requests", "stock_transfer"],
    discount_manager: [
      "discounts_all",
      "discounts_order",
      "discounts_product",
      "discounts_customer",
    ],
    employee_manager: [
      "employees",
      "employee_id_cards",
      "employee_attendance",
      "employee_scan",
    ],
    sales_manager: ["pos", "sales", "employee_sales"],
    purchase_manager: ["purchases", "purchase_analytics", "suppliers"],
    return_exchange_manager: ["returns", "exchanges", "return_exchange_report"],
    analytics: ["analytics_products", "analytics_categories", "analytics_sales"],
  },
};

export const SIDEBAR_ORDER_STORAGE_KEY = "madhu_creations_sidebar_order_v1";

function mergeOrderedIds<T extends string>(saved: unknown, defaults: readonly T[]): T[] {
  if (!Array.isArray(saved)) return [...defaults];
  const validSet = new Set<string>(defaults);
  const result: T[] = [];

  for (const item of saved) {
    if (typeof item === "string" && validSet.has(item) && !result.includes(item as T)) {
      result.push(item as T);
    }
  }
  for (let i = 0; i < defaults.length; i++) {
    const def = defaults[i];
    if (!result.includes(def)) {
      const prevDef = i > 0 ? defaults[i - 1] : null;
      const prevIdx = prevDef ? result.indexOf(prevDef) : -1;
      if (prevIdx !== -1) {
        result.splice(prevIdx + 1, 0, def);
      } else {
        result.push(def);
      }
    }
  }
  return result;
}

export function normalizeSidebarOrder(raw?: Partial<SidebarOrderConfig> | null): SidebarOrderConfig {
  if (!raw) {
    return {
      topLevel: [...DEFAULT_SIDEBAR_ORDER.topLevel],
      subItems: {
        product_manager: [...DEFAULT_SIDEBAR_ORDER.subItems.product_manager],
        stock_manager: [...DEFAULT_SIDEBAR_ORDER.subItems.stock_manager],
        discount_manager: [...DEFAULT_SIDEBAR_ORDER.subItems.discount_manager],
        employee_manager: [...DEFAULT_SIDEBAR_ORDER.subItems.employee_manager],
        sales_manager: [...DEFAULT_SIDEBAR_ORDER.subItems.sales_manager],
        purchase_manager: [...DEFAULT_SIDEBAR_ORDER.subItems.purchase_manager],
        return_exchange_manager: [...DEFAULT_SIDEBAR_ORDER.subItems.return_exchange_manager],
        analytics: [...DEFAULT_SIDEBAR_ORDER.subItems.analytics],
      },
    };
  }

  return {
    topLevel: mergeOrderedIds(raw.topLevel, DEFAULT_SIDEBAR_ORDER.topLevel),
    subItems: {
      product_manager: mergeOrderedIds(
        raw.subItems?.product_manager,
        DEFAULT_SIDEBAR_ORDER.subItems.product_manager
      ),
      stock_manager: mergeOrderedIds(
        raw.subItems?.stock_manager,
        DEFAULT_SIDEBAR_ORDER.subItems.stock_manager
      ),
      discount_manager: mergeOrderedIds(
        raw.subItems?.discount_manager,
        DEFAULT_SIDEBAR_ORDER.subItems.discount_manager
      ),
      employee_manager: mergeOrderedIds(
        raw.subItems?.employee_manager,
        DEFAULT_SIDEBAR_ORDER.subItems.employee_manager
      ),
      sales_manager: mergeOrderedIds(
        raw.subItems?.sales_manager,
        DEFAULT_SIDEBAR_ORDER.subItems.sales_manager
      ),
      purchase_manager: mergeOrderedIds(
        raw.subItems?.purchase_manager,
        DEFAULT_SIDEBAR_ORDER.subItems.purchase_manager
      ),
      return_exchange_manager: mergeOrderedIds(
        raw.subItems?.return_exchange_manager,
        DEFAULT_SIDEBAR_ORDER.subItems.return_exchange_manager
      ),
      analytics: mergeOrderedIds(
        raw.subItems?.analytics,
        DEFAULT_SIDEBAR_ORDER.subItems.analytics
      ),
    },
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : undefined,
  };
}

export function loadSidebarOrderFromCache(): SidebarOrderConfig {
  if (typeof window === "undefined") return normalizeSidebarOrder();
  try {
    const raw = localStorage.getItem(SIDEBAR_ORDER_STORAGE_KEY);
    if (!raw) return normalizeSidebarOrder();
    return normalizeSidebarOrder(JSON.parse(raw) as Partial<SidebarOrderConfig>);
  } catch {
    return normalizeSidebarOrder();
  }
}

export function saveSidebarOrderToCache(config: SidebarOrderConfig) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(SIDEBAR_ORDER_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage errors
  }
}
