import type { CustomerItem } from "@/components/CustomersView";
import type { DiscountItem } from "@/components/DiscountManagerView";
import { getStoreSettings } from "./storeSettings";

export interface PosCartItem {
  id: string; // unique item line id
  productId: string;
  variantId?: string;
  title: string;
  barcode: string;
  scannedBarcodes?: string[];
  shortcode?: string;
  sku?: string;
  brand?: string;
  size?: string;
  color?: string;
  design?: string;
  listPrice?: number;
  discountRupees?: number;
  categoryName?: string;
  price: number;
  quantity: number;
  discount: number;
  total: number;
  gstRate?: number;
  employeeDocId: string;
  employeeId: string; // 8-digit numeric ID
  employeeName: string;
  employeeRole?: string;
}

export interface PaymentSplit {
  cash: number;
  upi: number;
  card: number;
}

export interface DraftBill {
  id: string;
  createdAt: string;
  timestamp: number;
  customer: CustomerItem | null;
  items: PosCartItem[];
  subtotal: number;
  discountAmount: number;
  couponCode?: string;
  couponName?: string;
  exchangeId?: string;
  exchangeNo?: string;
  exchangeBillNo?: string;
  exchangeAmount?: number;
  taxAmount: number;
  totalAmount: number;
  notes?: string;
}

export interface SettledBill {
  id: string; // Firestore document ID
  billNo: string; // e.g. BILL-2026-0001
  date: string; // ISO date string or formatted date
  timestamp: number;
  customer: {
    id?: string;
    customerCode?: string;
    customerName: string;
    mobile: string;
    city?: string;
    address?: string;
    email?: string;
  } | null;
  items: PosCartItem[];
  itemCount: number;
  totalQuantity: number;
  subtotal: number;
  discountAmount: number;
  couponCode?: string;
  couponName?: string;
  exchangeId?: string;
  exchangeNo?: string;
  exchangeBillNo?: string;
  exchangeAmount?: number;
  taxAmount: number;
  totalAmount: number;
  paymentMethod: "cash" | "upi" | "card" | "split";
  paymentSplit?: PaymentSplit;
  status: "completed" | "cancelled" | "refunded";
  notes?: string;
  store: string;
  createdAt?: string;
}

// Generate sequential or timestamped Bill Number using saved Invoice Prefix
export function generateBillNumber(): string {
  const now = new Date();
  const year = now.getFullYear().toString().slice(-2);
  const month = (now.getMonth() + 1).toString().padStart(2, "0");
  const randomSuffix = Math.floor(1000 + Math.random() * 9000);
  const rawPrefix = getStoreSettings().invoice.invoicePrefix?.trim() || "MC-";
  const prefix = rawPrefix.endsWith("-") || rawPrefix.endsWith("/") ? rawPrefix : `${rawPrefix}-`;
  return `${prefix}${year}${month}-${randomSuffix}`;
}

// Format currency
export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(amount || 0);
}

// Deep sanitize any object or array to remove 'undefined' values before Firestore addDoc/setDoc/updateDoc
export function sanitizeForFirestore<T>(data: T): T {
  if (data === undefined) return null as any;
  if (data === null || typeof data !== "object") return data;
  if (Array.isArray(data)) {
    return data.map((item) => sanitizeForFirestore(item)) as any;
  }
  const cleaned: Record<string, any> = {};
  for (const [key, value] of Object.entries(data)) {
    if (value !== undefined) {
      cleaned[key] = sanitizeForFirestore(value);
    }
  }
  return cleaned as T;
}

