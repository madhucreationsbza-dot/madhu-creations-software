import type { CustomerItem } from "@/components/CustomersView";
import { allocateSingleDailyId, getTodayDDMMYYYY } from "./dailySequence";

export interface PosCartItem {
  id: string; // unique item line id
  lineType?: "sale" | "return" | "exchange";
  returnReason?: string;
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
  basePrice?: number;
  discountRupees?: number;
  discountable?: boolean;
  additionalDiscount?: number;
  manualAdditionalDiscount?: boolean;
  manualAdditionalDiscountMode?: "percent" | "rupees";
  manualAdditionalDiscountValue?: number;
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
  grossSubtotal?: number;
  discountAmount: number;
  customerDiscountAmount?: number;
  couponDiscountAmount?: number;
  additionalDiscountAmount?: number;
  additionalDiscountMode?: "percent" | "rupees";
  additionalDiscountValue?: number;
  customDiscountAmount?: number;
  couponCode?: string;
  couponName?: string;
  exchangeId?: string;
  exchangeNo?: string;
  exchangeBillNo?: string;
  exchangeAmount?: number;
  exchangeRefundAmount?: number;
  taxAmount: number;
  totalAmount: number;
  notes?: string;
}

export interface SettledBill {
  id: string; // Firestore document ID
  billNo: string; // e.g. BILL-2026-0001
  billType?: "sale" | "return" | "exchange";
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
  grossSubtotal?: number;
  discountAmount: number;
  customerDiscountAmount?: number;
  couponDiscountAmount?: number;
  additionalDiscountAmount?: number;
  additionalDiscountMode?: "percent" | "rupees";
  additionalDiscountValue?: number;
  customDiscountAmount?: number;
  returnDeductionAmount?: number;
  exchangeItemDeductionAmount?: number;
  reason?: string;
  couponCode?: string;
  couponName?: string;
  exchangeId?: string;
  exchangeNo?: string;
  exchangeBillNo?: string;
  exchangeAmount?: number;
  exchangeRefundAmount?: number;
  taxAmount: number;
  totalAmount: number;
  paymentMethod: "cash" | "upi" | "card" | "split";
  paymentSplit?: PaymentSplit;
  status: "completed" | "cancelled" | "refunded";
  notes?: string;
  store: string;
  createdAt?: string;
}

// Generate sequential daily Bill Number: DDMMYYYYserial (1..n per day, resets to 1 next day)
export async function generateDailyBillNumber(date?: Date): Promise<string> {
  return allocateSingleDailyId("bills", date);
}

// Synchronous fallback formatted as DDMMYYYYserial
export function generateBillNumber(): string {
  return `${getTodayDDMMYYYY()}1`;
}

// Format number cleanly for bills/receipts (omits unnecessary .00)
export function formatCleanNumber(amount: number): string {
  const n = Math.round((Number(amount) || 0) * 100) / 100;
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, "");
}

// Format currency (omits unnecessary .00)
export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount || 0);
}

// Deep sanitize any object or array to remove 'undefined' values before Firestore addDoc/setDoc/updateDoc
export function sanitizeForFirestore<T>(data: T): T {
  if (data === undefined) return null as unknown as T;
  if (data === null || typeof data !== "object") return data;
  if (Array.isArray(data)) {
    return data.map((item) => sanitizeForFirestore(item)) as unknown as T;
  }
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (value !== undefined) {
      cleaned[key] = sanitizeForFirestore(value);
    }
  }
  return cleaned as T;
}

