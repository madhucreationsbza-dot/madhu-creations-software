"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { 
  collection, 
  getDocs, 
  getDoc,
  addDoc, 
  setDoc,
  doc, 
  updateDoc, 
  writeBatch,
  arrayUnion,
  query, 
  where, 
  orderBy, 
  limit, 
  serverTimestamp 
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import Toast, { type ToastMessage } from "@/components/Toast";
import type { CustomerItem } from "@/components/CustomersView";
import CustomerFormModal from "@/components/CustomerFormModal";
import { useAuth } from "@/components/AuthContext";
import type { DiscountItem } from "@/components/DiscountManagerView";
import type { EmployeeItem } from "@/components/EmployeesView";
import type { ProductItem } from "@/components/ProductsView";
import {
  getBarcodeDocId,
  releaseReservedBarcodes,
  reserveBarcodesInPos,
  type BarcodeIndexEntry,
} from "@/lib/barcodeIndex";
import type { PurchaseEntryRecord } from "@/components/PurchasesView";
import { 
  PosCartItem, 
  DraftBill, 
  SettledBill, 
  PaymentSplit, 
  generateDailyBillNumber, 
  formatCleanNumber,
  formatCurrency,
  sanitizeForFirestore
} from "@/lib/salesTypes";
import { printThermalReceipt } from "@/lib/printReceipt";
import { isHardwarePrinterConnected } from "@/lib/thermalPrinter";
import {
  getStoreSettings,
  loadStoreSettingsFromFirestore,
  subscribeStoreSettings,
  type PosSettings,
} from "@/lib/storeSettings";
import SearchableDropdown from "@/components/SearchableDropdown";
import {
  EXCHANGE_REASONS,
  RETURN_REASONS,
  lookupBarcodeForReturnExchange,
  processPosReturnOrExchangeBill,
  type ExchangeRecord,
} from "@/lib/returnsExchanges";
import { Html5Qrcode, Html5QrcodeSupportedFormats } from "html5-qrcode";
import { 
  Scan, 
  Barcode, 
  Search, 
  Plus, 
  Minus, 
  Trash2, 
  User, 
  UserPlus, 
  CreditCard, 
  Banknote, 
  Smartphone, 
  Split, 
  Tag, 
  FileText, 
  Printer,
  RotateCcw,
  CheckCircle2,
  Clock,
  X,
  AlertCircle,
  ShoppingCart,
  Receipt,
  Save,
  ArrowLeftRight,
  BadgePercent, 
  Check, 
  Camera,
  Calendar,
  Lock,
  Mail,
  Phone,
  ShieldCheck,
  Volume2,
  FolderOpen,
  Keyboard
} from "lucide-react";

function getTodayLocalIso(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function getDateObjFromBillDate(billDate: string): Date {
  if (!billDate || billDate === getTodayLocalIso()) {
    return new Date();
  }
  const parts = billDate.split("-").map(Number);
  if (parts.length === 3 && parts.every((n) => !Number.isNaN(n))) {
    return new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
  }
  return new Date();
}

function redistributeAdditionalDiscount(
  items: PosCartItem[],
  additionalDiscTotalRaw: number
): PosCartItem[] {
  if (items.length === 0) return items;

  const normalized = items.map((item) => {
    const lineType = item.lineType || "sale";
    const isReturnOrExchange = lineType === "return" || lineType === "exchange";
    const isManualRow = Boolean(item.manualAdditionalDiscount);
    const qty = Math.max(1, Number(item.quantity) || 1);
    const baseRate = Math.abs(
      typeof item.basePrice === "number" ? item.basePrice : Number(item.price) || 0
    );
    const originalMrp =
      typeof item.listPrice === "number" && item.listPrice > baseRate
        ? item.listPrice
        : baseRate;
    const isDisc = !isReturnOrExchange && !isManualRow && Boolean(item.discountable);
    return { item, isReturnOrExchange, isManualRow, qty, baseRate, originalMrp, isDisc };
  });

  const maxDiscountable = normalized.reduce(
    (acc, row) => (row.isDisc ? acc + row.baseRate * row.qty : acc),
    0
  );
  const targetDisc = Math.max(0, Math.min(Number(additionalDiscTotalRaw) || 0, maxDiscountable));

  if (targetDisc <= 0 || maxDiscountable <= 0) {
    return normalized.map(({ item, isReturnOrExchange, isManualRow, qty, baseRate, originalMrp }) => {
      if (isReturnOrExchange) {
        const preservedAdd = Math.max(0, Number(item.additionalDiscount) || 0);
        return {
          ...item,
          basePrice: baseRate,
          listPrice: originalMrp,
          price: baseRate,
          discount: 0,
          discountable: false,
          additionalDiscount: preservedAdd,
          total: -Math.max(0, Number((baseRate * qty - preservedAdd).toFixed(2))),
        };
      }
      if (isManualRow) {
        const preservedAdd = Math.min(baseRate * qty, Math.max(0, Number(item.additionalDiscount) || 0));
        return {
          ...item,
          basePrice: baseRate,
          listPrice: originalMrp,
          price: baseRate,
          discount: 0,
          additionalDiscount: preservedAdd,
          manualAdditionalDiscount: true,
          ...(item.manualAdditionalDiscountMode
            ? { manualAdditionalDiscountMode: item.manualAdditionalDiscountMode }
            : {}),
          ...(typeof item.manualAdditionalDiscountValue === "number"
            ? { manualAdditionalDiscountValue: item.manualAdditionalDiscountValue }
            : {}),
          total: Math.max(0, Number((baseRate * qty - preservedAdd).toFixed(2))),
        };
      }
      return {
        ...item,
        basePrice: baseRate,
        listPrice: originalMrp,
        price: baseRate,
        discount: 0,
        additionalDiscount: 0,
        manualAdditionalDiscount: false,
        manualAdditionalDiscountMode: undefined,
        manualAdditionalDiscountValue: undefined,
        total: Number((baseRate * qty).toFixed(2)),
      };
    });
  }

  // Distribute equal per-unit discount ONLY across discountable sale units that don't have product-level Add. Dis
  const shares = new Array<number>(normalized.length).fill(0);
  let remainingDisc = targetDisc;
  let activeIndices = normalized
    .map((_, idx) => idx)
    .filter((idx) => normalized[idx].isDisc && normalized[idx].baseRate > 0);

  while (remainingDisc > 0.0001 && activeIndices.length > 0) {
    const remainingUnits = activeIndices.reduce((acc, idx) => acc + normalized[idx].qty, 0);
    if (remainingUnits <= 0) break;
    const perUnit = remainingDisc / remainingUnits;
    const nextActive: number[] = [];
    let cappedThisRound = false;

    for (const idx of activeIndices) {
      const capPerUnit = normalized[idx].baseRate - shares[idx];
      if (capPerUnit <= perUnit + 0.00001) {
        shares[idx] = normalized[idx].baseRate;
        remainingDisc -= capPerUnit * normalized[idx].qty;
        cappedThisRound = true;
      } else {
        nextActive.push(idx);
      }
    }

    if (!cappedThisRound) {
      for (const idx of activeIndices) {
        shares[idx] += perUnit;
      }
      remainingDisc = 0;
      break;
    }
    activeIndices = nextActive;
  }

  let distributedSum = 0;
  const lineAddDiscounts = normalized.map(({ qty, isDisc }, idx) => {
    if (!isDisc) return 0;
    const exactLineDisc = Number((shares[idx] * qty).toFixed(2));
    distributedSum += exactLineDisc;
    return exactLineDisc;
  });

  const residual = Number((targetDisc - distributedSum).toFixed(2));
  if (Math.abs(residual) >= 0.01) {
    for (let i = normalized.length - 1; i >= 0; i--) {
      if (
        normalized[i].isDisc &&
        lineAddDiscounts[i] + residual >= 0 &&
        lineAddDiscounts[i] + residual <= normalized[i].baseRate * normalized[i].qty
      ) {
        lineAddDiscounts[i] = Number((lineAddDiscounts[i] + residual).toFixed(2));
        break;
      }
    }
  }

  return normalized.map(({ item, isReturnOrExchange, isManualRow, qty, baseRate, originalMrp }, idx) => {
    if (isReturnOrExchange) {
      const preservedAdd = Math.max(0, Number(item.additionalDiscount) || 0);
      return {
        ...item,
        basePrice: baseRate,
        listPrice: originalMrp,
        price: baseRate,
        discount: 0,
        discountable: false,
        additionalDiscount: preservedAdd,
        total: -Math.max(0, Number((baseRate * qty - preservedAdd).toFixed(2))),
      };
    }
    if (isManualRow) {
      const preservedAdd = Math.min(baseRate * qty, Math.max(0, Number(item.additionalDiscount) || 0));
      return {
        ...item,
        basePrice: baseRate,
        listPrice: originalMrp,
        price: baseRate,
        discount: 0,
        additionalDiscount: preservedAdd,
        manualAdditionalDiscount: true,
        total: Math.max(0, Number((baseRate * qty - preservedAdd).toFixed(2))),
      };
    }
    const lineAddDisc = lineAddDiscounts[idx];
    const lineTotal = Math.max(0, Number((baseRate * qty - lineAddDisc).toFixed(2)));
    return {
      ...item,
      basePrice: baseRate,
      listPrice: originalMrp,
      price: baseRate,
      discount: 0,
      additionalDiscount: lineAddDisc,
      manualAdditionalDiscount: false,
      manualAdditionalDiscountMode: undefined,
      manualAdditionalDiscountValue: undefined,
      total: lineTotal,
    };
  });
}

function applyAdditionalDiscount(
  items: PosCartItem[],
  mode: "percent" | "rupees",
  rawValue: number,
  maxTotalBillCap: number | null = null
): PosCartItem[] {
  if (items.length === 0) return items;

  const manualSaleDiscSum = items.reduce((acc, item) => {
    const lineType = item.lineType || "sale";
    if (lineType === "return" || lineType === "exchange" || !item.manualAdditionalDiscount) {
      return acc;
    }
    return acc + Math.max(0, Number(item.additionalDiscount) || 0);
  }, 0);
  const remainingBulkCap =
    maxTotalBillCap !== null ? Math.max(0, maxTotalBillCap - manualSaleDiscSum) : null;

  if (mode === "rupees") {
    const cappedRupees =
      remainingBulkCap !== null ? Math.min(Math.max(0, rawValue), remainingBulkCap) : rawValue;
    return redistributeAdditionalDiscount(items, cappedRupees);
  }
  const pct = Math.max(0, Math.min(100, Number(rawValue) || 0));
  if (remainingBulkCap !== null && pct > 0) {
    const rawPctDiscSum = items.reduce((acc, item) => {
      const lineType = item.lineType || "sale";
      if (
        lineType === "return" ||
        lineType === "exchange" ||
        !item.discountable ||
        item.manualAdditionalDiscount
      ) {
        return acc;
      }
      const qty = Math.max(1, Number(item.quantity) || 1);
      const baseRate = Math.abs(
        typeof item.basePrice === "number" ? item.basePrice : Number(item.price) || 0
      );
      return acc + (baseRate * qty * pct) / 100;
    }, 0);
    if (rawPctDiscSum > remainingBulkCap + 0.001) {
      return redistributeAdditionalDiscount(items, remainingBulkCap);
    }
  }
  return items.map((item) => {
    const lineType = item.lineType || "sale";
    const isReturnOrExchange = lineType === "return" || lineType === "exchange";
    const qty = Math.max(1, Number(item.quantity) || 1);
    const baseRate = Math.abs(
      typeof item.basePrice === "number" ? item.basePrice : Number(item.price) || 0
    );
    const originalMrp =
      typeof item.listPrice === "number" && item.listPrice > baseRate
        ? item.listPrice
        : baseRate;

    if (isReturnOrExchange) {
      const preservedAdd = Math.max(0, Number(item.additionalDiscount) || 0);
      return {
        ...item,
        basePrice: baseRate,
        listPrice: originalMrp,
        price: baseRate,
        discount: 0,
        discountable: false,
        additionalDiscount: preservedAdd,
        total: -Math.max(0, Number((baseRate * qty - preservedAdd).toFixed(2))),
      };
    }

    if (item.manualAdditionalDiscount) {
      const preservedAdd = Math.min(baseRate * qty, Math.max(0, Number(item.additionalDiscount) || 0));
      return {
        ...item,
        basePrice: baseRate,
        listPrice: originalMrp,
        price: baseRate,
        discount: 0,
        additionalDiscount: preservedAdd,
        manualAdditionalDiscount: true,
        total: Math.max(0, Number((baseRate * qty - preservedAdd).toFixed(2))),
      };
    }

    const lineAddDisc =
      item.discountable && pct > 0
        ? Number(((baseRate * qty * pct) / 100).toFixed(2))
        : 0;
    const lineTotal = Math.max(0, Number((baseRate * qty - lineAddDisc).toFixed(2)));
    return {
      ...item,
      basePrice: baseRate,
      listPrice: originalMrp,
      price: baseRate,
      discount: 0,
      additionalDiscount: lineAddDisc,
      manualAdditionalDiscount: false,
      manualAdditionalDiscountMode: undefined,
      manualAdditionalDiscountValue: undefined,
      total: lineTotal,
    };
  });
}

export default function PosBillingView() {
  const router = useRouter();
  const { isAdmin, canEdit } = useAuth();
  const isEditable = canEdit("/pos");
  const [posLimits, setPosLimits] = useState<PosSettings>(() => getStoreSettings().pos);
  const staffMaxDiscPct =
    !isAdmin && typeof posLimits.staffMaxDiscountPercent === "number"
      ? posLimits.staffMaxDiscountPercent
      : null;
  const staffMaxDiscAmt =
    !isAdmin && typeof posLimits.staffMaxDiscountAmount === "number"
      ? posLimits.staffMaxDiscountAmount
      : null;
  // Master data states
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [customers, setCustomers] = useState<CustomerItem[]>([]);
  const [employees, setEmployees] = useState<EmployeeItem[]>([]);
  const [coupons, setCoupons] = useState<DiscountItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  // Cart & Bill states
  const [cartItems, setCartItems] = useState<PosCartItem[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerItem | null>(null);
  const [appliedCoupon, setAppliedCoupon] = useState<DiscountItem | null>(null);
  const [appliedExchange, setAppliedExchange] = useState<ExchangeRecord | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<"cash" | "upi" | "card" | "split">("cash");
  const [splitPayment, setSplitPayment] = useState<PaymentSplit>({ cash: 0, upi: 0, card: 0 });
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const [billNotes, setBillNotes] = useState<string>("");
  const [billDate, setBillDate] = useState<string>(() => getTodayLocalIso());
  const [verifiedOtpDate, setVerifiedOtpDate] = useState<string | null>(null);
  const [defaultEmployeeDocId, setDefaultEmployeeDocId] = useState<string>("");
  const [amountReceivedInput, setAmountReceivedInput] = useState<string>("");
  const [additionalDiscountType, setAdditionalDiscountType] = useState<"percent" | "rupees">("percent");
  const [additionalDiscountInput, setAdditionalDiscountInput] = useState<string>("");
  const [showReturnExchangeBar, setShowReturnExchangeBar] = useState<boolean>(false);
  const [scanEntryMode, setScanEntryMode] = useState<"return" | "exchange">("return");
  const [returnReason, setReturnReason] = useState<string>(RETURN_REASONS[0]);
  const [customerPhoneInput, setCustomerPhoneInput] = useState<string>("");

  // Admin Email OTP modal state for staff back-dated / future-dated billing
  const [otpModalTargetDate, setOtpModalTargetDate] = useState<string | null>(null);
  const [otpCodeInput, setOtpCodeInput] = useState<string>("");
  const [otpMaskedEmail, setOtpMaskedEmail] = useState<string>("");
  const [otpSending, setOtpSending] = useState<boolean>(false);
  const [otpVerifying, setOtpVerifying] = useState<boolean>(false);
  const [otpError, setOtpError] = useState<string>("");
  const [otpSent, setOtpSent] = useState<boolean>(false);

  // Barcode / manual product input & mobile camera scanner
  const [barcodeInput, setBarcodeInput] = useState<string>("");
  const [scanningBarcode, setScanningBarcode] = useState<boolean>(false);
  const [cameraScannerOpen, setCameraScannerOpen] = useState<boolean>(false);
  const [cameraError, setCameraError] = useState<string>("");
  const [lastCameraScan, setLastCameraScan] = useState<string>("");
  const [productSearchQuery, setProductSearchQuery] = useState<string>("");
  const [showProductDropdown, setShowProductDropdown] = useState<boolean>(false);
  const [productHighlightIdx, setProductHighlightIdx] = useState<number>(0);
  const [customerHighlightIdx, setCustomerHighlightIdx] = useState<number>(0);
  const [selectedCartRowIndex, setSelectedCartRowIndex] = useState<number>(0);
  const [showShortcutsModal, setShowShortcutsModal] = useState<boolean>(false);
  const barcodeInputRef = useRef<HTMLInputElement>(null);
  const productSearchInputRef = useRef<HTMLInputElement>(null);
  const customerSearchInputRef = useRef<HTMLInputElement>(null);
  const billDateInputRef = useRef<HTMLInputElement>(null);
  const phoneInputRef = useRef<HTMLInputElement>(null);
  const paymentModeSelectRef = useRef<HTMLSelectElement>(null);
  const reasonSelectRef = useRef<HTMLSelectElement>(null);
  const additionalDiscountInputRef = useRef<HTMLInputElement>(null);
  const amountReceivedInputRef = useRef<HTMLInputElement>(null);
  const billNotesRef = useRef<HTMLTextAreaElement>(null);
  const pendingAmountQtyRef = useRef<HTMLInputElement>(null);
  const shortcutHandlersRef = useRef<{
    handleSettle: () => void;
    handleDraft: () => void;
    handleOpenExchange: () => void;
    handleApplyFirstExchange: () => void;
    handleClear: () => void;
    handlePaymentMode: (nextMode: "cash" | "upi" | "card" | "split") => void;
    handleToggleReturnExchangeBar: () => void;
    handleSetReturnMode: (nextType: "return" | "exchange") => void;
    handleFocusReasonDropdown: () => void;
    handleAddDiscModeAndFocus: (mode: "percent" | "rupees") => void;
    handleAutoFillSplitDiff: () => void;
    handleRowStaffOpen: () => void;
    handleRowQtyDelta: (delta: number) => void;
    handleRowDelete: () => void;
  }>({
    handleSettle: () => {},
    handleDraft: () => {},
    handleOpenExchange: () => {},
    handleApplyFirstExchange: () => {},
    handleClear: () => {},
    handlePaymentMode: () => {},
    handleToggleReturnExchangeBar: () => {},
    handleSetReturnMode: () => {},
    handleFocusReasonDropdown: () => {},
    handleAddDiscModeAndFocus: () => {},
    handleAutoFillSplitDiff: () => {},
    handleRowStaffOpen: () => {},
    handleRowQtyDelta: () => {},
    handleRowDelete: () => {},
  });
  const purchasesCacheRef = useRef<PurchaseEntryRecord[]>([]);
  const barcodeMapRef = useRef<Map<string, Partial<PurchaseEntryRecord>>>(new Map());
  const usedBarcodesRef = useRef<Map<string, string>>(new Map());
  const cartItemsRef = useRef<PosCartItem[]>([]);
  const html5QrCodeRef = useRef<Html5Qrcode | null>(null);
  const lastCameraDecodeRef = useRef<{ code: string; time: number }>({ code: "", time: 0 });
  const audioCtxRef = useRef<AudioContext | null>(null);

  // Modal: Enter Amount after selecting product from search
  const [pendingAmountProduct, setPendingAmountProduct] = useState<ProductItem | null>(null);
  const [pendingAmountValue, setPendingAmountValue] = useState<string>("");
  const [pendingAmountQty, setPendingAmountQty] = useState<string>("1");

  // Modal: Apply selected employee to all line items?
  const [pendingApplyAllEmployee, setPendingApplyAllEmployee] = useState<{
    employee: EmployeeItem;
    sourceLineId: string;
  } | null>(null);

  // Modals & Offcanvas
  const [showAddCustomerModal, setShowAddCustomerModal] = useState<boolean>(false);
  const [showCouponModal, setShowCouponModal] = useState<boolean>(false);
  const [showExchangeModal, setShowExchangeModal] = useState<boolean>(false);
  const [exchangeSearchQuery, setExchangeSearchQuery] = useState<string>("");
  const [availableExchanges, setAvailableExchanges] = useState<ExchangeRecord[]>([]);
  const [customerExchangeLookup, setCustomerExchangeLookup] = useState<{
    key: string;
    list: ExchangeRecord[];
  }>({ key: "", list: [] });
  const [exchangesLoading, setExchangesLoading] = useState<boolean>(false);
  const [showDraftsDrawer, setShowDraftsDrawer] = useState<boolean>(false);
  const [inspectingCoupon, setInspectingCoupon] = useState<DiscountItem | null>(null);

  // Draft bills stored in localStorage
  const [draftedBills, setDraftedBills] = useState<DraftBill[]>([]);

  // Toast
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Customer search & modal state
  const [customerSearchQuery, setCustomerSearchQuery] = useState<string>("");
  const [showCustomerDropdown, setShowCustomerDropdown] = useState<boolean>(false);
  const [settlingBill, setSettlingBill] = useState<boolean>(false);

  useEffect(() => {
    const unsub = subscribeStoreSettings((s) => setPosLimits(s.pos));
    void loadStoreSettingsFromFirestore(true);
    return () => unsub();
  }, []);

  // Load drafts from localStorage
  const loadDraftsFromStorage = () => {
    try {
      const saved = localStorage.getItem("srk_pos_drafted_bills");
      if (saved) {
        setDraftedBills(JSON.parse(saved));
      }
    } catch (e) {
      console.warn("Could not load drafts from storage:", e);
    }
  };

  const saveDraftsToStorage = (drafts: DraftBill[]) => {
    try {
      localStorage.setItem("srk_pos_drafted_bills", JSON.stringify(drafts));
      setDraftedBills(drafts);
    } catch (e) {
      console.warn("Could not save drafts to storage:", e);
    }
  };

  // Fetch initial master data from Firestore
  useEffect(() => {
    const fetchData = async () => {
      setLoading(true);
      try {
        // 1. Products (support both name and title fields)
        const prodSnap = await getDocs(query(collection(db, "products"), limit(500)));
        const prodList: ProductItem[] = prodSnap.docs
          .map((d) => {
            const raw = d.data();
            const displayName = String(raw.name || raw.title || "Untitled Product");
            return {
              ...raw,
              id: d.id,
              name: displayName,
              title: displayName,
              discountable: Boolean(raw.discountable),
            } as ProductItem;
          })
          .sort((a, b) => (a.name || a.title).localeCompare(b.name || b.title));
        setProducts(prodList);

        // 1B. Recent Purchases cache & used barcodes ledger for instant scan validation
        try {
          const [purSnap, usedSnap] = await Promise.all([
            getDocs(
              query(collection(db, "purchases"), orderBy("createdAt", "desc"), limit(300))
            ),
            getDocs(query(collection(db, "used_barcodes"), limit(1000))),
          ]);
          const cachedPurchases = purSnap.docs.map(
            (d) => ({ id: d.id, ...d.data() } as PurchaseEntryRecord)
          );
          purchasesCacheRef.current = cachedPurchases;
          const nextBcMap = new Map<string, Partial<PurchaseEntryRecord>>();
          for (const pur of cachedPurchases) {
            if (!Array.isArray(pur.barcodes)) continue;
            for (const rawBc of pur.barcodes) {
              const key = String(rawBc || "").trim().toLowerCase();
              if (key) nextBcMap.set(key, pur);
            }
          }
          barcodeMapRef.current = nextBcMap;
          const nextUsed = new Map<string, string>();
          usedSnap.forEach((d) => {
            const rawUsed = d.data();
            const bc = String(rawUsed.barcode || d.id).trim().toLowerCase();
            if (bc) nextUsed.set(bc, String(rawUsed.billNo || ""));
          });
          usedBarcodesRef.current = nextUsed;
        } catch {
          // Fallback live query handles lookup on scan
        }

        // 2. Customers
        const custSnap = await getDocs(query(collection(db, "customers"), orderBy("customerName", "asc"), limit(100)));
        const custList: CustomerItem[] = custSnap.docs.map((d) => ({ id: d.id, ...d.data() } as CustomerItem));
        setCustomers(custList);

        // 3. Employees
        const empSnap = await getDocs(query(collection(db, "employees"), orderBy("name", "asc")));
        const empList: EmployeeItem[] = empSnap.docs.map((d) => ({ id: d.id, ...d.data() } as EmployeeItem));
        setEmployees(empList);

        // 4. Active Discounts / Coupons
        const discSnap = await getDocs(query(collection(db, "discounts"), where("status", "==", "active"), limit(50)));
        const discList: DiscountItem[] = discSnap.docs.map((d) => ({ id: d.id, ...d.data() } as DiscountItem));
        setCoupons(discList);

        // Load local drafts
        loadDraftsFromStorage();
      } catch (err) {
        console.error("Error loading POS master data:", err);
        setToast({ type: "error", message: "Failed to load master catalog data." });
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, []);

  const activeEntryMode: "sale" | "return" | "exchange" = showReturnExchangeBar
    ? scanEntryMode
    : "sale";

  const activeExchangeCustId = selectedCustomer?.id || "";
  const activeExchangeRawMob = (selectedCustomer?.mobile || customerPhoneInput || "").trim();
  const activeExchangeDigits = activeExchangeRawMob.replace(/[^0-9]/g, "");
  const activeExchangeTail10 =
    activeExchangeDigits.length >= 10 ? activeExchangeDigits.slice(-10) : "";
  const activeExchangeLookupKey =
    activeExchangeCustId || activeExchangeTail10
      ? `${activeExchangeCustId}::${activeExchangeTail10}`
      : "";
  const customerAvailableExchanges =
    activeExchangeLookupKey && customerExchangeLookup.key === activeExchangeLookupKey
      ? customerExchangeLookup.list
      : [];

  // Automatically check and expose available exchange credits whenever a customer or 10-digit mobile is selected in Sale mode
  useEffect(() => {
    if (!activeExchangeLookupKey) return;

    let cancelled = false;
    getDocs(query(collection(db, "exchanges"), where("status", "==", "available"), limit(150)))
      .then((snap) => {
        if (cancelled) return;
        const matches = snap.docs
          .map((d) => ({ ...(d.data() as ExchangeRecord), id: d.id }))
          .filter((ex) => {
            if (activeExchangeCustId && ex.customerId && ex.customerId === activeExchangeCustId) {
              return true;
            }
            if (activeExchangeTail10 && ex.customerMobile) {
              const exDigits = ex.customerMobile.replace(/[^0-9]/g, "");
              if (exDigits.slice(-10) === activeExchangeTail10) return true;
            }
            return false;
          })
          .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
        setCustomerExchangeLookup({ key: activeExchangeLookupKey, list: matches });
      })
      .catch(() => {
        if (!cancelled) {
          setCustomerExchangeLookup({ key: activeExchangeLookupKey, list: [] });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeExchangeLookupKey, activeExchangeCustId, activeExchangeTail10]);

  // Keep latest cart snapshot accessible inside async camera callbacks
  useEffect(() => {
    cartItemsRef.current = cartItems;
  }, [cartItems]);

  // Keep barcode input focused for physical USB barcode scanners on desktop when no modal/search/camera is active
  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      window.innerWidth >= 1024 &&
      !cameraScannerOpen &&
      !showAddCustomerModal &&
      !showCouponModal &&
      !showExchangeModal &&
      !showDraftsDrawer &&
      !pendingAmountProduct &&
      !pendingApplyAllEmployee &&
      !otpModalTargetDate &&
      !showProductDropdown &&
      !showCustomerDropdown
    ) {
      barcodeInputRef.current?.focus();
    }
  }, [
    cameraScannerOpen,
    showAddCustomerModal,
    showCouponModal,
    showExchangeModal,
    showDraftsDrawer,
    pendingAmountProduct,
    pendingApplyAllEmployee,
    otpModalTargetDate,
    showProductDropdown,
    showCustomerDropdown,
    cartItems.length,
    showReturnExchangeBar,
    scanEntryMode,
  ]);

  // Unlock shared Web Audio context on user tap so camera scans reliably play sound on mobile
  const unlockScanAudio = () => {
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtxRef.current || audioCtxRef.current.state === "closed") {
        audioCtxRef.current = new Ctx();
      }
      if (audioCtxRef.current.state === "suspended") {
        void audioCtxRef.current.resume();
      }
    } catch {
      // Audio playback not available
    }
  };

  const playScanBeep = (tone: "success" | "error" = "success") => {
    try {
      unlockScanAudio();
      const ctx = audioCtxRef.current;
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      if (tone === "success") {
        osc.type = "sine";
        osc.frequency.setValueAtTime(1600, now);
        osc.frequency.exponentialRampToValueAtTime(2100, now + 0.08);
        gain.gain.setValueAtTime(0.32, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.14);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.15);
      } else {
        osc.type = "triangle";
        osc.frequency.setValueAtTime(340, now);
        osc.frequency.setValueAtTime(260, now + 0.09);
        gain.gain.setValueAtTime(0.28, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.2);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.21);
      }
    } catch {
      // Audio blocked or unsupported
    }
  };

  // Check whether a specific unique barcode has already been scanned into the bill
  const isBarcodeAlreadyInCart = (rawCode: string): boolean => {
    const codeLower = rawCode.trim().toLowerCase();
    if (!codeLower) return false;
    return cartItemsRef.current.some((item) => {
      if (
        Array.isArray(item.scannedBarcodes) &&
        item.scannedBarcodes.some((bc) => bc.trim().toLowerCase() === codeLower)
      ) {
        return true;
      }
      if (
        item.barcode &&
        item.barcode.trim().toLowerCase() === codeLower &&
        item.barcode.trim().toUpperCase() !== (item.shortcode || "").trim().toUpperCase()
      ) {
        return true;
      }
      return false;
    });
  };

  // Resolve whether a product permits Additional Discount
  const resolveProductDiscountable = (productId?: string, explicitFlag?: boolean): boolean => {
    if (typeof explicitFlag === "boolean") return explicitFlag;
    if (productId) {
      const matched = products.find((p) => p.id === productId);
      if (matched) return Boolean(matched.discountable);
    }
    return false;
  };

  // Add item from scanned Purchase barcode (groups by same Short Code if variant, or same Product if no Short Code)
  // Add item from scanned Purchase barcode (groups by same Short Code if variant, or same Product if no Short Code, and separates sale vs return/exchange lines)
  const addPurchaseRecordToCart = (
    pur: Partial<PurchaseEntryRecord> & {
      discountable?: boolean;
      initialAdditionalDiscount?: number;
    },
    scannedCode: string,
    trackUniqueBarcode = true,
    entryType: "sale" | "return" | "exchange" = activeEntryMode
  ) => {
    const isReturnOrExchange = entryType === "return" || entryType === "exchange";
    const reserveForSale = entryType === "sale";
    const itemTitle = String(pur.productName || "Untitled Product");
    const salePrice = Math.abs(Number(pur.salePrice) || Number(pur.listPrice) || 0);
    const initAddDisc = isReturnOrExchange
      ? Math.min(salePrice, Math.max(0, Number(pur.initialAdditionalDiscount) || 0))
      : 0;
    const cleanScanned = scannedCode.trim();
    const scannedLower = cleanScanned.toLowerCase();
    const normProductId = String(pur.productId || "");
    const normShortcode = String(pur.shortcode || "").trim().toUpperCase();
    const isDiscountableItem = isReturnOrExchange
      ? false
      : resolveProductDiscountable(normProductId, pur.discountable);
    const entryReason = isReturnOrExchange ? returnReason : "";

    if (trackUniqueBarcode && isBarcodeAlreadyInCart(cleanScanned)) {
      playScanBeep("error");
      setToast({
        type: "error",
        message: `Duplicate barcode (${cleanScanned}) is already scanned — each barcode can only be scanned once!`,
      });
      setBarcodeInput("");
      return;
    }

    const matchesExistingLine = (item: PosCartItem) => {
      if ((item.lineType || "sale") !== entryType) return false;
      if (isReturnOrExchange && (item.returnReason || "") !== entryReason) return false;
      const itemShortcode = (item.shortcode || "").trim().toUpperCase();
      const baseItemPrice = Math.abs(
        typeof item.basePrice === "number" ? item.basePrice : Number(item.price)
      );
      const samePrice = Math.abs(baseItemPrice - salePrice) < 0.001;
      if (!samePrice) return false;
      if (isReturnOrExchange) {
        const itemQty = Math.max(1, Number(item.quantity) || 1);
        const itemAddPerUnit = Math.max(0, Number(item.additionalDiscount) || 0) / itemQty;
        if (Math.abs(itemAddPerUnit - initAddDisc) > 0.01) return false;
      }
      if (normShortcode) {
        return itemShortcode === normShortcode;
      }
      if (itemShortcode) return false;
      if (normProductId) {
        return item.productId === normProductId;
      }
      return item.title.trim().toLowerCase() === itemTitle.trim().toLowerCase();
    };

    const alreadyInCart = cartItemsRef.current.some(matchesExistingLine);
    const defaultEmp = defaultEmployeeDocId
      ? employees.find((emp) => emp.id === defaultEmployeeDocId)
      : undefined;
    const addDiscNum = Math.max(0, Number(additionalDiscountInput) || 0);

    setCartItems((prev) => {
      const existingIndex = prev.findIndex(matchesExistingLine);

      if (existingIndex > -1) {
        const updated = [...prev];
        const existing = updated[existingIndex];
        const prevCodes = Array.isArray(existing.scannedBarcodes)
          ? existing.scannedBarcodes
          : existing.barcode
            ? [existing.barcode]
            : [];
        if (
          trackUniqueBarcode &&
          prevCodes.some((bc) => bc.trim().toLowerCase() === scannedLower)
        ) {
          return prev;
        }
        const newQty = existing.quantity + 1;
        const unitBase = Math.abs(
          typeof existing.basePrice === "number" ? existing.basePrice : existing.price
        );
        const existingAddDisc = Math.max(0, Number(existing.additionalDiscount) || 0);
        const nextAddDisc = isReturnOrExchange
          ? Number(Math.min(newQty * unitBase, existingAddDisc + initAddDisc).toFixed(2))
          : existingAddDisc;
        updated[existingIndex] = {
          ...existing,
          scannedBarcodes: trackUniqueBarcode ? [...prevCodes, cleanScanned] : prevCodes,
          quantity: newQty,
          additionalDiscount: nextAddDisc,
          total: isReturnOrExchange
            ? -Math.max(0, Number((newQty * unitBase - nextAddDisc).toFixed(2)))
            : Math.max(0, Number((newQty * unitBase - existingAddDisc).toFixed(2))),
        };
        const nextUpdated = updated.map((row) => row);
        if (addDiscNum > 0) {
          const effVal =
            additionalDiscountType === "percent" && staffMaxDiscPct !== null
              ? Math.min(addDiscNum, staffMaxDiscPct)
              : addDiscNum;
          return applyAdditionalDiscount(nextUpdated, additionalDiscountType, effVal, staffMaxDiscAmt);
        }
        return nextUpdated;
      }

      const newItem: PosCartItem = {
        id: `item_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        lineType: entryType,
        returnReason: entryReason || undefined,
        productId: normProductId,
        variantId: "",
        title: itemTitle,
        barcode: cleanScanned,
        scannedBarcodes: trackUniqueBarcode ? [cleanScanned] : [],
        shortcode: normShortcode,
        sku: String(pur.productSku || ""),
        brand: String(pur.brand || ""),
        size: String(pur.size || ""),
        color: String(pur.color || ""),
        design: String(pur.design || ""),
        listPrice: Number(pur.listPrice) || salePrice,
        basePrice: salePrice,
        discountRupees: Number(pur.discountRupees) || 0,
        discountable: isDiscountableItem,
        additionalDiscount: initAddDisc,
        categoryName: String(pur.categoryName || "General"),
        price: salePrice,
        quantity: 1,
        discount: 0,
        total: isReturnOrExchange
          ? -Math.max(0, Number((salePrice - initAddDisc).toFixed(2)))
          : salePrice,
        gstRate: 5,
        employeeDocId: defaultEmp?.id || "",
        employeeId: defaultEmp?.employeeId || (defaultEmp ? "00000000" : ""),
        employeeName: defaultEmp?.name || "",
        employeeRole: defaultEmp?.role || "",
      };
      const nextList = [newItem, ...prev];
      if (addDiscNum > 0) {
        const effVal =
          additionalDiscountType === "percent" && staffMaxDiscPct !== null
            ? Math.min(addDiscNum, staffMaxDiscPct)
            : addDiscNum;
        return applyAdditionalDiscount(nextList, additionalDiscountType, effVal, staffMaxDiscAmt);
      }
      return nextList;
    });

    if (reserveForSale && trackUniqueBarcode && cleanScanned) {
      void reserveBarcodesInPos(db, [
        {
          barcode: cleanScanned,
          productId: normProductId,
          productTitle: itemTitle,
          shortcode: normShortcode,
        },
      ]).catch(() => {});
    }

    playScanBeep("success");
    setLastCameraScan(`${itemTitle} (${cleanScanned})`);
    const modeTag =
      entryType === "return"
        ? "Return less: "
        : entryType === "exchange"
          ? "Exchange less: "
          : "";
    setToast({
      type: "success",
      message: alreadyInCart
        ? `${modeTag}Increased qty for ${normShortcode ? `${itemTitle} [${normShortcode}]` : itemTitle} (${cleanScanned})`
        : `${modeTag}Added ${itemTitle}${normShortcode ? ` [${normShortcode}]` : ""} (${cleanScanned})${entryType === "sale" && !defaultEmp ? " — select Staff required" : ""}`,
    });
    setBarcodeInput("");
  };

  // Add product to cart with explicit entered amount (groups by shortcode if present, else productId without shortcode)
  const handleAddProductWithAmount = (
    product: ProductItem,
    unitPrice: number,
    qty = 1,
    scannedUniqueBarcode?: string,
    explicitEntryType?: "sale" | "return" | "exchange"
  ) => {
    const entryType = explicitEntryType ?? activeEntryMode;
    const isReturnOrExchange = entryType === "return" || entryType === "exchange";
    const displayName = product.name || product.title || "Untitled Product";
    const safePrice = Math.abs(Number(unitPrice) || 0);
    const safeQty = Math.max(1, Math.floor(qty));
    const cleanScanned = scannedUniqueBarcode?.trim() || "";
    const targetBarcode = cleanScanned || product.barcode || "";
    const normShortcode = (product.shortcode || "").trim().toUpperCase();
    const isDiscountableItem = isReturnOrExchange ? false : Boolean(product.discountable);
    const entryReason = isReturnOrExchange ? returnReason : "";

    if (cleanScanned && isBarcodeAlreadyInCart(cleanScanned)) {
      playScanBeep("error");
      setToast({
        type: "error",
        message: `Duplicate barcode (${cleanScanned}) is already selected — not acceptable!`,
      });
      setBarcodeInput("");
      return;
    }

    const defaultEmp = defaultEmployeeDocId
      ? employees.find((emp) => emp.id === defaultEmployeeDocId)
      : undefined;
    const addDiscNum = Math.max(0, Number(additionalDiscountInput) || 0);

    setCartItems((prev) => {
      const existingIndex = prev.findIndex((item) => {
        if ((item.lineType || "sale") !== entryType) return false;
        if (isReturnOrExchange && (item.returnReason || "") !== entryReason) return false;
        const itemShortcode = (item.shortcode || "").trim().toUpperCase();
        const baseItemPrice = Math.abs(
          typeof item.basePrice === "number" ? item.basePrice : Number(item.price)
        );
        const samePrice = Math.abs(baseItemPrice - safePrice) < 0.001;
        if (!samePrice) return false;
        if (normShortcode) {
          return itemShortcode === normShortcode;
        }
        if (itemShortcode) return false;
        if (product.id) {
          return item.productId === product.id;
        }
        return item.title.trim().toLowerCase() === displayName.trim().toLowerCase();
      });

      if (existingIndex > -1) {
        const updated = [...prev];
        const existing = updated[existingIndex];
        const prevCodes = Array.isArray(existing.scannedBarcodes)
          ? existing.scannedBarcodes
          : existing.barcode
            ? [existing.barcode]
            : [];
        if (
          cleanScanned &&
          prevCodes.some((bc) => bc.trim().toLowerCase() === cleanScanned.toLowerCase())
        ) {
          return prev;
        }
        const newQty = existing.quantity + safeQty;
        const unitBase = Math.abs(
          typeof existing.basePrice === "number" ? existing.basePrice : existing.price
        );
        const existingAddDisc = isReturnOrExchange
          ? 0
          : Math.max(0, Number(existing.additionalDiscount) || 0);
        updated[existingIndex] = {
          ...existing,
          scannedBarcodes: cleanScanned ? [...prevCodes, cleanScanned] : prevCodes,
          quantity: newQty,
          total: isReturnOrExchange
            ? -Number((newQty * unitBase).toFixed(2))
            : Math.max(0, Number((newQty * unitBase - existingAddDisc).toFixed(2))),
        };
        return addDiscNum > 0
          ? applyAdditionalDiscount(
              updated,
              additionalDiscountType,
              additionalDiscountType === "percent" && staffMaxDiscPct !== null
                ? Math.min(addDiscNum, staffMaxDiscPct)
                : addDiscNum,
              staffMaxDiscAmt
            )
          : updated;
      }

      const newItem: PosCartItem = {
        id: `item_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        lineType: entryType,
        returnReason: entryReason || undefined,
        productId: product.id,
        variantId: "",
        title: displayName,
        barcode: targetBarcode,
        scannedBarcodes: cleanScanned ? [cleanScanned] : [],
        shortcode: normShortcode,
        sku: product.sku || "",
        listPrice: Number(product.listPrice) || safePrice,
        basePrice: safePrice,
        discountable: isDiscountableItem,
        additionalDiscount: 0,
        categoryName: product.categoryName || "General",
        price: safePrice,
        quantity: safeQty,
        discount: 0,
        total: isReturnOrExchange
          ? -Number((safePrice * safeQty).toFixed(2))
          : Number((safePrice * safeQty).toFixed(2)),
        gstRate: product.gstRate || 5,
        employeeDocId: defaultEmp?.id || "",
        employeeId: defaultEmp?.employeeId || (defaultEmp ? "00000000" : ""),
        employeeName: defaultEmp?.name || "",
        employeeRole: defaultEmp?.role || "",
      };
      const nextList = [newItem, ...prev];
      return addDiscNum > 0
        ? applyAdditionalDiscount(
            nextList,
            additionalDiscountType,
            additionalDiscountType === "percent" && staffMaxDiscPct !== null
              ? Math.min(addDiscNum, staffMaxDiscPct)
              : addDiscNum,
            staffMaxDiscAmt
          )
        : nextList;
    });

    if (entryType === "sale" && cleanScanned) {
      void reserveBarcodesInPos(db, [
        {
          barcode: cleanScanned,
          productId: product.id,
          productTitle: displayName,
          shortcode: normShortcode,
        },
      ]).catch(() => {});
    }

    playScanBeep("success");
    setLastCameraScan(displayName);
    const modeTag =
      entryType === "return"
        ? "Return less: "
        : entryType === "exchange"
          ? "Exchange less: "
          : "";
    setToast({
      type: "success",
      message: `${modeTag}Added ${displayName} at ${isReturnOrExchange ? "-" : ""}₹${safePrice.toFixed(2)}${entryType === "sale" && !defaultEmp ? " — select Staff required" : ""}`,
    });
    setBarcodeInput("");
    setProductSearchQuery("");
    setShowProductDropdown(false);
    setPendingAmountProduct(null);
  };

  const openAmountPromptForProduct = (product: ProductItem) => {
    setPendingAmountProduct(product);
    setPendingAmountValue(
      product.salePrice && product.salePrice > 0
        ? String(product.salePrice)
        : product.listPrice && product.listPrice > 0
          ? String(product.listPrice)
          : ""
    );
    setPendingAmountQty("1");
    setShowProductDropdown(false);
  };

  // Scan or input barcode handler:
  // 1) Reject duplicate in-cart barcode & check live used_barcodes ledger (never reuse settled barcodes)
  // 2) Look up unique barcode in purchases (cache -> Firestore array-contains)
  // 3) Fallback: check legacy products catalog by barcode / SKU
  const processBarcodeCode = async (rawCode: string) => {
    const code = rawCode.trim();
    if (!code || scanningBarcode) return;

    const codeLower = code.toLowerCase();

    // Reject duplicate barcode scans immediately in current cart
    if (isBarcodeAlreadyInCart(code)) {
      playScanBeep("error");
      setToast({
        type: "error",
        message: `Duplicate barcode (${code}) is already scanned in this bill!`,
      });
      setBarcodeInput("");
      return;
    }

    // Live lookup in Firestore
    setScanningBarcode(true);
    try {
      // Return or Exchange inline scan mode: look up sold/purchase/product barcode directly without blocking on used_barcodes
      if (activeEntryMode !== "sale") {
        const lookup = await lookupBarcodeForReturnExchange(code);
        if (lookup) {
          if (!selectedCustomer) {
            if (lookup.customerId || lookup.customerMobile) {
              const matchedCust = customers.find(
                (c) =>
                  (lookup.customerId && c.id === lookup.customerId) ||
                  (lookup.customerMobile && c.mobile === lookup.customerMobile)
              );
              if (matchedCust) {
                setSelectedCustomer(matchedCust);
                setCustomerPhoneInput(matchedCust.mobile || "");
              } else if (lookup.customerMobile) {
                setCustomerPhoneInput(lookup.customerMobile);
              }
            }
          }

          addPurchaseRecordToCart(
            {
              id: lookup.purchaseId || "",
              purchaseNo: lookup.purchaseNo || "",
              shortcode: lookup.shortcode || "",
              hasVariant: lookup.hasVariant,
              productId: lookup.productId,
              productSku: lookup.productSku,
              productName: lookup.productName,
              brand: lookup.brand,
              size: lookup.size,
              color: lookup.color,
              design: lookup.design,
              listPrice: lookup.listPrice,
              salePrice: lookup.saleRate ?? lookup.salePrice,
              initialAdditionalDiscount: lookup.additionalDiscountPerUnit ?? 0,
              discountable: false,
            },
            code,
            lookup.source === "purchase",
            activeEntryMode
          );
          return;
        }

        const matchedCatalogReturn = products.find(
          (p) =>
            p.barcode?.toLowerCase() === codeLower ||
            p.sku?.toLowerCase() === codeLower
        );
        if (matchedCatalogReturn) {
          if ((matchedCatalogReturn.salePrice || matchedCatalogReturn.listPrice || 0) > 0) {
            handleAddProductWithAmount(
              matchedCatalogReturn,
              matchedCatalogReturn.salePrice || matchedCatalogReturn.listPrice || 0,
              1,
              undefined,
              activeEntryMode
            );
          } else {
            playScanBeep("success");
            setBarcodeInput("");
            openAmountPromptForProduct(matchedCatalogReturn);
          }
          return;
        }

        playScanBeep("error");
        setToast({
          type: "error",
          message: `No sold or catalog product found for barcode "${code}".`,
        });
        setBarcodeInput("");
        return;
      }

      const safeDocId = getBarcodeDocId(code);
      const cachedInMap = barcodeMapRef.current.get(codeLower);

      const [usedSnap, reservedSnap, indexSnap] = await Promise.all([
        getDoc(doc(db, "used_barcodes", safeDocId)),
        getDoc(doc(db, "reserved_barcodes", safeDocId)),
        cachedInMap ? Promise.resolve(null) : getDoc(doc(db, "barcode_index", safeDocId)),
      ]);

      if (usedSnap.exists()) {
        const usedData = usedSnap.data();
        const priorBill = String(usedData.billNo || "");
        usedBarcodesRef.current.set(codeLower, priorBill);
        playScanBeep("error");
        setToast({
          type: "error",
          message: `Barcode (${code}) is already SOLD${priorBill ? ` in Bill ${priorBill}` : ""} — never usable again!`,
        });
        setBarcodeInput("");
        return;
      }
      if (reservedSnap.exists()) {
        playScanBeep("error");
        setToast({
          type: "error",
          message: `Barcode (${code}) is currently RESERVED in POS — remove it from active POS before rescanning!`,
        });
        setBarcodeInput("");
        return;
      }
      // Ensure stale memory cache is cleared if barcode was released via Return/Exchange
      usedBarcodesRef.current.delete(codeLower);

      // Helper to resolve product discountable even if product is outside initial cached 500
      const fetchDiscountableFlag = async (prodId?: string): Promise<boolean> => {
        if (!prodId) return false;
        const localMatch = products.find((p) => p.id === prodId);
        if (localMatch) return Boolean(localMatch.discountable);
        try {
          const snap = await getDoc(doc(db, "products", prodId));
          if (snap.exists()) return Boolean(snap.data()?.discountable);
        } catch {
          // Ignore fallback failure
        }
        return false;
      };

      // 1. O(1) in-memory map hit (zero array scan)
      if (cachedInMap) {
        const isDisc = await fetchDiscountableFlag(cachedInMap.productId);
        addPurchaseRecordToCart({ ...cachedInMap, discountable: isDisc }, code, true, "sale");
        return;
      }

      // 2. O(1) direct Firestore barcode_index hit (~300B doc)
      if (indexSnap && indexSnap.exists()) {
        const idx = indexSnap.data() as BarcodeIndexEntry;
        const isDisc = await fetchDiscountableFlag(idx.productId);
        const indexedPur: Partial<PurchaseEntryRecord> & { discountable?: boolean } = {
          id: idx.purchaseId,
          purchaseNo: idx.purchaseNo,
          hasVariant: idx.hasVariant,
          shortcode: idx.shortcode || "",
          productId: idx.productId,
          productSku: idx.productSku,
          productName: idx.productName,
          categoryId: idx.categoryId,
          categoryName: idx.categoryName,
          brand: idx.brand,
          size: idx.size,
          color: idx.color,
          design: idx.design,
          listPrice: idx.listPrice,
          discountRupees: idx.discountRupees,
          salePrice: idx.salePrice,
          discountable: isDisc,
        };
        barcodeMapRef.current.set(codeLower, indexedPur);
        addPurchaseRecordToCart(indexedPur, code, true, "sale");
        return;
      }

      // 3. Fallback: live array-contains query for legacy purchases created before barcode_index
      const bcSnap = await getDocs(
        query(
          collection(db, "purchases"),
          where("barcodes", "array-contains", code),
          limit(1)
        )
      );
      if (!bcSnap.empty) {
        const pur = {
          id: bcSnap.docs[0].id,
          ...bcSnap.docs[0].data(),
        } as PurchaseEntryRecord & { usedBarcodes?: string[] };
        const isDisc = await fetchDiscountableFlag(pur.productId);
        purchasesCacheRef.current = [pur, ...purchasesCacheRef.current];
        if (Array.isArray(pur.barcodes)) {
          for (const rawBc of pur.barcodes) {
            const key = String(rawBc || "").trim().toLowerCase();
            if (key) barcodeMapRef.current.set(key, pur);
          }
        }
        // Self-heal direct O(1) index entry non-blocking
        void setDoc(doc(db, "barcode_index", safeDocId), {
          barcode: code,
          purchaseId: pur.id,
          purchaseNo: pur.purchaseNo || "",
          hasVariant: Boolean(pur.hasVariant),
          shortcode: pur.shortcode || "",
          productId: pur.productId || "",
          productSku: pur.productSku || "",
          productName: pur.productName || "Untitled Product",
          categoryId: pur.categoryId || "",
          categoryName: pur.categoryName || "",
          brand: pur.brand || "",
          size: pur.size || "",
          color: pur.color || "",
          design: pur.design || "",
          listPrice: Number(pur.listPrice) || 0,
          discountRupees: Number(pur.discountRupees) || 0,
          salePrice: Number(pur.salePrice) || 0,
          createdAt: pur.createdAt || new Date().toISOString(),
        }).catch(() => {});
        addPurchaseRecordToCart({ ...pur, discountable: isDisc }, code, true, "sale");
        return;
      }

      // 3. Fallback: check products catalog by barcode / SKU (non-unique catalog item)
      const matchedProduct = products.find(
        (p) =>
          p.barcode?.toLowerCase() === codeLower ||
          p.sku?.toLowerCase() === codeLower
      );
      if (matchedProduct) {
        if ((matchedProduct.salePrice || matchedProduct.listPrice || 0) > 0) {
          handleAddProductWithAmount(
            matchedProduct,
            matchedProduct.salePrice || matchedProduct.listPrice || 0,
            1
          );
        } else {
          playScanBeep("success");
          setBarcodeInput("");
          openAmountPromptForProduct(matchedProduct);
        }
        return;
      }

      playScanBeep("error");
      setToast({
        type: "error",
        message: `No purchase barcode or product found matching "${code}".`,
      });
      setBarcodeInput("");
    } catch (err) {
      console.error("Barcode scan lookup error:", err);
      playScanBeep("error");
      setToast({ type: "error", message: "Failed to lookup scanned barcode." });
    } finally {
      setScanningBarcode(false);
    }
  };

  const focusRowAddDisc = (rowIdx: number) => {
    if (cartItems.length === 0) return;
    const clamped = Math.max(0, Math.min(rowIdx, cartItems.length - 1));
    setSelectedCartRowIndex(clamped);
    requestAnimationFrame(() => {
      const el = document.getElementById(`pos-row-add-disc-${clamped}`) as HTMLInputElement | null;
      if (el) {
        el.focus();
        el.select();
      }
    });
  };

  const focusRowQty = (rowIdx: number) => {
    if (cartItems.length === 0) return;
    const clamped = Math.max(0, Math.min(rowIdx, cartItems.length - 1));
    setSelectedCartRowIndex(clamped);
    requestAnimationFrame(() => {
      const el = document.getElementById(`pos-row-qty-${clamped}`) as HTMLInputElement | null;
      if (el) {
        el.focus();
        el.select();
      }
    });
  };

  const handleBarcodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!barcodeInput.trim()) {
      if (cartItems.length > 0) {
        focusRowAddDisc(0);
      }
      return;
    }
    await processBarcodeCode(barcodeInput);
  };

  const processBarcodeRef = useRef(processBarcodeCode);
  useEffect(() => {
    processBarcodeRef.current = processBarcodeCode;
  });

  // Start / stop live mobile camera barcode scanner when cameraScannerOpen toggles
  useEffect(() => {
    if (!cameraScannerOpen) {
      const existing = html5QrCodeRef.current;
      if (existing) {
        if (existing.isScanning) {
          existing
            .stop()
            .then(() => existing.clear())
            .catch(() => {});
        }
        html5QrCodeRef.current = null;
      }
      return;
    }

    let cancelled = false;

    const timer = window.setTimeout(async () => {
      if (cancelled) return;
      try {
        const scanner = new Html5Qrcode("pos-mobile-barcode-reader", {
          formatsToSupport: [
            Html5QrcodeSupportedFormats.CODE_128,
            Html5QrcodeSupportedFormats.CODE_39,
            Html5QrcodeSupportedFormats.CODE_93,
            Html5QrcodeSupportedFormats.EAN_13,
            Html5QrcodeSupportedFormats.EAN_8,
            Html5QrcodeSupportedFormats.UPC_A,
            Html5QrcodeSupportedFormats.UPC_E,
            Html5QrcodeSupportedFormats.ITF,
            Html5QrcodeSupportedFormats.CODABAR,
            Html5QrcodeSupportedFormats.QR_CODE,
          ],
          useBarCodeDetectorIfSupported: true,
          verbose: false,
        });
        html5QrCodeRef.current = scanner;

        await scanner.start(
          { facingMode: "environment" },
          {
            fps: 12,
            qrbox: (viewfinderWidth: number, viewfinderHeight: number) => ({
              width: Math.min(viewfinderWidth, Math.max(160, Math.floor(viewfinderWidth * 0.9))),
              height: Math.min(viewfinderHeight, Math.max(60, Math.min(136, Math.floor(viewfinderHeight * 0.75)))),
            }),
            videoConstraints: {
              facingMode: "environment",
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
          },
          (decodedText) => {
            const cleanCode = decodedText.trim();
            if (!cleanCode) return;
            const now = Date.now();
            if (
              lastCameraDecodeRef.current.code === cleanCode &&
              now - lastCameraDecodeRef.current.time < 2200
            ) {
              return;
            }
            lastCameraDecodeRef.current = { code: cleanCode, time: now };
            void processBarcodeRef.current(cleanCode);
          },
          () => {
            // Empty frame
          }
        );
      } catch (err: unknown) {
        if (cancelled) return;
        const msg =
          err instanceof Error ? err.message : "Could not access camera";
        setCameraError(
          `${msg}. Grant camera permission or use the manual barcode box below.`
        );
      }
    }, 80);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      const scanner = html5QrCodeRef.current;
      if (scanner) {
        if (scanner.isScanning) {
          scanner
            .stop()
            .then(() => scanner.clear())
            .catch(() => {});
        }
        html5QrCodeRef.current = null;
      }
    };
  }, [cameraScannerOpen]);

  // Collect tracked unique barcodes from sale cart items only (never reserve return/exchange lines)
  const collectBarcodesFromItems = (itemsList: PosCartItem[]): string[] => {
    const out: string[] = [];
    for (const item of itemsList) {
      if (item.lineType === "return" || item.lineType === "exchange") continue;
      if (Array.isArray(item.scannedBarcodes) && item.scannedBarcodes.length > 0) {
        out.push(...item.scannedBarcodes);
      } else if (
        item.barcode &&
        item.barcode.trim().toUpperCase() !== (item.shortcode || "").trim().toUpperCase()
      ) {
        out.push(item.barcode.trim());
      }
    }
    return out;
  };

  // Toggle inline Return / Exchange item entry bar above items list
  const toggleReturnExchangeBar = () => {
    if (showReturnExchangeBar) {
      setShowReturnExchangeBar(false);
    } else {
      setShowReturnExchangeBar(true);
      setReturnReason(scanEntryMode === "exchange" ? EXCHANGE_REASONS[0] : RETURN_REASONS[0]);
    }
    barcodeInputRef.current?.focus();
  };

  const handleSelectReturnOrExchangeEntryType = (nextType: "return" | "exchange") => {
    setScanEntryMode(nextType);
    setReturnReason(nextType === "exchange" ? EXCHANGE_REASONS[0] : RETURN_REASONS[0]);
    barcodeInputRef.current?.focus();
  };

  // Update item quantity (releasing excess barcodes from Reserved in POS when reduced on Sale lines)
  const handleUpdateQuantity = (lineId: string, newQty: number) => {
    if (newQty <= 0) {
      handleRemoveItem(lineId);
      return;
    }
    const targetItem = cartItems.find((item) => item.id === lineId);
    const isSaleLine = targetItem && (targetItem.lineType || "sale") === "sale";
    if (
      isSaleLine &&
      Array.isArray(targetItem.scannedBarcodes) &&
      newQty < targetItem.scannedBarcodes.length
    ) {
      const removedCodes = targetItem.scannedBarcodes.slice(newQty);
      if (removedCodes.length > 0) {
        void releaseReservedBarcodes(db, removedCodes).catch(() => {});
      }
    }
    const addDiscNum = Math.max(0, Number(additionalDiscountInput) || 0);
    setCartItems((prev) => {
      const next = prev.map((item) => {
        if (item.id !== lineId) return item;
        const isLineRetOrExch = item.lineType === "return" || item.lineType === "exchange";
        const oldQty = Math.max(1, Number(item.quantity) || 1);
        const unitBase = Math.abs(
          typeof item.basePrice === "number" ? item.basePrice : item.price
        );
        const currentAdd = Math.max(0, Number(item.additionalDiscount) || 0);
        const isManualPct =
          item.manualAdditionalDiscount &&
          item.manualAdditionalDiscountMode === "percent" &&
          typeof item.manualAdditionalDiscountValue === "number";
        let lineAdd = isLineRetOrExch
          ? Math.min(unitBase * newQty, Number(((currentAdd / oldQty) * newQty).toFixed(2)))
          : isManualPct
            ? Number(((unitBase * newQty * (item.manualAdditionalDiscountValue || 0)) / 100).toFixed(2))
            : Math.min(unitBase * newQty, currentAdd);
        if (!isLineRetOrExch && !isAdmin && isManualPct && staffMaxDiscAmt !== null) {
          const otherSaleAdd = prev.reduce((acc, it) => {
            if (it.id === lineId || it.lineType === "return" || it.lineType === "exchange") return acc;
            return acc + Math.max(0, Number(it.additionalDiscount) || 0);
          }, 0);
          lineAdd = Math.min(lineAdd, Math.max(0, staffMaxDiscAmt - otherSaleAdd));
        }
        return {
          ...item,
          quantity: newQty,
          scannedBarcodes: Array.isArray(item.scannedBarcodes)
            ? item.scannedBarcodes.slice(0, newQty)
            : item.scannedBarcodes,
          additionalDiscount: lineAdd,
          total: isLineRetOrExch
            ? -Math.max(0, Number((newQty * unitBase - lineAdd).toFixed(2)))
            : Math.max(0, Number((newQty * unitBase - lineAdd).toFixed(2))),
        };
      });
      return addDiscNum > 0
        ? applyAdditionalDiscount(
            next,
            additionalDiscountType,
            additionalDiscountType === "percent" && staffMaxDiscPct !== null
              ? Math.min(addDiscNum, staffMaxDiscPct)
              : addDiscNum,
            staffMaxDiscAmt
          )
        : next;
    });
  };

  // Remove item and release its POS-reserved barcodes back to Available (on Sale lines)
  const handleRemoveItem = (lineId: string) => {
    const targetItem = cartItems.find((item) => item.id === lineId);
    if (targetItem && (targetItem.lineType || "sale") === "sale") {
      const codesToRelease = collectBarcodesFromItems([targetItem]);
      if (codesToRelease.length > 0) {
        void releaseReservedBarcodes(db, codesToRelease).catch(() => {});
      }
    }
    const addDiscNum = Math.max(0, Number(additionalDiscountInput) || 0);
    const remaining = cartItems.filter((item) => item.id !== lineId);
    if (remaining.length === 0) {
      setCartItems([]);
      setAdditionalDiscountInput("");
    } else if (addDiscNum > 0) {
      const effVal =
        additionalDiscountType === "percent" && staffMaxDiscPct !== null
          ? Math.min(addDiscNum, staffMaxDiscPct)
          : addDiscNum;
      setCartItems(applyAdditionalDiscount(remaining, additionalDiscountType, effVal, staffMaxDiscAmt));
    } else {
      setCartItems(remaining);
    }
  };

  // Apply right-side bulk Additional Discount (% or ₹) ONLY to discountable sale items that do NOT have a product-level Add. Dis
  const handleAdditionalDiscountChange = (
    rawVal: string,
    overrideMode?: "percent" | "rupees"
  ) => {
    const mode = overrideMode ?? additionalDiscountType;
    const sanitized = rawVal.replace(/[^0-9.]/g, "");
    let num = Math.max(0, parseFloat(sanitized) || 0);
    if (mode === "percent" && num > 100) {
      num = 100;
    }
    let displayStr =
      mode === "percent" && num === 100 && parseFloat(sanitized) > 100 ? "100" : sanitized;

    if (sanitized === "") {
      setAdditionalDiscountInput("");
      setCartItems((prev) => applyAdditionalDiscount(prev, mode, 0, staffMaxDiscAmt));
      return;
    }
    const eligibleDiscountableBase = cartItems.reduce((acc, item) => {
      if (
        item.lineType === "return" ||
        item.lineType === "exchange" ||
        !item.discountable ||
        item.manualAdditionalDiscount
      ) {
        return acc;
      }
      const q = Math.max(1, Number(item.quantity) || 1);
      const r = Math.abs(
        typeof item.basePrice === "number" ? item.basePrice : Number(item.price) || 0
      );
      return acc + r * q;
    }, 0);

    if (num > 0 && cartItems.length > 0 && eligibleDiscountableBase <= 0) {
      setAdditionalDiscountInput("");
      setToast({
        type: "error",
        message:
          "No un-discounted discountable sale products remaining — edit Additional Discount directly on individual items in the table.",
      });
      return;
    }

    let limitMsg = "";
    if (!isAdmin) {
      const manualSaleDiscSum = cartItems.reduce((acc, item) => {
        if (
          item.lineType === "return" ||
          item.lineType === "exchange" ||
          !item.manualAdditionalDiscount
        ) {
          return acc;
        }
        return acc + Math.max(0, Number(item.additionalDiscount) || 0);
      }, 0);
      const totalSaleRateBase = cartItems.reduce((acc, item) => {
        if (item.lineType === "return" || item.lineType === "exchange") return acc;
        const q = Math.max(1, Number(item.quantity) || 1);
        const r = Math.abs(
          typeof item.basePrice === "number" ? item.basePrice : Number(item.price) || 0
        );
        return acc + r * q;
      }, 0);
      const remAmtCap =
        staffMaxDiscAmt !== null ? Math.max(0, staffMaxDiscAmt - manualSaleDiscSum) : Infinity;
      const pctCapTotal =
        staffMaxDiscPct !== null
          ? Number(((totalSaleRateBase * staffMaxDiscPct) / 100).toFixed(2))
          : Infinity;
      const remPctRsCap = Math.max(0, Number((pctCapTotal - manualSaleDiscSum).toFixed(2)));
      const maxAllowedBulkRs = Math.min(remAmtCap, remPctRsCap);

      if (mode === "percent") {
        if (staffMaxDiscPct !== null && num > staffMaxDiscPct) {
          num = staffMaxDiscPct;
          displayStr = staffMaxDiscPct > 0 ? String(staffMaxDiscPct) : "";
          limitMsg = `Staff maximum discount allowed is ${staffMaxDiscPct}%.`;
        }
        if (Number.isFinite(maxAllowedBulkRs) && eligibleDiscountableBase > 0) {
          const rsForPct = (eligibleDiscountableBase * num) / 100;
          if (rsForPct > maxAllowedBulkRs + 0.001) {
            const cappedPct =
              Math.floor(((maxAllowedBulkRs / eligibleDiscountableBase) * 100) * 100) / 100;
            num = Math.max(0, cappedPct);
            displayStr = num > 0 ? String(num) : "";
            limitMsg =
              staffMaxDiscAmt !== null && remAmtCap <= remPctRsCap
                ? `Staff maximum discount amount allowed is ₹${staffMaxDiscAmt}.`
                : `Staff maximum discount allowed is ${staffMaxDiscPct}%.`;
          }
        }
      } else {
        if (num > maxAllowedBulkRs + 0.001) {
          num = Math.max(0, Number(maxAllowedBulkRs.toFixed(2)));
          displayStr = num > 0 ? String(num) : "";
          limitMsg =
            staffMaxDiscAmt !== null && remAmtCap <= remPctRsCap
              ? `Staff maximum discount amount allowed is ₹${staffMaxDiscAmt}.`
              : `Staff maximum discount allowed is ${staffMaxDiscPct}% (₹${num} remaining).`;
        }
      }
    }

    if (limitMsg) {
      setToast({ type: "error", message: limitMsg });
    }

    setAdditionalDiscountInput(displayStr);
    setCartItems((prev) => applyAdditionalDiscount(prev, mode, num, staffMaxDiscAmt));
  };

  const handleAdditionalDiscountModeSwitch = (nextMode: "percent" | "rupees") => {
    if (nextMode === additionalDiscountType) return;
    setAdditionalDiscountType(nextMode);
    const num = Math.max(0, Number(additionalDiscountInput) || 0);
    if (num > 0) {
      handleAdditionalDiscountChange(
        nextMode === "percent" && num > 100 ? "100" : additionalDiscountInput,
        nextMode
      );
    }
  };

  // Directly edit Additional Discount (% or ₹) at product level (protects row from right-side bulk apply without changing right-side input)
  const handleItemAdditionalDiscountChange = (
    lineId: string,
    rawVal: string,
    overrideMode?: "percent" | "rupees"
  ) => {
    const target = cartItems.find((item) => item.id === lineId);
    if (!target) return;

    const isTargetDeduction = target.lineType === "return" || target.lineType === "exchange";
    const mode =
      overrideMode ??
      target.manualAdditionalDiscountMode ??
      (isTargetDeduction && (Number(target.additionalDiscount) || 0) > 0 ? "rupees" : "percent");
    const sanitized = rawVal.replace(/[^0-9.]/g, "");
    let parsed = Math.max(0, parseFloat(sanitized) || 0);
    if (mode === "percent" && parsed > 100) parsed = 100;

    const qty = Math.max(1, Number(target.quantity) || 1);
    const unitBase = Math.abs(
      typeof target.basePrice === "number" ? target.basePrice : Number(target.price) || 0
    );
    const rowGross = unitBase * qty;

    let rupeesDisc =
      mode === "percent" ? Number(((rowGross * parsed) / 100).toFixed(2)) : Math.min(parsed, rowGross);

    if (!isTargetDeduction && !isAdmin && rupeesDisc > 0) {
      const otherSaleAddDisc = cartItems.reduce((acc, it) => {
        if (it.id === lineId || it.lineType === "return" || it.lineType === "exchange") return acc;
        return acc + Math.max(0, Number(it.additionalDiscount) || 0);
      }, 0);
      const totalSaleRateBase = cartItems.reduce((acc, it) => {
        if (it.lineType === "return" || it.lineType === "exchange") return acc;
        const q = Math.max(1, Number(it.quantity) || 1);
        const r = Math.abs(typeof it.basePrice === "number" ? it.basePrice : Number(it.price) || 0);
        return acc + r * q;
      }, 0);
      const capByAmt = staffMaxDiscAmt !== null ? staffMaxDiscAmt : Infinity;
      const capByPct =
        staffMaxDiscPct !== null
          ? Number(((totalSaleRateBase * staffMaxDiscPct) / 100).toFixed(2))
          : Infinity;
      const maxBillDiscAllowed = Math.min(capByAmt, capByPct);
      if (otherSaleAddDisc + rupeesDisc > maxBillDiscAllowed + 0.001) {
        rupeesDisc = Math.max(0, Number((maxBillDiscAllowed - otherSaleAddDisc).toFixed(2)));
        if (mode === "percent" && rowGross > 0) {
          parsed = Math.max(0, Math.floor(((rupeesDisc / rowGross) * 100) * 100) / 100);
          rupeesDisc = Number(((rowGross * parsed) / 100).toFixed(2));
        } else {
          parsed = rupeesDisc;
        }
        setToast({
          type: "error",
          message: `Staff discount limit exceeded (Max: ${staffMaxDiscPct !== null ? `${staffMaxDiscPct}%` : "No % cap"}${staffMaxDiscAmt !== null ? ` / ₹${staffMaxDiscAmt}` : ""}).`,
        });
      }
    }

    const storedVal = mode === "percent" ? parsed : rupeesDisc;
    const isManualActive = !isTargetDeduction && sanitized !== "" && rupeesDisc > 0;

    const nextCart = cartItems.map((item) => {
      if (item.id !== lineId) return item;
      const isLineRetOrExch = item.lineType === "return" || item.lineType === "exchange";
      return {
        ...item,
        basePrice: unitBase,
        price: unitBase,
        additionalDiscount: rupeesDisc,
        manualAdditionalDiscount: isManualActive,
        manualAdditionalDiscountMode: mode,
        manualAdditionalDiscountValue: sanitized === "" ? 0 : storedVal,
        total: isLineRetOrExch
          ? -Math.max(0, Number((rowGross - rupeesDisc).toFixed(2)))
          : Math.max(0, Number((rowGross - rupeesDisc).toFixed(2))),
      };
    });
    setCartItems(nextCart);
  };

  const handleItemAdditionalDiscountModeSwitch = (
    lineId: string,
    nextMode: "percent" | "rupees"
  ) => {
    const target = cartItems.find((item) => item.id === lineId);
    if (!target) return;
    const isTargetDeduction = target.lineType === "return" || target.lineType === "exchange";
    const qty = Math.max(1, Number(target.quantity) || 1);
    const unitBase = Math.abs(
      typeof target.basePrice === "number" ? target.basePrice : Number(target.price) || 0
    );
    const rowGross = unitBase * qty;
    const existingRupees = Math.max(0, Number(target.additionalDiscount) || 0);
    const convertedVal =
      existingRupees > 0
        ? nextMode === "percent"
          ? rowGross > 0
            ? Number(((existingRupees / rowGross) * 100).toFixed(2))
            : 0
          : existingRupees
        : 0;

    setCartItems((prev) =>
      prev.map((item) =>
        item.id !== lineId
          ? item
          : {
              ...item,
              manualAdditionalDiscountMode: nextMode,
              manualAdditionalDiscountValue: convertedVal,
              ...(existingRupees > 0 && !isTargetDeduction ? { manualAdditionalDiscount: true } : {}),
            }
      )
    );
  };

  // Change employee assigned to an item + ask whether to apply same employee to all line items
  const handleItemEmployeeChange = (lineId: string, employeeDocId: string) => {
    if (!employeeDocId) {
      setCartItems((prev) =>
        prev.map((item) =>
          item.id === lineId
            ? {
                ...item,
                employeeDocId: "",
                employeeId: "",
                employeeName: "",
                employeeRole: "",
              }
            : item
        )
      );
      return;
    }

    const selectedEmp = employees.find((emp) => emp.id === employeeDocId);
    if (!selectedEmp) return;

    const updated = cartItems.map((item) =>
      item.id === lineId
        ? {
            ...item,
            employeeDocId: selectedEmp.id,
            employeeId: selectedEmp.employeeId || "00000000",
            employeeName: selectedEmp.name,
            employeeRole: selectedEmp.role || "Staff",
          }
        : item
    );
    setCartItems(updated);

    // If there are other line items in the cart that do not already have this employee, ask to apply to all
    const hasOtherDifferentLines = updated.some(
      (item) => item.id !== lineId && item.employeeDocId !== selectedEmp.id
    );
    if (hasOtherDifferentLines) {
      setPendingApplyAllEmployee({ employee: selectedEmp, sourceLineId: lineId });
    }
  };

  const applyEmployeeToAllLines = (emp: EmployeeItem) => {
    setCartItems((prev) =>
      prev.map((item) => ({
        ...item,
        employeeDocId: emp.id,
        employeeId: emp.employeeId || "00000000",
        employeeName: emp.name,
        employeeRole: emp.role || "Staff",
      }))
    );
    setPendingApplyAllEmployee(null);
    setDefaultEmployeeDocId(emp.id);
    setToast({
      type: "success",
      message: `Assigned Employee Code ${emp.employeeId} to all ${cartItems.length} line items!`,
    });
  };

  const handleDefaultEmployeeChange = (employeeDocId: string) => {
    setDefaultEmployeeDocId(employeeDocId);
    if (!employeeDocId) return;
    const emp = employees.find((item) => item.id === employeeDocId);
    if (!emp) return;
    setCartItems((prev) =>
      prev.map((item) =>
        !item.employeeDocId
          ? {
              ...item,
              employeeDocId: emp.id,
              employeeId: emp.employeeId || "00000000",
              employeeName: emp.name,
              employeeRole: emp.role || "Staff",
            }
          : item
      )
    );
  };

  // Partition cart items into Sale vs inline Return / Exchange deductions
  const saleCartItems = cartItems.filter(
    (it) => it.lineType !== "return" && it.lineType !== "exchange"
  );
  const returnCartItems = cartItems.filter((it) => it.lineType === "return");
  const exchangeCartItems = cartItems.filter((it) => it.lineType === "exchange");

  // Calculate bill totals
  const additionalDiscountTotal = saleCartItems.reduce(
    (acc, it) => acc + Math.max(0, Number(it.additionalDiscount) || 0),
    0
  );
  const subtotal = Math.max(
    0,
    saleCartItems.reduce(
      (acc, item) =>
        acc +
        (Number(item.price) || 0) * (Number(item.quantity) || 1) -
        (Number(item.additionalDiscount) || 0) -
        (Number(item.discount) || 0),
      0
    )
  );
  const returnDeductionTotal = returnCartItems.reduce(
    (acc, it) =>
      acc + Math.abs(Number(it.total) || (Number(it.price) || 0) * (Number(it.quantity) || 1)),
    0
  );
  const exchangeItemDeductionTotal = exchangeCartItems.reduce(
    (acc, it) =>
      acc + Math.abs(Number(it.total) || (Number(it.price) || 0) * (Number(it.quantity) || 1)),
    0
  );
  const totalQuantity = cartItems.reduce((acc, item) => acc + item.quantity, 0);

  // Calculate coupon discount (applies to Sale subtotal only)
  let discountAmount = 0;
  if (appliedCoupon && subtotal > 0) {
    if (appliedCoupon.method === "percentage") {
      discountAmount = (subtotal * appliedCoupon.value) / 100;
      if (appliedCoupon.maxDiscountAmount && discountAmount > appliedCoupon.maxDiscountAmount) {
        discountAmount = appliedCoupon.maxDiscountAmount;
      }
    } else {
      discountAmount = appliedCoupon.value;
    }
    if (discountAmount > subtotal) discountAmount = subtotal;
  }

  // Tax calculation (5% inclusive) + full Return/Exchange deduction (allows negative refund balance when deductions > sale bill)
  const subtotalAfterDiscount = Math.max(0, subtotal - discountAmount);
  const rawExchangeValue = appliedExchange ? Number(appliedExchange.exchangeValue || 0) : 0;
  const exchangeCreditApplied = Number(rawExchangeValue.toFixed(2));
  const netPayableSubtotal = Number(
    (
      subtotalAfterDiscount -
      returnDeductionTotal -
      exchangeItemDeductionTotal -
      exchangeCreditApplied
    ).toFixed(2)
  );
  const taxAmount = netPayableSubtotal > 0 ? (netPayableSubtotal * 5) / 105 : 0;
  const finalTotal = Math.round(netPayableSubtotal);
  const exchangeRefundDue = finalTotal < 0 ? Math.abs(finalTotal) : 0;

  // Send Admin Email OTP for staff changing billing date
  const sendAdminDateOtp = async (targetDate: string) => {
    setOtpSending(true);
    setOtpError("");
    setOtpSent(false);
    try {
      const res = await fetch("/api/pos/date-otp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetDate }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        bypassed?: boolean;
        maskedAdminEmail?: string;
        error?: string;
      };
      if (!res.ok) {
        setOtpError(data.error || "Failed to send OTP to Admin email.");
        return;
      }
      if (data.bypassed) {
        setVerifiedOtpDate(targetDate);
        setBillDate(targetDate);
        setOtpModalTargetDate(null);
        return;
      }
      setOtpMaskedEmail(data.maskedAdminEmail || "Admin Email");
      setOtpSent(true);
    } catch {
      setOtpError("Network error while sending Admin OTP.");
    } finally {
      setOtpSending(false);
    }
  };

  const handleBillDateChange = async (nextDate: string) => {
    if (!nextDate) return;
    const todayStr = getTodayLocalIso();
    if (nextDate === todayStr || isAdmin || nextDate === verifiedOtpDate) {
      setBillDate(nextDate);
      return;
    }

    try {
      const statusRes = await fetch(
        `/api/pos/date-otp/status?date=${encodeURIComponent(nextDate)}`
      );
      if (statusRes.ok) {
        const statusData = (await statusRes.json()) as { authorized?: boolean };
        if (statusData.authorized) {
          setVerifiedOtpDate(nextDate);
          setBillDate(nextDate);
          return;
        }
      }
    } catch {
      // Fallback to OTP modal
    }

    setOtpModalTargetDate(nextDate);
    setOtpCodeInput("");
    setOtpError("");
    setOtpSent(false);
    setOtpMaskedEmail("");
    void sendAdminDateOtp(nextDate);
  };

  const handleVerifyDateOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!otpModalTargetDate) return;
    const code = otpCodeInput.trim();
    if (!/^[0-9]{6}$/.test(code)) {
      setOtpError("Please enter the 6-digit numeric OTP from Admin email.");
      return;
    }
    setOtpVerifying(true);
    setOtpError("");
    try {
      const res = await fetch("/api/pos/date-otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetDate: otpModalTargetDate, otp: code }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        verifiedDate?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setOtpError(data.error || "Invalid or expired OTP.");
        return;
      }
      const unlockedDate = data.verifiedDate || otpModalTargetDate;
      setVerifiedOtpDate(unlockedDate);
      setBillDate(unlockedDate);
      setOtpModalTargetDate(null);
      setOtpCodeInput("");
      setToast({
        type: "success",
        message: `Admin OTP verified! Billing date set to ${unlockedDate}.`,
      });
    } catch {
      setOtpError("Failed to verify OTP. Please try again.");
    } finally {
      setOtpVerifying(false);
    }
  };

  // Open Add Exchange Value modal & fetch available unredeemed exchanges (prefilled by customer mobile if selected)
  const handleOpenExchangeModal = async () => {
    setShowExchangeModal(true);
    setExchangeSearchQuery(selectedCustomer?.mobile || customerPhoneInput || "");
    setExchangesLoading(true);
    try {
      const exSnap = await getDocs(
        query(collection(db, "exchanges"), where("status", "==", "available"), limit(150))
      );
      const list = exSnap.docs
        .map((d) => ({ ...(d.data() as ExchangeRecord), id: d.id }))
        .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
      setAvailableExchanges(list);
    } catch (err) {
      console.error("Failed to fetch available exchanges:", err);
      setToast({ type: "error", message: "Could not load available exchanges." });
    } finally {
      setExchangesLoading(false);
    }
  };

  const handleSelectExchange = (ex: ExchangeRecord) => {
    setAppliedExchange(ex);
    if (!selectedCustomer && (ex.customerId || ex.customerMobile)) {
      const matched = customers.find(
        (c) =>
          (ex.customerId && c.id === ex.customerId) ||
          (ex.customerMobile && c.mobile === ex.customerMobile)
      );
      if (matched) {
        setSelectedCustomer(matched);
        setCustomerPhoneInput(matched.mobile || "");
      } else if (ex.customerMobile) {
        setCustomerPhoneInput(ex.customerMobile);
      }
    }
    setShowExchangeModal(false);
    setToast({
      type: "success",
      message: `Included Exchange ${ex.exchangeNo} (-₹${ex.exchangeValue.toFixed(2)} off bill)`,
    });
  };

  // Switch payment method and initialize split default if currently zero
  const selectPaymentMode = (nextMode: "cash" | "upi" | "card" | "split") => {
    setPaymentMethod(nextMode);
    if (nextMode === "split") {
      setSplitPayment((prev) =>
        (prev.cash || 0) + (prev.upi || 0) + (prev.card || 0) === 0
          ? { cash: finalTotal, upi: 0, card: 0 }
          : prev
      );
    }
  };

  // Draft current bill
  const handleDraftBill = () => {
    if (cartItems.length === 0) {
      setToast({ type: "error", message: "Cannot draft an empty bill. Add items first." });
      return;
    }

    const draftNow = new Date();
    const draftTs = draftNow.getTime();
    const draftId = activeDraftId || `DRAFT-${draftTs.toString().slice(-6)}`;
    const newDraft: DraftBill = {
      id: draftId,
      createdAt: draftNow.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }),
      timestamp: draftTs,
      customer: selectedCustomer,
      items: cartItems,
      subtotal,
      discountAmount,
      additionalDiscountAmount: additionalDiscountTotal,
      additionalDiscountMode: additionalDiscountType,
      additionalDiscountValue: Math.max(0, Number(additionalDiscountInput) || 0),
      couponCode: appliedCoupon?.code,
      couponName: appliedCoupon?.name,
      taxAmount,
      totalAmount: finalTotal,
      notes: billNotes,
    };

    // Filter out previous version if updating
    const updatedDrafts = [newDraft, ...draftedBills.filter((d) => d.id !== draftId)];
    saveDraftsToStorage(updatedDrafts);

    // Reset current POS cleanly back to Normal Sale Mode
    setCartItems([]);
    setSelectedCustomer(null);
    setCustomerPhoneInput("");
    setCustomerSearchQuery("");
    setShowCustomerDropdown(false);
    setCustomerExchangeLookup({ key: "", list: [] });
    setAppliedCoupon(null);
    setAppliedExchange(null);
    setActiveDraftId(null);
    setBillNotes("");
    setAmountReceivedInput("");
    setAdditionalDiscountType("percent");
    setAdditionalDiscountInput("");
    setShowReturnExchangeBar(false);
    setScanEntryMode("return");
    setReturnReason(RETURN_REASONS[0]);
    setBarcodeInput("");
    setProductSearchQuery("");
    setShowProductDropdown(false);
    setSelectedCartRowIndex(0);
    barcodeInputRef.current?.focus();

    setToast({
      type: "success",
      message: `Bill parked in Drafts! (${newDraft.id})`,
    });
  };

  // Resume drafted bill
  const handleResumeDraft = (draft: DraftBill) => {
    const hydratedItems = draft.items.map((item) => {
      const lineType = item.lineType || "sale";
      const isRetOrExch = lineType === "return" || lineType === "exchange";
      return {
        ...item,
        lineType,
        discountable: isRetOrExch
          ? false
          : resolveProductDiscountable(item.productId, item.discountable),
        additionalDiscount: isRetOrExch ? 0 : Math.max(0, Number(item.additionalDiscount) || 0),
      };
    });
    setCartItems(hydratedItems);
    setSelectedCustomer(draft.customer);
    setCustomerPhoneInput(draft.customer?.mobile || "");
    setActiveDraftId(draft.id);
    setBillNotes(draft.notes || "");
    const draftMode = draft.additionalDiscountMode === "rupees" ? "rupees" : "percent";
    setAdditionalDiscountType(draftMode);
    const draftInputVal = Number(draft.additionalDiscountValue) || 0;
    setAdditionalDiscountInput(draftInputVal > 0 ? String(draftInputVal) : "");

    if (draft.couponCode) {
      const cp = coupons.find((c) => c.code === draft.couponCode);
      if (cp) setAppliedCoupon(cp);
    } else {
      setAppliedCoupon(null);
    }

    setShowDraftsDrawer(false);
    setToast({ type: "info", message: `Resumed parked bill ${draft.id}` });
  };

  // Discard draft and release any POS-reserved barcodes back to Available
  const handleDiscardDraft = (draftId: string) => {
    const targetDraft = draftedBills.find((d) => d.id === draftId);
    if (targetDraft && Array.isArray(targetDraft.items)) {
      const codesToRelease = collectBarcodesFromItems(targetDraft.items);
      if (codesToRelease.length > 0) {
        void releaseReservedBarcodes(db, codesToRelease).catch(() => {});
      }
    }
    const updated = draftedBills.filter((d) => d.id !== draftId);
    saveDraftsToStorage(updated);
    if (activeDraftId === draftId) {
      setActiveDraftId(null);
    }
    setToast({ type: "success", message: "Parked draft removed." });
  };

  // Check if a coupon qualifies for current bill
  const checkCouponQualification = (coupon: DiscountItem): { qualified: boolean; reason: string } => {
    if (coupon.minOrderValue && subtotal < coupon.minOrderValue) {
      const diff = coupon.minOrderValue - subtotal;
      return {
        qualified: false,
        reason: `Requires minimum cart order of ₹${coupon.minOrderValue}. Add ₹${diff} more.`,
      };
    }

    if (coupon.minBillAmount && subtotal < coupon.minBillAmount) {
      const diff = coupon.minBillAmount - subtotal;
      return {
        qualified: false,
        reason: `Minimum bill amount is ₹${coupon.minBillAmount}. Add ₹${diff} more.`,
      };
    }

    if (coupon.type === "customer" && coupon.customerTarget === "specific_customer") {
      if (!selectedCustomer) {
        return {
          qualified: false,
          reason: "Applicable only for selected registered customer.",
        };
      }
    }

    return {
      qualified: true,
      reason: "Available & Qualified! Click to apply to this order.",
    };
  };

  // Settle bill (supports unified Sale + inline Return / Exchange deductions + negative refund tracking)
  const handleSettleBill = async () => {
    if (cartItems.length === 0) {
      setToast({ type: "error", message: "Please scan or add items before settling." });
      return;
    }

    const resolvedCustomerMobile = (selectedCustomer?.mobile || customerPhoneInput || "").trim();

    // Require employee selection on every Sale line item (return/exchange items do not require staff)
    const missingEmployeeItem = cartItems.find(
      (item) =>
        item.lineType !== "return" && item.lineType !== "exchange" && !item.employeeDocId
    );
    if (missingEmployeeItem) {
      setToast({
        type: "error",
        message: `Select an Employee / Staff for "${missingEmployeeItem.title}" before settling.`,
      });
      return;
    }

    // Enforce Settings Staff maximum Additional Discount (% and ₹) before settling
    if (!isAdmin && additionalDiscountTotal > 0) {
      const saleRateBase = saleCartItems.reduce((acc, it) => {
        const q = Math.max(1, Number(it.quantity) || 1);
        const r = Math.abs(typeof it.basePrice === "number" ? it.basePrice : Number(it.price) || 0);
        return acc + r * q;
      }, 0);
      if (staffMaxDiscAmt !== null && additionalDiscountTotal > staffMaxDiscAmt + 0.01) {
        setToast({
          type: "error",
          message: `Staff maximum discount amount allowed is ₹${staffMaxDiscAmt}. Reduce Additional Discount before settling.`,
        });
        return;
      }
      if (
        staffMaxDiscPct !== null &&
        saleRateBase > 0 &&
        (additionalDiscountTotal / saleRateBase) * 100 > staffMaxDiscPct + 0.05
      ) {
        setToast({
          type: "error",
          message: `Staff maximum discount allowed is ${staffMaxDiscPct}%. Reduce Additional Discount before settling.`,
        });
        return;
      }
    }

    if (paymentMethod === "split") {
      const targetAbs = Math.abs(finalTotal);
      const splitTotal =
        (splitPayment.cash || 0) + (splitPayment.upi || 0) + (splitPayment.card || 0);
      if (splitTotal !== targetAbs) {
        setToast({
          type: "error",
          message: `Split payment sum (₹${splitTotal}) does not match ${finalTotal < 0 ? "Refund" : "Total"} (₹${targetAbs}). Difference: ₹${targetAbs - splitTotal}`,
        });
        return;
      }
    }

    // Pre-open browser print window synchronously on user gesture when using OS/browser fallback printer
    const preOpenedPrintWin = !isHardwarePrinterConnected()
      ? window.open("", "_blank", "width=420,height=650")
      : null;
    if (preOpenedPrintWin) {
      preOpenedPrintWin.document.open();
      preOpenedPrintWin.document.write(
        "<!DOCTYPE html><html><body style='font-family:monospace;padding:16px;font-size:12px;'>Preparing receipt...</body></html>"
      );
    }

    // Enforce Admin OTP verification on server for staff settling past/future billing dates
    const todayStr = getTodayLocalIso();
    if (!isAdmin && billDate !== todayStr) {
      try {
        const statusRes = await fetch(
          `/api/pos/date-otp/status?date=${encodeURIComponent(billDate)}`
        );
        const statusData = (await statusRes.json().catch(() => ({}))) as {
          authorized?: boolean;
        };
        if (!statusRes.ok || !statusData.authorized) {
          if (preOpenedPrintWin && !preOpenedPrintWin.closed) preOpenedPrintWin.close();
          setToast({
            type: "error",
            message: `Admin Email OTP verification is required to bill for ${billDate}.`,
          });
          setOtpModalTargetDate(billDate);
          setOtpCodeInput("");
          setOtpError("");
          void sendAdminDateOtp(billDate);
          return;
        }
      } catch {
        if (preOpenedPrintWin && !preOpenedPrintWin.closed) preOpenedPrintWin.close();
        setToast({
          type: "error",
          message: "Could not verify billing date authorization. Try again.",
        });
        return;
      }
    }

    setSettlingBill(true);
    try {
      const billDateObj = getDateObjFromBillDate(billDate);

      // Clean customer object to ensure no undefined fields
      const cleanCustomer = selectedCustomer
        ? {
            id: selectedCustomer.id || "",
            customerCode: selectedCustomer.customerCode || "",
            customerName: selectedCustomer.customerName || "Customer",
            mobile: selectedCustomer.mobile || resolvedCustomerMobile,
            city: selectedCustomer.city || "",
            address: selectedCustomer.address || "",
            email: selectedCustomer.email || "",
          }
        : resolvedCustomerMobile
          ? {
              customerName: "Walk-in Customer",
              mobile: resolvedCustomerMobile,
            }
          : null;

      // Clean items to ensure no undefined fields
      const cleanItems: PosCartItem[] = cartItems.map((item) => ({
        id: item.id || `item_${Date.now()}`,
        lineType: item.lineType || "sale",
        ...(item.returnReason ? { returnReason: item.returnReason } : {}),
        productId: item.productId || "",
        variantId: item.variantId || "",
        title: item.title || "Product Item",
        barcode: item.barcode || "",
        scannedBarcodes: Array.isArray(item.scannedBarcodes) ? item.scannedBarcodes : [],
        shortcode: item.shortcode || "",
        sku: item.sku || "",
        brand: item.brand || "",
        size: item.size || "",
        color: item.color || "",
        design: item.design || "",
        listPrice: Number(item.listPrice) || 0,
        discountRupees: Number(item.discountRupees) || 0,
        discountable: Boolean(item.discountable),
        additionalDiscount: Math.max(0, Number(item.additionalDiscount) || 0),
        manualAdditionalDiscount: Boolean(item.manualAdditionalDiscount),
        ...(item.manualAdditionalDiscountMode
          ? { manualAdditionalDiscountMode: item.manualAdditionalDiscountMode }
          : {}),
        ...(typeof item.manualAdditionalDiscountValue === "number"
          ? { manualAdditionalDiscountValue: item.manualAdditionalDiscountValue }
          : {}),
        categoryName: item.categoryName || "General",
        price: Math.abs(Number(item.price) || 0),
        quantity: Number(item.quantity) || 1,
        discount: Number(item.discount) || 0,
        total: Number(item.total) || 0,
        gstRate: Number(item.gstRate) || 5,
        employeeDocId: item.employeeDocId || "",
        employeeId: item.employeeId || "",
        employeeName: item.employeeName || "",
        employeeRole: item.employeeRole || "",
      }));

      const saleItemsOnly = cleanItems.filter(
        (it) => it.lineType !== "return" && it.lineType !== "exchange"
      );
      const returnItemsOnly = cleanItems.filter((it) => it.lineType === "return");
      const exchangeItemsOnly = cleanItems.filter((it) => it.lineType === "exchange");

      const grossSubtotalCalc = saleItemsOnly.reduce((acc, it) => {
        const lu =
          typeof it.listPrice === "number" && it.listPrice > it.price
            ? it.listPrice
            : it.price;
        return acc + lu * (Number(it.quantity) || 1);
      }, 0);

      const billNo = await generateDailyBillNumber(billDateObj);
      const isCustomerDiscount = appliedCoupon?.type === "customer";
      const customerDiscountAmount = isCustomerDiscount ? Number(discountAmount) || 0 : 0;
      const couponDiscountAmount = isCustomerDiscount ? 0 : Number(discountAmount) || 0;
      const resolvedBillType: "sale" | "return" | "exchange" =
        saleItemsOnly.length > 0
          ? "sale"
          : exchangeItemsOnly.length > 0 && returnItemsOnly.length === 0
            ? "exchange"
            : "return";

      const newBill: SettledBill = {
        id: "",
        billNo,
        billType: resolvedBillType,
        date: billDateObj.toISOString(),
        timestamp: billDateObj.getTime(),
        customer: cleanCustomer,
        items: cleanItems,
        itemCount: cleanItems.length,
        totalQuantity,
        subtotal: Number(subtotal) || 0,
        grossSubtotal: Math.round(grossSubtotalCalc * 100) / 100,
        discountAmount: Number(discountAmount) || 0,
        customerDiscountAmount: Math.round(customerDiscountAmount * 100) / 100,
        couponDiscountAmount: Math.round(couponDiscountAmount * 100) / 100,
        additionalDiscountAmount: Math.round(additionalDiscountTotal * 100) / 100,
        additionalDiscountMode: additionalDiscountType,
        additionalDiscountValue: Math.max(0, Number(additionalDiscountInput) || 0),
        returnDeductionAmount: Math.round(returnDeductionTotal * 100) / 100,
        exchangeItemDeductionAmount: Math.round(exchangeItemDeductionTotal * 100) / 100,
        couponCode: appliedCoupon?.code || "",
        couponName: appliedCoupon?.name || "",
        ...(appliedExchange
          ? {
              exchangeId: appliedExchange.id,
              exchangeNo: appliedExchange.exchangeNo,
              exchangeBillNo: appliedExchange.billNo,
              exchangeAmount: Number(exchangeCreditApplied) || 0,
              exchangeRefundAmount: exchangeRefundDue,
            }
          : exchangeRefundDue > 0
            ? {
                exchangeRefundAmount: exchangeRefundDue,
              }
            : {}),
        ...(returnItemsOnly.length > 0 || exchangeItemsOnly.length > 0
          ? {
              reason:
                returnItemsOnly[0]?.returnReason ||
                exchangeItemsOnly[0]?.returnReason ||
                returnReason,
            }
          : {}),
        taxAmount: Number(taxAmount) || 0,
        totalAmount: Number(finalTotal) || 0,
        paymentMethod,
        paymentSplit:
          paymentMethod === "split"
            ? splitPayment
            : { cash: finalTotal, upi: 0, card: 0 },
        status: "completed",
        notes: billNotes || "",
        store: "Secunderabad Outlet",
        createdAt: new Date().toISOString(),
      };

      // Fully sanitize payload (without empty id) to guarantee no 'undefined' or empty id reaches Firestore addDoc
      const { id: _omitId, ...billFields } = newBill;
      void _omitId;
      const payloadToSave = sanitizeForFirestore({
        ...billFields,
        serverCreated: serverTimestamp(),
      });

      // Save to Firestore 'sales' collection
      const docRef = await addDoc(collection(db, "sales"), payloadToSave);
      newBill.id = docRef.id;

      // Record & restore Return / Exchange items included in this unified POS bill
      const clearReleasedFromCaches = (releasedBarcodes: string[]) => {
        if (releasedBarcodes.length === 0) return;
        const releasedLowerSet = new Set(releasedBarcodes.map((bc) => bc.trim().toLowerCase()));
        for (const rel of releasedLowerSet) {
          usedBarcodesRef.current.delete(rel);
        }
        purchasesCacheRef.current = purchasesCacheRef.current.map((p) =>
          Array.isArray(p.usedBarcodes)
            ? {
                ...p,
                usedBarcodes: p.usedBarcodes.filter(
                  (ub) => !releasedLowerSet.has(ub.trim().toLowerCase())
                ),
              }
            : p
        );
      };

      if (returnItemsOnly.length > 0) {
        const retRes = await processPosReturnOrExchangeBill({
          mode: "return",
          billId: docRef.id,
          billNo,
          items: returnItemsOnly.map((it) => ({
            productId: it.productId,
            variantId: it.variantId,
            title: it.title,
            barcode: it.barcode,
            scannedBarcodes: it.scannedBarcodes,
            brand: it.brand,
            size: it.size,
            color: it.color,
            design: it.design,
            quantity: it.quantity,
            unitPrice: Number(
              (Math.abs(Number(it.total) || 0) / Math.max(1, Number(it.quantity) || 1)).toFixed(2)
            ),
            lineTotal: Math.abs(Number(it.total) || 0),
          })),
          totalAmount: returnDeductionTotal,
          reason: returnItemsOnly[0]?.returnReason || returnReason,
          notes: billNotes,
          billDate: billDateObj,
          customerId: selectedCustomer?.id || "",
          customerCode: selectedCustomer?.customerCode || "",
          customerName: selectedCustomer?.customerName || "Walk-in Retail Buyer",
          customerMobile: resolvedCustomerMobile,
        });
        clearReleasedFromCaches(retRes.releasedBarcodes);
      }

      if (exchangeItemsOnly.length > 0) {
        const exchRes = await processPosReturnOrExchangeBill({
          mode: "exchange",
          billId: docRef.id,
          billNo,
          markExchangeRedeemed: true,
          cashRefundedToCustomer: exchangeRefundDue,
          items: exchangeItemsOnly.map((it) => ({
            productId: it.productId,
            variantId: it.variantId,
            title: it.title,
            barcode: it.barcode,
            scannedBarcodes: it.scannedBarcodes,
            brand: it.brand,
            size: it.size,
            color: it.color,
            design: it.design,
            quantity: it.quantity,
            unitPrice: Number(
              (Math.abs(Number(it.total) || 0) / Math.max(1, Number(it.quantity) || 1)).toFixed(2)
            ),
            lineTotal: Math.abs(Number(it.total) || 0),
          })),
          totalAmount: exchangeItemDeductionTotal,
          reason: exchangeItemsOnly[0]?.returnReason || returnReason,
          notes: billNotes,
          billDate: billDateObj,
          customerId: selectedCustomer?.id || "",
          customerCode: selectedCustomer?.customerCode || "",
          customerName: selectedCustomer?.customerName || "Walk-in Retail Buyer",
          customerMobile: resolvedCustomerMobile,
        });
        clearReleasedFromCaches(exchRes.releasedBarcodes);
      }

      // Mark all scanned unique barcodes in SALE lines as USED so they cannot be scanned/sold again
      try {
        const soldNowIso = new Date().toISOString();
        const usedRecords: Array<{
          barcode: string;
          productId: string;
          productTitle: string;
          shortcode: string;
          price: number;
          ratePrice: number;
          additionalDiscount: number;
        }> = [];
        const totalBillCouponAndCustDisc = Math.max(
          0,
          Number(customerDiscountAmount || 0) + Number(couponDiscountAmount || 0)
        );
        for (const item of saleItemsOnly) {
          const itemCodes = Array.isArray(item.scannedBarcodes) ? [...item.scannedBarcodes] : [];
          if (
            itemCodes.length === 0 &&
            item.barcode &&
            item.barcode.trim().toUpperCase() !== (item.shortcode || "").trim().toUpperCase()
          ) {
            itemCodes.push(item.barcode.trim());
          }
          const q = Math.max(1, Number(item.quantity) || 1);
          const rateUnit = Math.abs(Number(item.price) || 0);
          const itemAddPerUnit = Math.max(0, Number(item.additionalDiscount) || 0) / q;
          const itemExtraPerUnit = Math.max(0, Number(item.discount) || 0) / q;
          const netAfterItemDisc = Math.max(0, rateUnit - itemAddPerUnit - itemExtraPerUnit);
          const billDiscShare =
            subtotal > 0 && totalBillCouponAndCustDisc > 0
              ? netAfterItemDisc * Math.min(1, totalBillCouponAndCustDisc / subtotal)
              : 0;
          const combinedAddDiscPerUnit = Number(
            (itemAddPerUnit + itemExtraPerUnit + billDiscShare).toFixed(2)
          );
          const netPaidPerUnit = Math.max(0, Number((rateUnit - combinedAddDiscPerUnit).toFixed(2)));
          for (const rawBc of itemCodes) {
            const bc = rawBc.trim();
            if (!bc) continue;
            usedRecords.push({
              barcode: bc,
              productId: item.productId || "",
              productTitle: item.title || "",
              shortcode: item.shortcode || "",
              price: netPaidPerUnit,
              ratePrice: rateUnit,
              additionalDiscount: combinedAddDiscPerUnit,
            });
          }
        }

        if (usedRecords.length > 0) {
          const batch = writeBatch(db);
          const purUpdates = new Map<string, string[]>();

          for (const rec of usedRecords) {
            const safeDocId = getBarcodeDocId(rec.barcode);
            batch.delete(doc(db, "reserved_barcodes", safeDocId));
            batch.set(doc(db, "used_barcodes", safeDocId), {
              barcode: rec.barcode,
              productId: rec.productId,
              productTitle: rec.productTitle,
              shortcode: rec.shortcode,
              billId: docRef.id,
              billNo,
              price: rec.price,
              ratePrice: rec.ratePrice,
              additionalDiscount: rec.additionalDiscount,
              usedAt: soldNowIso,
            });
            batch.set(
              doc(db, "barcode_index", safeDocId),
              { barcode: rec.barcode, status: "sold", updatedAt: soldNowIso },
              { merge: true }
            );
            usedBarcodesRef.current.set(rec.barcode.toLowerCase(), billNo);

            const matchedPur = purchasesCacheRef.current.find(
              (p) =>
                Array.isArray(p.barcodes) &&
                p.barcodes.some((pb) => pb.trim().toLowerCase() === rec.barcode.toLowerCase())
            );
            if (matchedPur?.id) {
              const existing = purUpdates.get(matchedPur.id) || [];
              existing.push(rec.barcode);
              purUpdates.set(matchedPur.id, existing);
            }
          }

          await batch.commit();
          for (const [purId, bcList] of purUpdates.entries()) {
            updateDoc(doc(db, "purchases", purId), {
              usedBarcodes: arrayUnion(...bcList),
              updatedAt: soldNowIso,
            }).catch(() => {});
          }
        }
      } catch (usedErr) {
        console.warn("Failed to record used barcodes ledger:", usedErr);
      }

      // Mark applied exchange as redeemed & record any cash refunded back to customer
      if (appliedExchange?.id) {
        await updateDoc(doc(db, "exchanges", appliedExchange.id), {
          status: "redeemed",
          redeemedBillId: docRef.id,
          redeemedBillNo: billNo,
          redeemedAmount: Number(exchangeCreditApplied) || 0,
          cashRefundedToCustomer: exchangeRefundDue,
          redeemedAt: new Date().toISOString(),
        }).catch((e) => console.warn("Failed to mark exchange redeemed:", e));
      }

      // If originated from draft, remove it from drafts
      if (activeDraftId) {
        const remainingDrafts = draftedBills.filter((d) => d.id !== activeDraftId);
        saveDraftsToStorage(remainingDrafts);
      }

      // Decrement product totalStock & record lastSoldAt in Firestore ONLY for Sale lines
      try {
        for (const item of saleItemsOnly) {
          if (item.productId) {
            const pRef = doc(db, "products", item.productId);
            getDoc(pRef)
              .then((pSnap) => {
                if (!pSnap.exists()) return;
                const curStock = Number(pSnap.data()?.totalStock) || 0;
                return updateDoc(pRef, {
                  totalStock: Math.max(0, curStock - (Number(item.quantity) || 1)),
                  lastSoldAt: new Date().toISOString(),
                });
              })
              .catch(() => {});
          }
        }
      } catch (e) {
        console.warn("Stock adjustment notice:", e);
      }

      setToast({
        type: "success",
        message:
          finalTotal < 0
            ? `Bill ${billNo} settled — Refund ₹${formatCleanNumber(Math.abs(finalTotal))} to customer & sent to print!`
            : `Bill ${billNo} settled & sent to print!`,
      });
      handleInitiateNewBill();
      void printThermalReceipt(newBill, preOpenedPrintWin);
    } catch (err) {
      if (preOpenedPrintWin && !preOpenedPrintWin.closed) preOpenedPrintWin.close();
      console.error("Error settling bill:", err);
      setToast({ type: "error", message: "Failed to settle bill. Please try again." });
    } finally {
      setSettlingBill(false);
    }
  };

  // Start new bill after settlement (always returns to Normal Sale Mode)
  const handleInitiateNewBill = () => {
    setCartItems([]);
    setSelectedCustomer(null);
    setCustomerPhoneInput("");
    setCustomerSearchQuery("");
    setShowCustomerDropdown(false);
    setCustomerExchangeLookup({ key: "", list: [] });
    setAppliedCoupon(null);
    setAppliedExchange(null);
    setActiveDraftId(null);
    setBillNotes("");
    setAmountReceivedInput("");
    setAdditionalDiscountType("percent");
    setAdditionalDiscountInput("");
    setShowReturnExchangeBar(false);
    setScanEntryMode("return");
    setReturnReason(RETURN_REASONS[0]);
    setBarcodeInput("");
    setProductSearchQuery("");
    setShowProductDropdown(false);
    setSelectedCartRowIndex(0);
    setBillDate(getTodayLocalIso());
    setPaymentMethod("cash");
    setSplitPayment({ cash: 0, upi: 0, card: 0 });
    barcodeInputRef.current?.focus();
  };

  const handleClearCurrentBill = () => {
    if (cartItems.length === 0) return;
    if (!confirm("Are you sure you want to clear current billing items?")) return;
    const codes = collectBarcodesFromItems(cartItems);
    if (codes.length > 0) {
      void releaseReservedBarcodes(db, codes).catch(() => {});
    }
    setCartItems([]);
    setAppliedCoupon(null);
    setAppliedExchange(null);
    setActiveDraftId(null);
    setAmountReceivedInput("");
    setAdditionalDiscountType("percent");
    setAdditionalDiscountInput("");
    setShowReturnExchangeBar(false);
    setScanEntryMode("return");
    setReturnReason(RETURN_REASONS[0]);
    setSelectedCartRowIndex(0);
    barcodeInputRef.current?.focus();
  };

  // Handle customer created from full CustomerFormModal
  const handleCustomerSavedFromModal = (createdCustomer: CustomerItem) => {
    setCustomers((prev) => [createdCustomer, ...prev]);
    setSelectedCustomer(createdCustomer);
    setCustomerPhoneInput(createdCustomer.mobile || "");
    setCustomerSearchQuery("");
    setShowCustomerDropdown(false);
    setToast({
      type: "success",
      message: `Customer ${createdCustomer.customerName} (${createdCustomer.customerCode}) created and selected!`,
    });
  };

  // Filter customers for searchable POS dropdown
  const filteredCustomers = customerSearchQuery.trim()
    ? customers
        .filter((c) => {
          const q = customerSearchQuery.toLowerCase().trim();
          return (
            c.customerName?.toLowerCase().includes(q) ||
            c.mobile?.toLowerCase().includes(q) ||
            c.customerCode?.toLowerCase().includes(q) ||
            c.cardNo?.toLowerCase().includes(q)
          );
        })
        .slice(0, 8)
    : customers.slice(0, 8);

  // Filter products for dropdown by Shortcode/SKU first, then Name, Category, HSN
  const filteredProducts = productSearchQuery.trim()
    ? products
        .filter((p) => {
          const q = productSearchQuery.toLowerCase().trim();
          return (
            (p.shortcode || "").toLowerCase().includes(q) ||
            (p.sku || "").toLowerCase().includes(q) ||
            (p.name || p.title || "").toLowerCase().includes(q) ||
            (p.categoryName || "").toLowerCase().includes(q) ||
            (p.hsnCode || "").toLowerCase().includes(q) ||
            (p.barcode || "").includes(productSearchQuery.trim())
          );
        })
        .sort((a, b) => {
          const q = productSearchQuery.toLowerCase().trim();
          const rank = (p: ProductItem) => {
            const sc = (p.shortcode || "").toLowerCase();
            const sku = (p.sku || "").toLowerCase();
            const title = (p.name || p.title || "").toLowerCase();
            if (sc === q || sku === q) return 0;
            if (sc.startsWith(q) || sku.startsWith(q)) return 1;
            if (sc.includes(q) || sku.includes(q)) return 2;
            if (title.startsWith(q)) return 3;
            return 4;
          };
          return rank(a) - rank(b);
        })
        .slice(0, 10)
    : [];

  const missingEmployeeCount = saleCartItems.filter((item) => !item.employeeDocId).length;

  useEffect(() => {
    shortcutHandlersRef.current = {
      handleSettle: () => {
        if (!settlingBill && cartItems.length > 0 && isEditable) {
          void handleSettleBill();
        }
      },
      handleDraft: () => {
        if (cartItems.length > 0 && isEditable) {
          handleDraftBill();
        }
      },
      handleOpenExchange: () => {
        void handleOpenExchangeModal();
      },
      handleApplyFirstExchange: () => {
        if (customerAvailableExchanges.length > 0 && !appliedExchange) {
          handleSelectExchange(customerAvailableExchanges[0]);
        }
      },
      handleClear: () => {
        if (cartItems.length > 0 && isEditable) {
          handleClearCurrentBill();
        }
      },
      handlePaymentMode: (nextMode) => {
        selectPaymentMode(nextMode);
      },
      handleToggleReturnExchangeBar: () => {
        if (isEditable) {
          toggleReturnExchangeBar();
        }
      },
      handleSetReturnMode: (nextType) => {
        if (!isEditable) return;
        setShowReturnExchangeBar(true);
        handleSelectReturnOrExchangeEntryType(nextType);
      },
      handleFocusReasonDropdown: () => {
        if (!isEditable) return;
        if (!showReturnExchangeBar) {
          setShowReturnExchangeBar(true);
        }
        requestAnimationFrame(() => {
          reasonSelectRef.current?.focus();
        });
      },
      handleAddDiscModeAndFocus: (mode) => {
        if (!isEditable) return;
        handleAdditionalDiscountModeSwitch(mode);
        requestAnimationFrame(() => {
          additionalDiscountInputRef.current?.focus();
          additionalDiscountInputRef.current?.select();
        });
      },
      handleAutoFillSplitDiff: () => {
        if (paymentMethod !== "split") return;
        const allocated =
          (splitPayment.cash || 0) + (splitPayment.upi || 0) + (splitPayment.card || 0);
        const remaining = finalTotal - allocated;
        if (remaining !== 0) {
          setSplitPayment({
            ...splitPayment,
            cash: (splitPayment.cash || 0) + remaining,
          });
        }
      },
      handleRowStaffOpen: () => {
        if (cartItems.length === 0) return;
        const missingRow = saleCartItems.find((it) => !it.employeeDocId);
        const fallbackRow =
          cartItems[Math.min(selectedCartRowIndex, cartItems.length - 1)] || cartItems[0];
        const target = missingRow || fallbackRow;
        if (!target) return;
        const btn = document.getElementById(`pos-row-staff-trigger-${target.id}`);
        btn?.click();
      },
      handleRowQtyDelta: (delta) => {
        if (cartItems.length === 0 || !isEditable) return;
        const idx = Math.max(0, Math.min(selectedCartRowIndex, cartItems.length - 1));
        const target = cartItems[idx];
        if (!target) return;
        handleUpdateQuantity(target.id, target.quantity + delta);
      },
      handleRowDelete: () => {
        if (cartItems.length === 0 || !isEditable) return;
        const idx = Math.max(0, Math.min(selectedCartRowIndex, cartItems.length - 1));
        const target = cartItems[idx];
        if (!target) return;
        handleRemoveItem(target.id);
      },
    };
  });

  // POS global keyboard shortcuts for every action button, dropdown & input (avoids Sidebar Alt+ shortcuts & browser F5/F11)
  useEffect(() => {
    const onPosKeyDown = (e: KeyboardEvent) => {
      const hasOpenModal =
        showAddCustomerModal ||
        showCouponModal ||
        showExchangeModal ||
        showDraftsDrawer ||
        showShortcutsModal ||
        Boolean(pendingAmountProduct) ||
        Boolean(pendingApplyAllEmployee) ||
        Boolean(otpModalTargetDate);

      if (e.key === "Escape") {
        if (showShortcutsModal) setShowShortcutsModal(false);
        else if (otpModalTargetDate) setOtpModalTargetDate(null);
        else if (showExchangeModal) setShowExchangeModal(false);
        else if (showCouponModal) setShowCouponModal(false);
        else if (showDraftsDrawer) setShowDraftsDrawer(false);
        else if (pendingAmountProduct) setPendingAmountProduct(null);
        else if (showCustomerDropdown) setShowCustomerDropdown(false);
        else if (showProductDropdown) setShowProductDropdown(false);
        else if (showReturnExchangeBar) setShowReturnExchangeBar(false);
        return;
      }

      if (hasOpenModal) return;

      if (e.key === "F1") {
        e.preventDefault();
        setShowShortcutsModal((prev) => !prev);
        return;
      }
      if (e.key === "F2") {
        e.preventDefault();
        barcodeInputRef.current?.focus();
        barcodeInputRef.current?.select();
        return;
      }
      if (e.key === "F3") {
        e.preventDefault();
        setProductHighlightIdx(0);
        setShowProductDropdown(true);
        productSearchInputRef.current?.focus();
        productSearchInputRef.current?.select();
        return;
      }
      if (e.key === "F4") {
        e.preventDefault();
        if (e.shiftKey) {
          if (isEditable) setShowAddCustomerModal(true);
        } else {
          if (selectedCustomer) {
            setSelectedCustomer(null);
            setCustomerPhoneInput("");
          }
          setCustomerHighlightIdx(0);
          setShowCustomerDropdown(true);
          requestAnimationFrame(() => {
            customerSearchInputRef.current?.focus();
            customerSearchInputRef.current?.select();
          });
        }
        return;
      }
      if (e.key === "F5" && e.shiftKey) {
        e.preventDefault();
        shortcutHandlersRef.current.handleAutoFillSplitDiff();
        return;
      }
      if (e.key === "F6") {
        e.preventDefault();
        if (e.shiftKey) {
          shortcutHandlersRef.current.handleRowStaffOpen();
        } else {
          const staffBtn = document.getElementById("pos-default-staff-trigger");
          if (staffBtn) {
            staffBtn.click();
          }
        }
        return;
      }
      if (e.key === "F7") {
        e.preventDefault();
        if (e.shiftKey) {
          additionalDiscountInputRef.current?.focus();
          additionalDiscountInputRef.current?.select();
        } else {
          setShowCouponModal(true);
        }
        return;
      }
      if (e.key === "F8") {
        e.preventDefault();
        if (e.shiftKey) {
          shortcutHandlersRef.current.handleApplyFirstExchange();
        } else {
          shortcutHandlersRef.current.handleOpenExchange();
        }
        return;
      }
      if (e.key === "F9") {
        e.preventDefault();
        shortcutHandlersRef.current.handleDraft();
        return;
      }
      if (e.key === "F10") {
        e.preventDefault();
        if (e.shiftKey) {
          router.push("/sales");
        } else {
          setShowDraftsDrawer(true);
        }
        return;
      }
      if (e.key === "F12" || (e.shiftKey && e.key === "Enter") || (e.ctrlKey && e.key === "Enter")) {
        e.preventDefault();
        shortcutHandlersRef.current.handleSettle();
        return;
      }

      if (e.shiftKey && e.key === "Delete") {
        e.preventDefault();
        shortcutHandlersRef.current.handleRowDelete();
        return;
      }

      if (e.ctrlKey && !e.altKey && !e.metaKey) {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          setSelectedCartRowIndex((prev) =>
            cartItems.length === 0 ? 0 : Math.min(prev + 1, cartItems.length - 1)
          );
          return;
        }
        if (e.key === "ArrowUp") {
          e.preventDefault();
          setSelectedCartRowIndex((prev) => Math.max(prev - 1, 0));
          return;
        }
      }

      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const k = e.key.toLowerCase();
        if (k === "1") {
          e.preventDefault();
          shortcutHandlersRef.current.handlePaymentMode("cash");
        } else if (k === "2") {
          e.preventDefault();
          shortcutHandlersRef.current.handlePaymentMode("upi");
        } else if (k === "3") {
          e.preventDefault();
          shortcutHandlersRef.current.handlePaymentMode("card");
        } else if (k === "4") {
          e.preventDefault();
          shortcutHandlersRef.current.handlePaymentMode("split");
        } else if (k === "5") {
          e.preventDefault();
          paymentModeSelectRef.current?.focus();
        } else if (k === "6") {
          e.preventDefault();
          shortcutHandlersRef.current.handleSetReturnMode("return");
        } else if (k === "7") {
          e.preventDefault();
          shortcutHandlersRef.current.handleSetReturnMode("exchange");
        } else if (k === "8") {
          e.preventDefault();
          shortcutHandlersRef.current.handleFocusReasonDropdown();
        } else if (k === "9") {
          e.preventDefault();
          shortcutHandlersRef.current.handleAddDiscModeAndFocus("percent");
        } else if (k === "0") {
          e.preventDefault();
          shortcutHandlersRef.current.handleAddDiscModeAndFocus("rupees");
        } else if (k === "y") {
          e.preventDefault();
          const dateEl = billDateInputRef.current;
          if (dateEl) {
            dateEl.focus();
            try {
              (dateEl as HTMLInputElement & { showPicker?: () => void }).showPicker?.();
            } catch {
              // Browser doesn't support programmatic showPicker
            }
          }
        } else if (k === "n") {
          e.preventDefault();
          if (selectedCustomer) {
            setSelectedCustomer(null);
            setCustomerPhoneInput("");
          }
          requestAnimationFrame(() => {
            phoneInputRef.current?.focus();
            phoneInputRef.current?.select();
          });
        } else if (k === "z") {
          e.preventDefault();
          shortcutHandlersRef.current.handleToggleReturnExchangeBar();
        } else if (k === "j") {
          e.preventDefault();
          amountReceivedInputRef.current?.focus();
          amountReceivedInputRef.current?.select();
        } else if (k === "/") {
          e.preventDefault();
          billNotesRef.current?.focus();
        } else if (e.key === "=" || e.key === "+") {
          e.preventDefault();
          shortcutHandlersRef.current.handleRowQtyDelta(1);
        } else if (e.key === "-" || e.key === "_") {
          e.preventDefault();
          shortcutHandlersRef.current.handleRowQtyDelta(-1);
        } else if (k === "q") {
          e.preventDefault();
          if (isEditable) {
            setCameraError("");
            setCameraScannerOpen((prev) => !prev);
          }
        } else if (e.key === "Delete" || e.key === "Backspace") {
          e.preventDefault();
          shortcutHandlersRef.current.handleClear();
        }
      }
    };

    window.addEventListener("keydown", onPosKeyDown);
    return () => window.removeEventListener("keydown", onPosKeyDown);
  }, [
    isEditable,
    otpModalTargetDate,
    pendingAmountProduct,
    pendingApplyAllEmployee,
    showAddCustomerModal,
    showCouponModal,
    showDraftsDrawer,
    showExchangeModal,
    showShortcutsModal,
    showCustomerDropdown,
    showProductDropdown,
    showReturnExchangeBar,
    selectedCustomer,
    cartItems.length,
    router,
  ]);

  const isNonTodayDate = billDate !== getTodayLocalIso();
  const billDateDdmmyyyy = (() => {
    const parts = billDate.split("-");
    return parts.length === 3 ? `${parts[2]}${parts[1]}${parts[0]}` : billDate;
  })();

  const grossSubtotal = saleCartItems.reduce((acc, it) => {
    const lu =
      typeof it.listPrice === "number" && it.listPrice > it.price
        ? it.listPrice
        : it.price;
    return acc + lu * (Number(it.quantity) || 1);
  }, 0);
  const itemDiscountTotal = saleCartItems.reduce((acc, it) => {
    const q = Number(it.quantity) || 1;
    const lu =
      typeof it.listPrice === "number" && it.listPrice > it.price
        ? it.listPrice
        : it.price;
    return acc + Math.max(0, lu - it.price) * q + (Number(it.discount) || 0);
  }, 0);
  const discountableUnitCount = saleCartItems.reduce(
    (acc, it) =>
      acc + (it.discountable && !it.manualAdditionalDiscount ? Math.max(1, Number(it.quantity) || 1) : 0),
    0
  );
  const customerDiscountVal = appliedCoupon?.type === "customer" ? discountAmount : 0;
  const couponDiscountVal = appliedCoupon?.type === "customer" ? 0 : discountAmount;
  const totalDiscountSaved =
    itemDiscountTotal + additionalDiscountTotal + customerDiscountVal + couponDiscountVal;
  const roundOffVal = Number((finalTotal - netPayableSubtotal).toFixed(2));
  const parsedAmountReceived =
    amountReceivedInput.trim() === "" ? finalTotal : Number(amountReceivedInput);
  const safeAmountReceived = Number.isFinite(parsedAmountReceived)
    ? parsedAmountReceived
    : finalTotal;
  const balanceChange = Number((safeAmountReceived - finalTotal).toFixed(2));

  return (
    <div className="flex flex-1 flex-col lg:h-full bg-[#f3f5f8] font-sans text-[#0f172a] select-none lg:overflow-hidden">
      <Toast toast={toast} onClose={() => setToast(null)} />

      {/* Top Classic Copper Window Title Bar */}
      <div className="border-b border-[#96410f] bg-[#b85418] text-white px-3 sm:px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex h-7 w-7 items-center justify-center rounded-[3px] border border-[#cbd5e1] bg-white text-[#b85418] shrink-0">
            <ShoppingCart className="h-4 w-4" />
          </div>
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <h1 className="text-sm sm:text-[15px] font-medium text-white tracking-tight truncate">
              Sales Invoice (Retail Billing / POS)
            </h1>
            <span className="rounded-[3px] border border-[#d67a42] bg-[#9e4510] px-2 py-0.5 text-[10px] font-mono font-medium text-white">
              {cartItems.length} {cartItems.length === 1 ? "Line" : "Lines"} • {totalQuantity} Units
            </span>
            {loading && (
              <span className="rounded-[3px] border border-[#d67a42] bg-[#9e4510] px-2 py-0.5 text-[10px] font-mono font-medium text-white animate-pulse">
                Syncing catalog...
              </span>
            )}
            {activeDraftId && (
              <span className="rounded-[3px] border border-[#e7ce7e] bg-[#fcf3cf] px-2 py-0.5 text-[10px] font-mono font-medium text-[#78350f]">
                DRAFT: {activeDraftId}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowShortcutsModal(true)}
            className="inline-flex items-center gap-1.5 rounded-[3px] border border-[#cbd5e1] bg-white px-2.5 py-1 text-[11px] font-medium text-[#0f172a] hover:bg-[#f1f5f9] cursor-pointer transition-colors"
            title="View All POS Keyboard Shortcuts (F1)"
          >
            <Keyboard className="h-3.5 w-3.5 text-[#b85418]" />
            <span className="hidden sm:inline">Shortcuts</span>
            <kbd className="rounded-[3px] bg-[#f3f5f8] border border-[#cbd5e1] px-1 text-[9px] font-mono text-[#334155]">
              F1
            </kbd>
          </button>

          {isEditable && (
            <button
              type="button"
              onClick={() => {
                unlockScanAudio();
                setCameraError("");
                setCameraScannerOpen((prev) => !prev);
              }}
              className={`inline-flex items-center gap-1.5 rounded-[3px] border px-2.5 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
                cameraScannerOpen
                  ? "border-[#e2b4b4] bg-[#f6dfe1] text-[#8b1e2b] hover:bg-[#f0cdd0]"
                  : "border-[#cbd5e1] bg-white text-[#0f172a] hover:bg-[#f1f5f9]"
              }`}
              title="Toggle Camera Barcode Scanner (Alt+Q)"
            >
              {cameraScannerOpen ? <X className="h-3.5 w-3.5" /> : <Camera className="h-3.5 w-3.5 text-[#b85418]" />}
              <span className="hidden sm:inline">{cameraScannerOpen ? "Close Cam" : "Camera Scan"}</span>
              <kbd className="hidden md:inline rounded-[3px] bg-[#f3f5f8] border border-[#cbd5e1] px-1 text-[9px] font-mono text-[#334155]">
                Alt+Q
              </kbd>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowDraftsDrawer(true)}
            className="inline-flex items-center gap-1.5 rounded-[3px] border border-[#cbd5e1] bg-white px-2.5 py-1 text-[11px] font-medium text-[#0f172a] hover:bg-[#f1f5f9] cursor-pointer transition-colors"
            title="Open Parked Drafts (F10)"
          >
            <FolderOpen className="h-3.5 w-3.5 text-[#b85418]" />
            <span>Drafts</span>
            {draftedBills.length > 0 && (
              <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-[#b85418] px-1 text-[10px] font-mono font-medium text-white">
                {draftedBills.length}
              </span>
            )}
            <kbd className="hidden sm:inline rounded-[3px] bg-[#f3f5f8] border border-[#cbd5e1] px-1 text-[9px] font-mono text-[#334155]">
              F10
            </kbd>
          </button>

          <Link
            href="/sales"
            className="inline-flex items-center gap-1.5 rounded-[3px] border border-[#cbd5e1] bg-white px-2.5 py-1 text-[11px] font-medium text-[#0f172a] hover:bg-[#f1f5f9] cursor-pointer transition-colors"
            title="Open Sales Ledger (Shift+F10)"
          >
            <FileText className="h-3.5 w-3.5 text-[#b85418]" />
            <span>Sales Ledger</span>
            <kbd className="hidden md:inline rounded-[3px] bg-[#f3f5f8] border border-[#cbd5e1] px-1 text-[9px] font-mono text-[#334155]">
              ⇧F10
            </kbd>
          </Link>
        </div>
      </div>

      {/* Invoice Metadata Header Form */}
      <div className="px-3 pt-2 shrink-0">
        <div className="rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-2 space-y-2">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-x-5 gap-y-2 text-xs">
            {/* Column 1 Row 1: Invoice No */}
            <div className="flex items-center gap-2">
              <label className="w-24 shrink-0 font-medium text-[#991b1b] flex items-center justify-between">
                <span className="inline-flex items-center gap-1">
                  <span className="text-[10px]">&#9656;</span>
                  <span>Invoice No</span>
                </span>
                <span>:</span>
              </label>
              <div className="flex flex-1 items-center gap-1 min-w-0">
                <div className="flex-1 h-7 rounded-[3px] border border-[#cbd5e1] bg-[#f8fafc] px-2.5 flex items-center font-mono text-xs font-medium text-[#0f172a] truncate">
                  {activeDraftId ? activeDraftId : `AUTO-${billDateDdmmyyyy}`}
                </div>
                <button
                  type="button"
                  onClick={() => setShowDraftsDrawer(true)}
                  title="Open Drafted Bills (F10)"
                  className="h-7 w-7 shrink-0 rounded-[3px] border border-[#cbd5e1] bg-[#f4f5f7] hover:bg-[#eef7fc] text-[#334155] font-medium text-xs flex items-center justify-center cursor-pointer"
                >
                  ...
                </button>
              </div>
            </div>

            {/* Column 2 Row 1: Billing Date */}
            <div className="flex items-center gap-2">
              <label className="w-20 xl:w-24 shrink-0 font-medium text-[#991b1b] flex items-center justify-between">
                <span className="inline-flex items-center gap-1">
                  <span className="text-[10px]">&#9656;</span>
                  <span>Date</span>
                  <kbd className="rounded-[2px] border border-[#cbd5e1] bg-[#f4f5f7] px-1 text-[8.5px] font-mono text-[#475569]">
                    Alt+Y
                  </kbd>
                </span>
                <span>:</span>
              </label>
              <div
                className={`flex flex-1 items-center gap-1.5 h-7 rounded-[3px] border px-2 ${
                  isNonTodayDate
                    ? "border-[#e7ce7e] bg-[#fcf3cf] text-[#78350f]"
                    : "border-[#cbd5e1] bg-white text-[#0f172a]"
                }`}
              >
                <Calendar className="h-3.5 w-3.5 text-[#b85418] shrink-0" />
                <input
                  ref={billDateInputRef}
                  type="date"
                  value={billDate}
                  onChange={(e) => void handleBillDateChange(e.target.value)}
                  disabled={!isEditable}
                  className="flex-1 min-w-0 bg-transparent font-mono text-xs font-medium focus:outline-hidden cursor-pointer"
                  title={
                    isAdmin
                      ? "Super Admin: select any billing date without OTP [Alt+Y]"
                      : "Staff: changing away from today's date requires Admin Email OTP [Alt+Y]"
                  }
                />
                {isAdmin ? (
                  <span className="rounded-[3px] bg-[#ddf7ec] border border-[#99d8b5] px-1 text-[9px] font-mono font-medium text-[#0e6b4c] shrink-0">
                    ADMIN
                  </span>
                ) : isNonTodayDate && verifiedOtpDate === billDate ? (
                  <span className="rounded-[3px] bg-[#ddf7ec] border border-[#99d8b5] px-1 text-[9px] font-mono font-medium text-[#0e6b4c] shrink-0">
                    OTP OK
                  </span>
                ) : !isNonTodayDate ? (
                  <span className="rounded-[3px] bg-[#f4f5f7] border border-[#cbd5e1] px-1 text-[9px] font-mono font-medium text-[#475569] shrink-0">
                    TODAY
                  </span>
                ) : (
                  <Lock className="h-3 w-3 text-[#78350f] shrink-0" />
                )}
              </div>
            </div>

            {/* Column 3 Row 1: Default Staff Code / Salesperson */}
            <div className="flex items-center gap-2">
              <label className="w-24 shrink-0 font-medium text-[#991b1b] flex items-center justify-between">
                <span className="inline-flex items-center gap-1">
                  <span>Staff Code</span>
                  <kbd className="rounded-[2px] border border-[#cbd5e1] bg-[#f4f5f7] px-1 text-[8.5px] font-mono text-[#475569]">
                    F6
                  </kbd>
                </span>
                <span>:</span>
              </label>
              <div className="flex-1 min-w-0">
                <SearchableDropdown
                  size="sm"
                  allowClear
                  triggerId="pos-default-staff-trigger"
                  className="w-full"
                  minMenuWidth={180}
                  placeholder="Default Staff Code [F6]..."
                  searchPlaceholder="Search employee code..."
                  value={defaultEmployeeDocId}
                  onChange={handleDefaultEmployeeChange}
                  options={employees.map((emp) => ({
                    value: emp.id,
                    label: emp.employeeId || emp.id,
                  }))}
                  triggerClassName="h-7! py-0.5! border-[#cbd5e1]! rounded-[3px]! font-mono font-medium text-xs!"
                />
              </div>
            </div>

            {/* Column 1 Row 2: Customer */}
            <div className="flex items-center gap-2 relative">
              <label className="w-24 shrink-0 font-medium text-[#991b1b] flex items-center justify-between">
                <span className="inline-flex items-center gap-1">
                  <span>Customer</span>
                  <kbd className="rounded-[2px] border border-[#cbd5e1] bg-[#f4f5f7] px-1 text-[8.5px] font-mono text-[#475569]">
                    F4
                  </kbd>
                </span>
                <span>:</span>
              </label>
              <div className="flex flex-1 items-center gap-1 min-w-0 relative">
                {selectedCustomer ? (
                  <div className="flex flex-1 items-center justify-between h-7 rounded-[3px] border border-[#99d8b5] bg-[#ddf7ec] px-2 min-w-0">
                    <span className="text-xs font-medium text-[#0e6b4c] truncate">
                      {selectedCustomer.customerName}
                      {selectedCustomer.customerCode ? ` (${selectedCustomer.customerCode})` : ""}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCustomer(null);
                        setCustomerPhoneInput("");
                      }}
                      className="text-[#0e6b4c] hover:text-[#0f172a] ml-1 shrink-0 cursor-pointer"
                      title="Clear selected customer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <div className="relative flex-1 min-w-0">
                    <input
                      ref={customerSearchInputRef}
                      type="text"
                      placeholder="Walk-in / Search customer... [F4]"
                      value={customerSearchQuery}
                      onChange={(e) => {
                        setCustomerSearchQuery(e.target.value);
                        setCustomerHighlightIdx(0);
                        setShowCustomerDropdown(true);
                      }}
                      onFocus={() => {
                        setCustomerHighlightIdx(0);
                        setShowCustomerDropdown(true);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "ArrowDown") {
                          e.preventDefault();
                          setShowCustomerDropdown(true);
                          setCustomerHighlightIdx((prev) =>
                            filteredCustomers.length === 0
                              ? 0
                              : Math.min(prev + 1, filteredCustomers.length - 1)
                          );
                        } else if (e.key === "ArrowUp") {
                          e.preventDefault();
                          setCustomerHighlightIdx((prev) => Math.max(prev - 1, 0));
                        } else if (e.key === "Enter" && filteredCustomers.length > 0) {
                          e.preventDefault();
                          const picked =
                            filteredCustomers[
                              Math.min(customerHighlightIdx, filteredCustomers.length - 1)
                            ] || filteredCustomers[0];
                          setSelectedCustomer(picked);
                          setCustomerPhoneInput(picked.mobile || "");
                          setCustomerSearchQuery("");
                          setShowCustomerDropdown(false);
                        } else if (e.key === "Escape") {
                          setShowCustomerDropdown(false);
                        }
                      }}
                      className="w-full h-7 rounded-[3px] border border-[#cbd5e1] bg-white px-2 pr-6 text-xs text-[#0f172a] placeholder:text-[#64748b] focus:border-[#0284c7] focus:outline-hidden"
                    />
                    {customerSearchQuery && (
                      <button
                        type="button"
                        onClick={() => {
                          setCustomerSearchQuery("");
                          setShowCustomerDropdown(false);
                        }}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[#64748b] hover:text-[#0f172a] cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    if (selectedCustomer) {
                      setSelectedCustomer(null);
                      setShowCustomerDropdown(true);
                    } else {
                      setShowCustomerDropdown((prev) => !prev);
                      customerSearchInputRef.current?.focus();
                    }
                  }}
                  title="Browse customers [F4]"
                  className="h-7 w-7 shrink-0 rounded-[3px] border border-[#cbd5e1] bg-[#f4f5f7] hover:bg-[#eef7fc] text-[#334155] font-medium text-xs flex items-center justify-center cursor-pointer"
                >
                  ...
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddCustomerModal(true)}
                  disabled={!isEditable}
                  title="Add New Customer [Shift+F4]"
                  className="h-7 px-1.5 shrink-0 rounded-[3px] border border-[#99d8b5] bg-[#eefcf3] hover:bg-[#ddf7ec] text-[#157444] flex items-center gap-0.5 disabled:opacity-40 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5 stroke-[2]" />
                  <kbd className="hidden sm:inline text-[8.5px] font-mono text-[#0e6b4c]">⇧F4</kbd>
                </button>

                {/* Customer Search Dropdown */}
                {showCustomerDropdown && !selectedCustomer && (
                  <div className="absolute left-0 right-0 top-8 z-50 rounded-[3px] border border-[#cbd5e1] bg-white shadow-lg max-h-56 overflow-y-auto divide-y divide-[#e2e8f0]">
                    {filteredCustomers.length > 0 ? (
                      <>
                        {filteredCustomers.map((c, cIdx) => (
                          <button
                            key={c.id}
                            type="button"
                            onMouseEnter={() => setCustomerHighlightIdx(cIdx)}
                            onClick={() => {
                              setSelectedCustomer(c);
                              setCustomerPhoneInput(c.mobile || "");
                              setCustomerSearchQuery("");
                              setShowCustomerDropdown(false);
                            }}
                            className={`w-full text-left px-2.5 py-2 transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                              cIdx === customerHighlightIdx ? "bg-[#eef7fc]" : "hover:bg-[#eef7fc]"
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-[#0f172a] truncate">
                                {c.customerName}
                              </div>
                              <div className="text-[10px] font-mono text-[#64748b]">
                                {c.mobile} {c.customerCode ? `• ${c.customerCode}` : ""}
                              </div>
                            </div>
                            <span className="text-[10px] text-[#157444] font-medium shrink-0">
                              {c.group || "Retail"}
                            </span>
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => {
                            setShowCustomerDropdown(false);
                            setShowAddCustomerModal(true);
                          }}
                          className="w-full text-left px-2.5 py-2 bg-[#eefcf3] hover:bg-[#ddf7ec] text-[11px] font-medium text-[#157444] flex items-center gap-1.5 cursor-pointer"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>Add New Customer [Shift+F4]</span>
                        </button>
                      </>
                    ) : (
                      <div className="p-3 text-center space-y-2">
                        <div className="text-[11px] text-[#64748b]">
                          No customer found for &ldquo;{customerSearchQuery}&rdquo;
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setShowCustomerDropdown(false);
                            setShowAddCustomerModal(true);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-[3px] border border-[#14532d] bg-[#15803d] px-3 py-1.5 text-[11px] font-medium text-white hover:bg-[#166534] cursor-pointer"
                        >
                          <UserPlus className="h-3.5 w-3.5" />
                          <span>Add Customer</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Column 2 Row 2: Phone */}
            <div className="flex items-center gap-2">
              <label className="w-20 xl:w-24 shrink-0 font-medium text-[#991b1b] flex items-center justify-between">
                <span className="inline-flex items-center gap-1">
                  <span>Phone</span>
                  <kbd className="rounded-[2px] border border-[#cbd5e1] bg-[#f4f5f7] px-1 text-[8.5px] font-mono text-[#475569]">
                    Alt+N
                  </kbd>
                </span>
                <span>:</span>
              </label>
              <div className="flex flex-1 items-center h-7 rounded-[3px] border border-[#cbd5e1] bg-[#f8fafc] px-2 min-w-0">
                <Phone className="h-3 w-3 text-[#64748b] mr-1.5 shrink-0" />
                {selectedCustomer ? (
                  <span className="font-mono text-xs font-medium text-[#0f172a] truncate">
                    {selectedCustomer.mobile || "No mobile"}
                  </span>
                ) : (
                  <input
                    ref={phoneInputRef}
                    type="tel"
                    placeholder="Enter mobile or search... [Alt+N]"
                    value={customerPhoneInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCustomerPhoneInput(val);
                      setCustomerSearchQuery(val);
                      setCustomerHighlightIdx(0);
                      setShowCustomerDropdown(Boolean(val.trim()));
                    }}
                    className="w-full bg-transparent font-mono text-xs text-[#0f172a] placeholder:text-[#64748b] focus:outline-hidden"
                  />
                )}
              </div>
            </div>

            {/* Column 3 Row 2: Payment Mode Select */}
            <div className="flex items-center gap-2">
              <label className="w-24 shrink-0 font-medium text-[#991b1b] flex items-center justify-between">
                <span className="inline-flex items-center gap-1">
                  <span>Payment</span>
                  <kbd className="rounded-[2px] border border-[#cbd5e1] bg-[#f4f5f7] px-1 text-[8.5px] font-mono text-[#475569]">
                    Alt+5
                  </kbd>
                </span>
                <span>:</span>
              </label>
              <select
                ref={paymentModeSelectRef}
                value={paymentMethod}
                onChange={(e) =>
                  selectPaymentMode(e.target.value as "cash" | "upi" | "card" | "split")
                }
                title="Focus Payment Dropdown [Alt+5] or Alt+1..4 directly"
                className="flex-1 h-7 rounded-[3px] border border-[#cbd5e1] bg-white px-2 text-xs font-medium text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden cursor-pointer"
              >
                <option value="cash">Cash (Alt+1)</option>
                <option value="upi">UPI (Alt+2)</option>
                <option value="card">Card (Alt+3)</option>
                <option value="split">Split Tender (Alt+4)</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Main Split Workspace: Left Product/Cart Grid + Right Bill Summary & Payment */}
      <div className="flex-1 flex flex-col lg:flex-row gap-2.5 px-3 py-2.5 lg:min-h-0 lg:overflow-hidden">
        {/* ================= LEFT SIDE: SCANNER BAR + SPREADSHEET LINE ITEMS ================= */}
        <div className="flex-1 flex flex-col gap-2.5 min-w-0 lg:min-h-0">
          {/* Live Camera Barcode Scanner Panel (when toggled via button or Alt+Q) */}
          {cameraScannerOpen && (
            <div className="rounded-md border border-[#b6cae0] bg-zinc-950 overflow-hidden shadow-xs shrink-0">
              <div className="relative h-[150px] w-full overflow-hidden bg-zinc-950 flex items-center justify-center">
                <div
                  id="pos-mobile-barcode-reader"
                  className="w-full max-w-md shrink-0 bg-zinc-950"
                />
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-6">
                  <div className="w-full max-w-md h-[2px] bg-emerald-400/80 shadow-[0_0_8px_rgba(52,211,153,0.9)] rounded-full" />
                </div>
                <div className="pointer-events-none absolute top-1.5 left-2 right-2 flex items-center justify-between text-[10px] font-mono text-white/90">
                  <span className="inline-flex items-center gap-1 rounded bg-black/55 px-1.5 py-0.5">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    <span>CAMERA READY</span>
                  </span>
                  <span className="inline-flex items-center gap-1 rounded bg-black/55 px-1.5 py-0.5 text-emerald-300">
                    <Volume2 className="h-2.5 w-2.5" />
                    <span>BEEP</span>
                  </span>
                </div>
              </div>
              {lastCameraScan && (
                <div className="px-2.5 py-1 bg-emerald-950/90 border-t border-emerald-800/60 text-[11px] text-emerald-200 flex items-center gap-1.5 truncate">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                  <span className="truncate">Added: {lastCameraScan}</span>
                </div>
              )}
              {cameraError && (
                <div className="px-2.5 py-1.5 bg-rose-950/90 border-t border-rose-800/60 text-[11px] text-rose-200">
                  {cameraError}
                </div>
              )}
            </div>
          )}

          {/* Product / Barcode Scanner Bar + Inline Add Return / Exchange */}
          <div className="rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-2 space-y-2 shrink-0">
            <div className="flex flex-col xl:flex-row items-stretch xl:items-center gap-2">
              <div className="flex flex-1 flex-col sm:flex-row items-stretch sm:items-center gap-2 min-w-0">
                <label className="text-xs font-medium text-[#991b1b] whitespace-nowrap shrink-0">
                  Product / Barcode :
                </label>

                <form
                  onSubmit={handleBarcodeSubmit}
                  className="flex flex-1 items-center gap-1.5 min-w-0"
                >
                  <div className="relative flex-1 min-w-0">
                    <input
                      ref={barcodeInputRef}
                      type="text"
                      placeholder={
                        activeEntryMode === "return"
                          ? "Scan barcode to LESS Return item [F2]..."
                          : activeEntryMode === "exchange"
                            ? "Scan barcode to LESS Exchange item [F2]..."
                            : "Scan barcode / enter code [F2]..."
                      }
                      value={barcodeInput}
                      onChange={(e) => setBarcodeInput(e.target.value)}
                      className={`w-full h-8 rounded-[3px] border pl-2.5 pr-8 text-xs font-mono font-medium text-[#0f172a] placeholder:text-[#64748b] focus:bg-white focus:outline-hidden transition-colors ${
                        activeEntryMode === "return"
                          ? "border-[#e2b4b4] bg-[#fdf2f2] focus:border-[#8b1e2b]"
                          : activeEntryMode === "exchange"
                            ? "border-[#c7cbe8] bg-[#eef2ff] focus:border-[#312e81]"
                            : "border-[#99d8b5] bg-[#ecf8f1] focus:border-[#15803d]"
                      }`}
                    />
                    <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[9.5px] font-mono text-[#475569]">
                      F2
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      unlockScanAudio();
                      setCameraError("");
                      setCameraScannerOpen((prev) => !prev);
                    }}
                    title="Toggle Camera Barcode Scanner [Alt+Q]"
                    className="h-8 w-8 shrink-0 rounded-[3px] border border-[#cbd5e1] bg-[#f4f5f7] hover:bg-[#eef7fc] text-[#334155] flex items-center justify-center cursor-pointer"
                  >
                    <Barcode className="h-4 w-4 text-[#0f172a]" />
                  </button>

                  <button
                    type="submit"
                    disabled={scanningBarcode}
                    className={`h-8 px-3 shrink-0 rounded-[3px] border disabled:opacity-60 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      activeEntryMode === "return"
                        ? "border-[#7f1d1d] bg-[#991b1b] hover:bg-[#7f1d1d]"
                        : activeEntryMode === "exchange"
                          ? "border-[#312e81] bg-[#4338ca] hover:bg-[#3730a3]"
                          : "border-[#14532d] bg-[#15803d] hover:bg-[#166534]"
                    }`}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>
                      {scanningBarcode
                        ? "Finding..."
                        : activeEntryMode === "return"
                          ? "Add Return"
                          : activeEntryMode === "exchange"
                            ? "Add Exch"
                            : "Add (Enter)"}
                    </span>
                  </button>
                </form>
              </div>

              {/* Quick Manual Product / Short Code / SKU Search */}
              <div className="relative w-full xl:w-56 shrink-0">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#64748b]" />
                <input
                  ref={productSearchInputRef}
                  type="text"
                  placeholder={
                    showReturnExchangeBar
                      ? `Custom ${scanEntryMode} item... [F3]`
                      : "Search item / SC / SKU... [F3]"
                  }
                  value={productSearchQuery}
                  onChange={(e) => {
                    setProductSearchQuery(e.target.value);
                    setProductHighlightIdx(0);
                    setShowProductDropdown(true);
                  }}
                  onFocus={() => {
                    setProductHighlightIdx(0);
                    setShowProductDropdown(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setShowProductDropdown(true);
                      setProductHighlightIdx((prev) =>
                        filteredProducts.length === 0
                          ? 0
                          : Math.min(prev + 1, filteredProducts.length - 1)
                      );
                    } else if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setProductHighlightIdx((prev) => Math.max(prev - 1, 0));
                    } else if (e.key === "Enter" && filteredProducts.length > 0) {
                      e.preventDefault();
                      const picked =
                        filteredProducts[
                          Math.min(productHighlightIdx, filteredProducts.length - 1)
                        ] || filteredProducts[0];
                      openAmountPromptForProduct(picked);
                    } else if (e.key === "Escape") {
                      setShowProductDropdown(false);
                    }
                  }}
                  className="w-full h-8 rounded-[3px] border border-[#cbd5e1] bg-white pl-8 pr-8 text-xs text-[#0f172a] placeholder:text-[#64748b] focus:border-[#0284c7] focus:outline-hidden transition-colors"
                />
                <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[9.5px] font-mono text-[#64748b]">
                  F3
                </span>

                {showProductDropdown && filteredProducts.length > 0 && (
                  <div className="absolute left-0 right-0 top-9 z-50 rounded-[3px] border border-[#cbd5e1] bg-white shadow-lg max-h-60 overflow-y-auto divide-y divide-[#e2e8f0]">
                    {filteredProducts.map((p, pIdx) => (
                      <div
                        key={p.id}
                        onMouseEnter={() => setProductHighlightIdx(pIdx)}
                        onClick={() => openAmountPromptForProduct(p)}
                        className={`p-2.5 cursor-pointer transition-colors flex items-center justify-between ${
                          pIdx === productHighlightIdx ? "bg-[#eef7fc]" : "hover:bg-[#eef7fc]"
                        }`}
                      >
                        <div className="min-w-0 pr-2">
                          <div className="text-xs font-medium text-[#0f172a] truncate">
                            {(p.shortcode || p.sku) ? (
                              <>
                                <span className="font-mono text-[#b85418]">
                                  {p.shortcode || p.sku}
                                </span>
                                <span className="text-[#94a3b8]"> — </span>
                              </>
                            ) : null}
                            {p.title}
                          </div>
                          <div className="text-[10px] text-[#64748b] font-mono truncate">
                            {p.shortcode && p.sku ? `SKU: ${p.sku} • ` : ""}
                            {p.barcode ? `BC: ${p.barcode} • ` : ""}
                            {p.categoryName || "General"}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-[11px] font-medium text-[#0e6b4c]">
                            {(p.salePrice || p.listPrice) ? `₹${p.salePrice || p.listPrice}` : "Enter ₹"}
                          </div>
                          <div className="text-[9px] text-[#64748b]">Select</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Toggle Inline Return / Exchange Item Entry */}
              <button
                type="button"
                disabled={!isEditable}
                onClick={toggleReturnExchangeBar}
                className={`h-8 px-2.5 shrink-0 rounded-[3px] border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50 ${
                  showReturnExchangeBar
                    ? "border-[#7f1d1d] bg-[#991b1b] text-white hover:bg-[#7f1d1d]"
                    : "border-[#c97a7e] bg-[#fdf2f2] text-[#8b1e2b] hover:bg-[#f6dfe1]"
                }`}
                title="Scan or pick custom items to deduct as Return / Exchange [Alt+Z]"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
                <span>{showReturnExchangeBar ? "Back to Sale Scan" : "Add Return / Exchange"}</span>
                <kbd
                  className={`rounded-[2px] border px-1 text-[8.5px] font-mono ${
                    showReturnExchangeBar
                      ? "border-[#e2b4b4]/40 bg-black/20 text-white"
                      : "border-[#e2b4b4] bg-white text-[#8b1e2b]"
                  }`}
                >
                  Alt+Z
                </kbd>
              </button>
            </div>

            {showReturnExchangeBar && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-dashed border-[#cbd5e1] text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-medium text-[#8b1e2b]">
                    Deduction Entry Type :
                  </span>
                  <div className="inline-flex items-center gap-1.5" role="radiogroup" aria-label="Return or Exchange entry type">
                    <label
                      className={`inline-flex items-center gap-1 rounded-[3px] border px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                        scanEntryMode === "return"
                          ? "border-[#c97a7e] bg-[#f6dfe1] text-[#8b1e2b]"
                          : "border-[#cbd5e1] bg-[#f8fafc] text-[#334155] hover:bg-[#fdf2f2]"
                      }`}
                      title="Select Return Mode [Alt+6]"
                    >
                      <input
                        type="radio"
                        name="pos-inline-ret-exch-mode"
                        checked={scanEntryMode === "return"}
                        onChange={() => handleSelectReturnOrExchangeEntryType("return")}
                        className="h-3 w-3 accent-[#8b1e2b] cursor-pointer"
                      />
                      <span>Return (-)</span>
                      <kbd className="rounded-[2px] border border-[#e2b4b4] bg-white px-1 text-[8.5px] font-mono text-[#8b1e2b]">
                        Alt+6
                      </kbd>
                    </label>
                    <label
                      className={`inline-flex items-center gap-1 rounded-[3px] border px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                        scanEntryMode === "exchange"
                          ? "border-[#9fa6e0] bg-[#e6e8fa] text-[#312e81]"
                          : "border-[#cbd5e1] bg-[#f8fafc] text-[#334155] hover:bg-[#eef2ff]"
                      }`}
                      title="Select Exchange Mode [Alt+7]"
                    >
                      <input
                        type="radio"
                        name="pos-inline-ret-exch-mode"
                        checked={scanEntryMode === "exchange"}
                        onChange={() => handleSelectReturnOrExchangeEntryType("exchange")}
                        className="h-3 w-3 accent-[#312e81] cursor-pointer"
                      />
                      <span>Exchange (-)</span>
                      <kbd className="rounded-[2px] border border-[#c7cbe8] bg-white px-1 text-[8.5px] font-mono text-[#312e81]">
                        Alt+7
                      </kbd>
                    </label>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <label className="text-[11px] font-medium text-[#475569] inline-flex items-center gap-1">
                      <span>Reason</span>
                      <kbd className="rounded-[2px] border border-[#cbd5e1] bg-[#f4f5f7] px-1 text-[8.5px] font-mono text-[#475569]">
                        Alt+8
                      </kbd>
                      <span>:</span>
                    </label>
                    <select
                      ref={reasonSelectRef}
                      value={returnReason}
                      onChange={(e) => setReturnReason(e.target.value)}
                      title="Focus Reason Dropdown [Alt+8]"
                      className="h-6 rounded-[3px] border border-[#cbd5e1] bg-white px-2 text-[11px] text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden cursor-pointer"
                    >
                      {(scanEntryMode === "exchange" ? EXCHANGE_REASONS : RETURN_REASONS).map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className="hidden sm:inline text-[10.5px] text-[#475569]">
                    Scan barcode [F2] or search custom item [F3] to add less
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setShowReturnExchangeBar(false);
                      barcodeInputRef.current?.focus();
                    }}
                    className="h-6 rounded-[3px] border border-[#99d8b5] bg-[#ddf7ec] hover:bg-[#c8f2df] px-2 text-[10.5px] font-medium text-[#0e6b4c] inline-flex items-center gap-1 cursor-pointer"
                    title="Return to Sale Scan [Alt+Z / Esc]"
                  >
                    <span>Done (Sale Mode)</span>
                    <kbd className="rounded-[2px] border border-[#99d8b5] bg-white px-1 text-[8.5px] font-mono text-[#0e6b4c]">
                      Alt+Z
                    </kbd>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Spreadsheet-Style Cart Items Table — #83c7ed Sky Cyan header & #949da8 Slate floor */}
          <div className="flex-1 flex flex-col rounded-[3px] border border-[#cbd5e1] bg-[#949da8] overflow-hidden min-h-[250px] lg:min-h-0">
            <div className="flex-1 overflow-auto bg-[#949da8]">
              <table className="w-full border-collapse text-xs min-w-[890px]">
                <thead className="sticky top-0 z-10 bg-[#83c7ed] border-b border-[#60acd6] text-[#0f172a]">
                  <tr>
                    <th className="w-11 px-2 py-2 text-center font-medium border-r border-[#6eb8e1]">
                      S.No
                    </th>
                    <th className="w-36 px-2.5 py-2 text-left font-medium border-r border-[#6eb8e1]">
                      Barcode / SC
                    </th>
                    <th className="px-2.5 py-2 text-left font-medium border-r border-[#6eb8e1]">
                      Product Name
                    </th>
                    <th className="w-32 px-2 py-2 text-left font-medium border-r border-[#6eb8e1]">
                      Staff Code <kbd className="rounded-[2px] border border-[#6eb8e1] bg-white/80 px-1 text-[8.5px] font-mono text-[#0f172a]">⇧F6</kbd>
                    </th>
                    <th className="w-24 px-2 py-2 text-center font-medium border-r border-[#6eb8e1]" title="Use Alt+= / Alt+- on active row">
                      Qty <span className="text-[9px] font-mono font-normal opacity-80">[Alt±]</span>
                    </th>
                    <th className="w-20 px-2.5 py-2 text-right font-medium border-r border-[#6eb8e1]">
                      MRP
                    </th>
                    <th className="w-20 px-2.5 py-2 text-right font-medium border-r border-[#6eb8e1]">
                      Rate
                    </th>
                    <th className="w-16 px-2 py-2 text-right font-medium border-r border-[#6eb8e1]">
                      Disc
                    </th>
                    <th className="w-32 px-2 py-2 text-right font-medium border-r border-[#6eb8e1]">
                      Add. Dis (% / ₹)
                    </th>
                    <th className="w-24 px-2.5 py-2 text-right font-medium border-r border-[#6eb8e1]">
                      Amount
                    </th>
                    <th className="w-12 px-1.5 py-2 text-center font-medium" title="Delete selected row [Shift+Del]">
                      Del
                    </th>
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-[#dbe6f0]">
                  {cartItems.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="bg-white py-12 px-6 text-center">
                        <div className="mx-auto max-w-md flex flex-col items-center">
                          <div className="h-11 w-11 rounded-[3px] bg-[#eef7fc] border border-[#cbd5e1] flex items-center justify-center text-[#0284c7] mb-2.5">
                            <Scan className="h-5 w-5" />
                          </div>
                          <div className="text-xs font-medium text-[#0f172a]">
                            Scan Barcode or Search Item Above to Start Billing
                          </div>
                          <p className="text-[11px] text-[#64748b] mt-1">
                            Press <kbd className="rounded-[3px] border border-[#cbd5e1] bg-[#f4f5f7] px-1 font-mono text-[10px]">F2</kbd> to scan barcode, or <kbd className="rounded-[3px] border border-[#cbd5e1] bg-[#f4f5f7] px-1 font-mono text-[10px]">F3</kbd> to search products by Short Code / Name.
                          </p>
                          {products.length > 0 && (
                            <div className="mt-3 flex flex-wrap justify-center gap-1.5">
                              {products.slice(0, 3).map((p) => (
                                <button
                                  key={p.id}
                                  type="button"
                                  onClick={() => openAmountPromptForProduct(p)}
                                  className="rounded-[3px] border border-[#cbd5e1] bg-[#eef7fc] px-2.5 py-1 text-[11px] font-medium text-[#0f172a] hover:bg-[#dff1fb] cursor-pointer transition-colors"
                                >
                                  + {p.shortcode ? `[${p.shortcode}] ` : ""}
                                  {p.title.slice(0, 22)}
                                  {p.title.length > 22 ? "..." : ""}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  ) : (
                    cartItems.map((item, index) => {
                      const isReturnLine = item.lineType === "return";
                      const isExchangeLine = item.lineType === "exchange";
                      const isDeductionLine = isReturnLine || isExchangeLine;
                      const mrpVal =
                        typeof item.listPrice === "number" && item.listPrice > item.price
                          ? item.listPrice
                          : item.price;
                      const perUnitDisc = Math.max(0, mrpVal - item.price);
                      const lineDiscTotal =
                        perUnitDisc * item.quantity + (Number(item.discount) || 0);
                      const primaryCode =
                        Array.isArray(item.scannedBarcodes) && item.scannedBarcodes.length > 0
                          ? item.scannedBarcodes.join(", ")
                          : item.barcode || item.sku || "-";

                      const activeRowSafe = Math.max(
                        0,
                        Math.min(selectedCartRowIndex, cartItems.length - 1)
                      );
                      const isRowFocused = index === activeRowSafe;

                      return (
                        <tr
                          key={item.id}
                          onClick={() => setSelectedCartRowIndex(index)}
                          className={`${
                            isReturnLine
                              ? "bg-[#fdf2f2]/80"
                              : isExchangeLine
                                ? "bg-[#eef2ff]/80"
                                : index % 2 === 0
                                  ? "bg-white"
                                  : "bg-[#eef7fc]"
                          } ${isRowFocused ? "outline-2 -outline-offset-2 outline-[#0284c7]/40" : ""} hover:bg-[#dff1fb] transition-colors`}
                        >
                          <td className="px-2 py-2 text-center font-mono text-[11px] font-medium text-[#475569] border-r border-[#dbe6f0]">
                            {index + 1}
                          </td>

                          <td className="px-2.5 py-2 border-r border-[#dbe6f0] font-mono text-[11px] text-[#0f172a]">
                            <div className="truncate max-w-[136px]" title={primaryCode}>
                              {primaryCode}
                            </div>
                            {item.shortcode && (
                              <span className="mt-0.5 inline-block rounded-[3px] bg-[#e6e8fa] border border-[#c7cbe8] px-1 text-[9.5px] font-medium text-[#312e81]">
                                SC: {item.shortcode}
                              </span>
                            )}
                          </td>

                          <td className="px-2.5 py-2 border-r border-[#dbe6f0] min-w-[180px]">
                            <div className="flex flex-wrap items-center gap-1.5 font-medium text-[#0f172a] leading-tight">
                              {isReturnLine && (
                                <span className="rounded-[3px] border border-[#e2b4b4] bg-[#f6dfe1] px-1 py-0.2 text-[9px] font-mono font-medium text-[#8b1e2b]">
                                  RETURN (-)
                                </span>
                              )}
                              {isExchangeLine && (
                                <span className="rounded-[3px] border border-[#c7cbe8] bg-[#e6e8fa] px-1 py-0.2 text-[9px] font-mono font-medium text-[#312e81]">
                                  EXCHANGE (-)
                                </span>
                              )}
                              <span>{item.title}</span>
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px] text-[#64748b]">
                              <span>{item.categoryName}</span>
                              {item.brand && <span>• {item.brand}</span>}
                              {item.size && <span>• Sz: {item.size}</span>}
                              {item.color && <span>• {item.color}</span>}
                              {item.design && <span>• {item.design}</span>}
                              {isDeductionLine && item.returnReason && (
                                <span className="text-[#8b1e2b]">• {item.returnReason}</span>
                              )}
                            </div>
                          </td>

                          <td className="px-2 py-1.5 border-r border-[#dbe6f0]">
                            <div
                              className={`rounded-[3px] border ${
                                isDeductionLine
                                  ? "border-[#cbd5e1] bg-[#f8fafc]"
                                  : item.employeeDocId
                                    ? "border-[#99d8b5] bg-[#ddf7ec]"
                                    : "border-[#e7ce7e] bg-[#fcf3cf]"
                              }`}
                            >
                              <SearchableDropdown
                                size="sm"
                                allowClear
                                triggerId={`pos-row-staff-trigger-${item.id}`}
                                className="w-full"
                                minMenuWidth={140}
                                placeholder={isDeductionLine ? "-- Opt --" : "-- Code --"}
                                searchPlaceholder="Code..."
                                value={item.employeeDocId}
                                onChange={(val) => handleItemEmployeeChange(item.id, val)}
                                options={employees.map((emp) => ({
                                  value: emp.id,
                                  label: emp.employeeId || emp.id,
                                }))}
                                triggerClassName="py-1! border-0! bg-transparent! text-[11px]! font-mono font-medium!"
                              />
                            </div>
                          </td>

                          <td className="px-2 py-1.5 border-r border-[#dbe6f0] text-center">
                            <div className="inline-flex items-center rounded-[3px] border border-[#cbd5e1] bg-white">
                              <button
                                type="button"
                                onClick={() => handleUpdateQuantity(item.id, item.quantity - 1)}
                                className="h-6 w-5 flex items-center justify-center text-[#475569] hover:bg-[#eef7fc] hover:text-[#0f172a] cursor-pointer"
                              >
                                <Minus className="h-2.5 w-2.5" />
                              </button>
                              <input
                                id={`pos-row-qty-${index}`}
                                type="number"
                                value={item.quantity}
                                onFocus={() => setSelectedCartRowIndex(index)}
                                onChange={(e) =>
                                  handleUpdateQuantity(item.id, parseInt(e.target.value) || 1)
                                }
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey) {
                                    e.preventDefault();
                                    focusRowAddDisc(index);
                                  } else if (e.key === "ArrowDown") {
                                    e.preventDefault();
                                    if (index < cartItems.length - 1) {
                                      focusRowQty(index + 1);
                                    } else {
                                      focusRowAddDisc(0);
                                    }
                                  } else if (e.key === "ArrowUp") {
                                    e.preventDefault();
                                    focusRowQty(Math.max(0, index - 1));
                                  }
                                }}
                                className="w-9 text-center font-mono font-medium text-[11px] bg-transparent focus:outline-hidden"
                                min="1"
                              />
                              <button
                                type="button"
                                onClick={() => handleUpdateQuantity(item.id, item.quantity + 1)}
                                className="h-6 w-5 flex items-center justify-center text-[#475569] hover:bg-[#eef7fc] hover:text-[#0f172a] cursor-pointer"
                              >
                                <Plus className="h-2.5 w-2.5" />
                              </button>
                            </div>
                          </td>

                          <td className="px-2.5 py-2 border-r border-[#dbe6f0] text-right font-mono text-[11px] text-[#475569]">
                            {formatCleanNumber(mrpVal)}
                          </td>

                          <td className="px-2.5 py-2 border-r border-[#dbe6f0] text-right font-mono text-[11px] font-medium text-[#0f172a]">
                            {formatCleanNumber(item.price)}
                          </td>

                          <td className="px-2 py-2 border-r border-[#dbe6f0] text-right font-mono text-[11px] bg-[#f6dfe1]/60 text-[#8b1e2b]">
                            {lineDiscTotal > 0 ? formatCleanNumber(lineDiscTotal) : "0"}
                          </td>

                          <td className="px-1.5 py-1.5 border-r border-[#dbe6f0] text-right">
                            {(() => {
                              const rowDiscAmt = Math.max(0, Number(item.additionalDiscount) || 0);
                              const rowBaseGross =
                                Math.max(1, Number(item.quantity) || 1) *
                                Math.abs(
                                  typeof item.basePrice === "number"
                                    ? item.basePrice
                                    : Number(item.price) || 0
                                );
                              const rowMode: "percent" | "rupees" =
                                item.manualAdditionalDiscountMode ||
                                (!item.manualAdditionalDiscount &&
                                rowDiscAmt > 0 &&
                                !isDeductionLine
                                  ? additionalDiscountType
                                  : isDeductionLine && rowDiscAmt > 0
                                    ? "rupees"
                                    : "percent");
                              const rowDisplayVal = item.manualAdditionalDiscountMode
                                ? item.manualAdditionalDiscountValue
                                  ? String(item.manualAdditionalDiscountValue)
                                  : ""
                                : rowMode === "percent" && rowDiscAmt > 0 && rowBaseGross > 0
                                  ? String(Number(((rowDiscAmt / rowBaseGross) * 100).toFixed(2)))
                                  : rowDiscAmt > 0
                                    ? String(rowDiscAmt)
                                    : "";

                              return (
                                <div className="inline-flex flex-col items-end gap-0.5">
                                  <div className="inline-flex items-center gap-0.5">
                                    <div className="inline-flex rounded-[3px] border border-[#cbd5e1] overflow-hidden bg-[#f8fafc] h-6">
                                      <button
                                        type="button"
                                        disabled={!isEditable}
                                        onClick={() =>
                                          handleItemAdditionalDiscountModeSwitch(item.id, "percent")
                                        }
                                        className={`px-1 text-[9.5px] font-mono font-medium cursor-pointer transition-colors ${
                                          rowMode === "percent"
                                            ? "bg-[#15803d] text-white"
                                            : "text-[#475569] hover:bg-[#eef7fc]"
                                        }`}
                                        title="Item Additional Discount in Percentage (%)"
                                      >
                                        %
                                      </button>
                                      <button
                                        type="button"
                                        disabled={!isEditable}
                                        onClick={() =>
                                          handleItemAdditionalDiscountModeSwitch(item.id, "rupees")
                                        }
                                        className={`px-1 text-[9.5px] font-mono font-medium border-l border-[#cbd5e1] cursor-pointer transition-colors ${
                                          rowMode === "rupees"
                                            ? "bg-[#15803d] text-white"
                                            : "text-[#475569] hover:bg-[#eef7fc]"
                                        }`}
                                        title="Item Additional Discount in Rupees (₹)"
                                      >
                                        ₹
                                      </button>
                                    </div>
                                    <input
                                      id={`pos-row-add-disc-${index}`}
                                      type="number"
                                      min="0"
                                      max={rowMode === "percent" ? 100 : undefined}
                                      step="1"
                                      disabled={!isEditable}
                                      value={rowDisplayVal}
                                      onFocus={() => setSelectedCartRowIndex(index)}
                                      onChange={(e) =>
                                        handleItemAdditionalDiscountChange(
                                          item.id,
                                          e.target.value,
                                          rowMode
                                        )
                                      }
                                      onKeyDown={(e) => {
                                        if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey) {
                                          e.preventDefault();
                                          if (index < cartItems.length - 1) {
                                            focusRowAddDisc(index + 1);
                                          } else if (
                                            additionalDiscountInputRef.current &&
                                            !additionalDiscountInputRef.current.disabled
                                          ) {
                                            additionalDiscountInputRef.current.focus();
                                            additionalDiscountInputRef.current.select();
                                          } else if (amountReceivedInputRef.current) {
                                            amountReceivedInputRef.current.focus();
                                            amountReceivedInputRef.current.select();
                                          }
                                        } else if (e.key === "ArrowDown") {
                                          e.preventDefault();
                                          if (index < cartItems.length - 1) {
                                            focusRowAddDisc(index + 1);
                                          } else if (
                                            additionalDiscountInputRef.current &&
                                            !additionalDiscountInputRef.current.disabled
                                          ) {
                                            additionalDiscountInputRef.current.focus();
                                            additionalDiscountInputRef.current.select();
                                          } else if (amountReceivedInputRef.current) {
                                            amountReceivedInputRef.current.focus();
                                            amountReceivedInputRef.current.select();
                                          }
                                        } else if (e.key === "ArrowUp") {
                                          e.preventDefault();
                                          focusRowAddDisc(Math.max(0, index - 1));
                                        }
                                      }}
                                      placeholder="0"
                                      title={
                                        isDeductionLine
                                          ? `Additional Discount (${rowMode === "percent" ? "%" : "₹"}) deducted from Return/Exchange value`
                                          : item.discountable
                                            ? `Product-level Additional Discount (${rowMode === "percent" ? "%" : "₹"})`
                                            : `Manual Additional Discount (${rowMode === "percent" ? "%" : "₹"})`
                                      }
                                      className={`w-16 h-6 rounded-[3px] border px-1 text-right font-mono text-[11px] font-medium text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden disabled:bg-[#f4f5f7] ${
                                        isDeductionLine
                                          ? "border-[#e2b4b4] bg-[#fdf2f2]"
                                          : item.discountable
                                            ? "border-[#cbd5e1] bg-white"
                                            : "border-[#e7ce7e] bg-[#fffdf5]"
                                      }`}
                                    />
                                  </div>
                                  {rowMode === "percent" && rowDiscAmt > 0 && (
                                    <span className="text-[9px] font-mono text-[#0e6b4c] leading-none">
                                      -₹{formatCleanNumber(rowDiscAmt)}
                                    </span>
                                  )}
                                </div>
                              );
                            })()}
                          </td>

                          <td
                            className={`px-2.5 py-2 border-r border-[#dbe6f0] text-right font-mono text-xs font-medium ${
                              isDeductionLine || Number(item.total) < 0
                                ? "text-[#8b1e2b] bg-[#f6dfe1]/70"
                                : "text-[#0e6b4c] bg-[#ddf7ec]/70"
                            }`}
                          >
                            {isDeductionLine || Number(item.total) < 0
                              ? `-${formatCleanNumber(Math.abs(Number(item.total) || 0))}`
                              : formatCleanNumber(item.total)}
                          </td>

                          <td className="px-1.5 py-2 text-center">
                            <button
                              type="button"
                              onClick={() => handleRemoveItem(item.id)}
                              className="h-6 w-6 rounded-[3px] inline-flex items-center justify-center text-[#8b1e2b] bg-[#f6dfe1]/50 hover:bg-[#f6dfe1] cursor-pointer transition-colors"
                              title="Remove item [Shift+Del]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* ================= RIGHT SIDE: BILL SUMMARY & PAYMENT PANEL ================= */}
        <div className="w-full lg:w-[355px] xl:w-[375px] shrink-0 flex flex-col gap-2.5 lg:h-full lg:min-h-0">
          {/* Card 1: Bill Summary */}
          <div className="lg:flex-1 lg:min-h-0 flex flex-col rounded-[3px] border border-[#cbd5e1] bg-white overflow-hidden">
            <div className="shrink-0 border-b border-[#60acd6] bg-[#83c7ed] px-3 py-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[#0f172a]">
                <Receipt className="h-3.5 w-3.5 text-[#0f172a]" />
                <span>Bill Summary</span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setShowCouponModal(true)}
                  className="inline-flex items-center gap-1 rounded-[3px] border border-[#99d8b5] bg-[#eefcf3] hover:bg-[#ddf7ec] px-1.5 py-0.5 text-[10px] font-medium text-[#157444] cursor-pointer"
                  title="Apply Coupon / Discount (F7)"
                >
                  <Tag className="h-2.5 w-2.5" />
                  <span>Coupon F7</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleOpenExchangeModal()}
                  className={`inline-flex items-center gap-1 rounded-[3px] border px-1.5 py-0.5 text-[10px] font-medium cursor-pointer ${
                    customerAvailableExchanges.length > 0 && !appliedExchange
                      ? "border-[#9fa6e0] bg-[#e6e8fa] hover:bg-[#dadcf7] text-[#312e81]"
                      : "border-[#cbd5e1] bg-white hover:bg-[#f1f5f9] text-[#0f172a]"
                  }`}
                  title="Include Exchange Value (F8)"
                >
                  <ArrowLeftRight className="h-2.5 w-2.5 text-[#b85418]" />
                  <span>
                    Exch F8{customerAvailableExchanges.length > 0 ? ` (${customerAvailableExchanges.length})` : ""}
                  </span>
                </button>
              </div>
            </div>

            <div className="lg:flex-1 lg:min-h-0 overflow-y-auto scrollbar-2px">
              {/* Direct Customer Exchange Credit Banner (auto-displayed on customer select — no modal click needed) */}
              {customerAvailableExchanges.length > 0 && !appliedExchange && (
                <div className="border-b border-[#c7cbe8] bg-[#eef2ff] px-3 py-2 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between text-[11px] font-medium text-[#312e81]">
                    <span className="flex items-center gap-1">
                      <ArrowLeftRight className="h-3 w-3" />
                      <span>
                        Available Exchange Value ({customerAvailableExchanges.length})
                      </span>
                    </span>
                    <span className="font-mono font-medium text-[#0e6b4c]">
                      Total: ₹
                      {formatCleanNumber(
                        customerAvailableExchanges.reduce(
                          (s, ex) => s + (Number(ex.exchangeValue) || 0),
                          0
                        )
                      )}
                    </span>
                  </div>
                  <div className="space-y-1 max-h-28 overflow-y-auto scrollbar-2px">
                  {customerAvailableExchanges.map((ex) => (
                    <div
                      key={ex.id}
                      className="flex items-center justify-between gap-2 rounded-[3px] border border-[#c7cbe8] bg-white px-2 py-1"
                    >
                      <div className="min-w-0">
                        <div className="font-mono text-[10.5px] font-medium text-[#312e81] truncate">
                          {ex.exchangeNo} • ₹{formatCleanNumber(ex.exchangeValue)}
                        </div>
                        <div className="text-[9.5px] text-[#64748b] truncate">
                          {new Date(ex.timestamp || ex.createdAt).toLocaleDateString("en-IN")} •{" "}
                          {(ex.items || []).map((i) => `${i.title}×${i.quantity}`).join(", ")}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSelectExchange(ex)}
                        className="shrink-0 rounded-[3px] border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-2 py-0.5 text-[10px] font-medium text-white cursor-pointer inline-flex items-center gap-1"
                        title="Apply Exchange Credit [Shift+F8]"
                      >
                        <span>Apply -₹{formatCleanNumber(ex.exchangeValue)}</span>
                        <kbd className="rounded-[2px] border border-white/30 bg-black/20 px-1 text-[8.5px] font-mono">
                          ⇧F8
                        </kbd>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="px-3 py-2.5 space-y-1.5 text-xs">
              <div className="flex items-center justify-between text-[#334155]">
                <span>
                  Sub Total ({totalQuantity} {totalQuantity === 1 ? "Item" : "Items"})
                </span>
                <span className="font-mono font-medium text-[#0f172a]">
                  {formatCleanNumber(grossSubtotal)}
                </span>
              </div>

              <div className="flex items-center justify-between text-[#0e6b4c]">
                <span>Item Discount (-)</span>
                <span className="font-mono font-medium">
                  {formatCleanNumber(itemDiscountTotal)}
                </span>
              </div>

              <div className="flex items-center justify-between text-[#0e6b4c]">
                <span>Customer Discount (-)</span>
                <span className="font-mono font-medium">
                  {formatCleanNumber(customerDiscountVal)}
                </span>
              </div>

              <div className="flex items-center justify-between text-[#0e6b4c]">
                <span className="flex items-center gap-1 min-w-0">
                  <span>Coupon Discount (-)</span>
                  {appliedCoupon && (
                    <>
                      <span className="rounded-[3px] bg-[#ddf7ec] border border-[#99d8b5] px-1 text-[9.5px] font-mono font-medium text-[#0e6b4c]">
                        {appliedCoupon.code}
                      </span>
                      <button
                        type="button"
                        onClick={() => setAppliedCoupon(null)}
                        className="text-[#8b1e2b] hover:opacity-80 cursor-pointer"
                        title="Remove coupon"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </>
                  )}
                </span>
                <span className="font-mono font-medium">
                  {formatCleanNumber(couponDiscountVal)}
                </span>
              </div>

              {returnDeductionTotal > 0 && (
                <div className="flex items-center justify-between text-[#8b1e2b]">
                  <span>Return Items Less ({returnCartItems.length})</span>
                  <span className="font-mono font-medium">
                    -{formatCleanNumber(returnDeductionTotal)}
                  </span>
                </div>
              )}

              {exchangeItemDeductionTotal > 0 && (
                <div className="flex items-center justify-between text-[#312e81]">
                  <span>Exchange Items Less ({exchangeCartItems.length})</span>
                  <span className="font-mono font-medium">
                    -{formatCleanNumber(exchangeItemDeductionTotal)}
                  </span>
                </div>
              )}

              {appliedExchange ? (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[#312e81]">
                    <span className="flex items-center gap-1 min-w-0">
                      <span className="truncate">Exchange ({appliedExchange.exchangeNo})</span>
                      <button
                        type="button"
                        onClick={() => setAppliedExchange(null)}
                        className="text-[#8b1e2b] hover:opacity-80 cursor-pointer shrink-0"
                        title="Remove exchange"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                    <span className="font-mono font-medium">
                      -{formatCleanNumber(exchangeCreditApplied)}
                    </span>
                  </div>
                  {exchangeRefundDue > 0 && (
                    <div className="flex items-center justify-between rounded-[3px] border border-[#e2b4b4] bg-[#f6dfe1] px-2 py-0.5 text-[11px] font-medium text-[#8b1e2b]">
                      <span>Refund Given to Customer:</span>
                      <span className="font-mono">₹{formatCleanNumber(exchangeRefundDue)}</span>
                    </div>
                  )}
                </div>
              ) : null}

              {/* Normal Display Row for Total Additional Discount across Bill */}
              <div className="flex items-center justify-between text-[#0e6b4c]">
                <span>Additional Discount (-)</span>
                <span className="font-mono font-medium">
                  {formatCleanNumber(additionalDiscountTotal)}
                </span>
              </div>

              {/* Bulk Additional Discount Input (% or ₹ toggle, defaults to %) — Applies ONLY to discountable Sale items without product-level Add. Dis */}
              <div className="flex items-center justify-between gap-2 pt-1 border-t border-dashed border-[#cbd5e1]">
                <div className="min-w-0">
                  <label className="text-[11px] font-medium text-[#991b1b] flex items-center gap-1">
                    <span>Apply Bulk Add. Dis</span>
                    <kbd className="rounded-[2px] border border-[#cbd5e1] bg-[#f4f5f7] px-1 text-[8.5px] font-mono text-[#475569]">
                      ⇧F7
                    </kbd>
                  </label>
                  {(staffMaxDiscPct !== null || staffMaxDiscAmt !== null) && (
                    <span className="block text-[9.5px] font-mono text-[#8b1e2b]">
                      Staff Max:{" "}
                      {staffMaxDiscPct !== null ? `${staffMaxDiscPct}%` : "No % cap"}
                      {staffMaxDiscAmt !== null ? ` • ₹${formatCleanNumber(staffMaxDiscAmt)}` : ""}
                    </span>
                  )}
                  <span className="block text-[9.5px] font-mono text-[#475569]">
                    {discountableUnitCount > 0
                      ? `For ${discountableUnitCount} disc. item${discountableUnitCount > 1 ? "s" : ""} without row disc.`
                      : "All items custom/non-disc."}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <div className="inline-flex rounded-[3px] border border-[#cbd5e1] overflow-hidden bg-[#f8fafc] h-7">
                    <button
                      type="button"
                      disabled={!isEditable}
                      onClick={() => handleAdditionalDiscountModeSwitch("percent")}
                      className={`px-1.5 text-[10.5px] font-mono font-medium cursor-pointer transition-colors ${
                        additionalDiscountType === "percent"
                          ? "bg-[#15803d] text-white"
                          : "text-[#475569] hover:bg-[#eef7fc]"
                      }`}
                      title="Percentage off un-discounted discountable products [Alt+9]"
                    >
                      % <span className="text-[8px] opacity-80">A9</span>
                    </button>
                    <button
                      type="button"
                      disabled={!isEditable}
                      onClick={() => handleAdditionalDiscountModeSwitch("rupees")}
                      className={`px-1.5 text-[10.5px] font-mono font-medium border-l border-[#cbd5e1] cursor-pointer transition-colors ${
                        additionalDiscountType === "rupees"
                          ? "bg-[#15803d] text-white"
                          : "text-[#475569] hover:bg-[#eef7fc]"
                      }`}
                      title="Rupees distributed equally across un-discounted discountable products [Alt+0]"
                    >
                      ₹ <span className="text-[8px] opacity-80">A0</span>
                    </button>
                  </div>
                  <div className="relative flex items-center">
                    <span className="pointer-events-none absolute left-1.5 text-[10.5px] font-mono text-[#64748b]">
                      {additionalDiscountType === "percent" ? "%" : "₹"}
                    </span>
                    <input
                      ref={additionalDiscountInputRef}
                      type="number"
                      min="0"
                      max={
                        additionalDiscountType === "percent"
                          ? staffMaxDiscPct ?? 100
                          : staffMaxDiscAmt ?? undefined
                      }
                      step="1"
                      disabled={!isEditable || cartItems.length === 0 || discountableUnitCount === 0}
                      value={additionalDiscountInput}
                      onChange={(e) => handleAdditionalDiscountChange(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey) {
                          e.preventDefault();
                          amountReceivedInputRef.current?.focus();
                          amountReceivedInputRef.current?.select();
                        } else if (e.key === "ArrowDown") {
                          e.preventDefault();
                          amountReceivedInputRef.current?.focus();
                          amountReceivedInputRef.current?.select();
                        } else if (e.key === "ArrowUp") {
                          e.preventDefault();
                          if (cartItems.length > 0) {
                            focusRowAddDisc(cartItems.length - 1);
                          }
                        }
                      }}
                      placeholder="0"
                      className="w-20 h-7 rounded-[3px] border border-[#cbd5e1] bg-white pl-5 pr-1.5 text-right font-mono text-xs font-medium text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden disabled:bg-[#f4f5f7] disabled:text-[#64748b]"
                      title={
                        discountableUnitCount === 0 && cartItems.length > 0
                          ? "No un-discounted discountable sale items in cart"
                          : additionalDiscountType === "percent"
                            ? "Applies % only to discountable sale items without row Add. Dis [Shift+F7]"
                            : "Splits ₹ equally across discountable sale items without row Add. Dis [Shift+F7]"
                      }
                    />
                  </div>
                  {(Number(additionalDiscountInput) || 0) > 0 && (
                    <button
                      type="button"
                      onClick={() => handleAdditionalDiscountChange("")}
                      className="h-7 w-6 rounded-[3px] border border-[#e2b4b4] bg-[#f6dfe1] text-[#8b1e2b] hover:bg-[#f0cdd0] flex items-center justify-center cursor-pointer"
                      title="Clear bulk additional discount"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between pt-1 border-t border-dashed border-[#cbd5e1] font-medium text-[#0e6b4c]">
                <span>Total Discount Saved</span>
                <span className="font-mono">
                  {totalDiscountSaved > 0 ? `-₹${formatCleanNumber(totalDiscountSaved)}` : "0"}
                </span>
              </div>

              <div className="flex items-center justify-between text-[#475569] text-[11px]">
                <span>Round Off</span>
                <span className="font-mono">
                  {roundOffVal === 0 ? "0.00" : roundOffVal > 0 ? `+${roundOffVal.toFixed(2)}` : roundOffVal.toFixed(2)}
                </span>
              </div>
            </div>

            {/* Highlighted Net Amount Banner */}
            <div
              className={`border-y px-3 py-2 flex items-center justify-between ${
                finalTotal < 0
                  ? "border-[#e2b4b4] bg-[#f6dfe1]"
                  : "border-[#99d8b5] bg-[#ddf7ec]"
              }`}
            >
              <div>
                <div className="text-sm font-medium text-[#991b1b] flex items-center gap-1">
                  <span className="text-[10px]">&#9656;</span>
                  <span>
                    {finalTotal < 0 ? "Refund to Customer" : "Net Amount"}
                  </span>
                </div>
                <div className={`text-[10px] ${finalTotal < 0 ? "text-[#8b1e2b]" : "text-[#0e6b4c]"}`}>
                  {finalTotal < 0
                    ? `(Return ₹${formatCleanNumber(Math.abs(finalTotal))} balance cash to customer)`
                    : "(Inclusive of all taxes)"}
                </div>
              </div>
              <div
                className={`text-xl font-medium font-mono ${
                  finalTotal < 0 ? "text-[#8b1e2b]" : "text-[#0e6b4c]"
                }`}
              >
                {finalTotal < 0
                  ? `-₹${formatCleanNumber(Math.abs(finalTotal))}`
                  : formatCurrency(finalTotal)}
              </div>
            </div>

            {/* Amount Received & Balance / Change */}
            <div className="px-3 py-2.5 bg-[#f8fafc] space-y-2 text-xs">
              <div className="flex items-center justify-between gap-3">
                <label className="font-medium text-[#991b1b] shrink-0 flex items-center gap-1">
                  <span>{finalTotal < 0 ? "Refund Paid (₹)" : "Amount Received"}</span>
                  <kbd className="rounded-[2px] border border-[#cbd5e1] bg-white px-1 text-[8.5px] font-mono text-[#475569]">
                    Alt+J
                  </kbd>
                </label>
                <input
                  ref={amountReceivedInputRef}
                  type="number"
                  min={finalTotal < 0 ? undefined : "0"}
                  step="1"
                  value={amountReceivedInput}
                  onChange={(e) => setAmountReceivedInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowUp") {
                      e.preventDefault();
                      if (
                        additionalDiscountInputRef.current &&
                        !additionalDiscountInputRef.current.disabled
                      ) {
                        additionalDiscountInputRef.current.focus();
                        additionalDiscountInputRef.current.select();
                      } else if (cartItems.length > 0) {
                        focusRowAddDisc(cartItems.length - 1);
                      }
                    }
                  }}
                  placeholder={String(finalTotal < 0 ? Math.abs(finalTotal) : finalTotal)}
                  title="Focus Amount Received [Alt+J]"
                  className="w-36 h-7 rounded-[3px] border border-[#cbd5e1] bg-white px-2 text-right font-mono text-xs font-medium text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                />
              </div>
              <div className="flex items-center justify-between">
                <span className="font-medium text-[#0f172a]">
                  {finalTotal < 0 ? "Cash Refunded" : "Balance / Change"}
                </span>
                <span
                  className={`font-mono text-sm font-medium ${
                    finalTotal < 0 || balanceChange < 0 ? "text-[#8b1e2b]" : "text-[#0e6b4c]"
                  }`}
                >
                  {finalTotal < 0
                    ? `-₹${formatCleanNumber(Math.abs(finalTotal))}`
                    : `₹${formatCleanNumber(balanceChange)}`}
                </span>
              </div>
            </div>
            </div>
          </div>

          {/* Card 2: Payment Tiles */}
          <div className="shrink-0 rounded-[3px] border border-[#cbd5e1] bg-white overflow-hidden">
            <div className="border-b border-[#60acd6] bg-[#83c7ed] px-3 py-1.5 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[#0f172a]">
                <CreditCard className="h-3.5 w-3.5 text-[#0f172a]" />
                <span>Payment</span>
              </div>
              <span className="text-[10px] text-[#0f172a]/75">Select mode</span>
            </div>

            <div className="p-2.5 space-y-2.5">
              <div className="grid grid-cols-4 gap-1.5">
                {[
                  { id: "cash", label: "Cash", keyHint: "Alt+1", icon: Banknote },
                  { id: "upi", label: "UPI", keyHint: "Alt+2", icon: Smartphone },
                  { id: "card", label: "Card", keyHint: "Alt+3", icon: CreditCard },
                  { id: "split", label: "Split", keyHint: "Alt+4", icon: Split },
                ].map((m) => {
                  const Icon = m.icon;
                  const isSelected = paymentMethod === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => selectPaymentMode(m.id as "cash" | "upi" | "card" | "split")}
                      className={`flex flex-col items-center justify-center py-2 px-1 rounded-[3px] border text-xs font-medium transition-colors cursor-pointer ${
                        isSelected
                          ? "border-[#99d8b5] bg-[#ddf7ec] text-[#0e6b4c]"
                          : "border-[#cbd5e1] bg-[#f8fafc] text-[#334155] hover:bg-[#eef7fc]"
                      }`}
                    >
                      <Icon className={`h-4 w-4 mb-0.5 ${isSelected ? "text-[#15803d]" : "text-[#b85418]"}`} />
                      <span>{m.label}</span>
                      <kbd
                        className={`mt-0.5 rounded-[3px] px-1 text-[9px] font-mono ${
                          isSelected
                            ? "bg-white text-[#0e6b4c] border border-[#99d8b5]"
                            : "bg-white text-[#64748b] border border-[#cbd5e1]"
                        }`}
                      >
                        {m.keyHint}
                      </kbd>
                    </button>
                  );
                })}
              </div>

              {/* Split Payment Breakdown */}
              {paymentMethod === "split" && (
                <div className="rounded-[3px] border border-[#99d8b5] bg-[#ddf7ec]/50 p-2.5 space-y-2">
                  <div className="text-[11px] font-medium text-[#0e6b4c] flex items-center justify-between">
                    <span>Split Tender Breakdown</span>
                    <span className="font-mono text-[10px]">Total: ₹{finalTotal}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="text-[10px] font-medium text-[#991b1b] block mb-0.5">
                        Cash (₹)
                      </label>
                      <input
                        type="number"
                        value={splitPayment.cash}
                        onChange={(e) =>
                          setSplitPayment({ ...splitPayment, cash: parseFloat(e.target.value) || 0 })
                        }
                        className="w-full rounded-[3px] border border-[#cbd5e1] bg-white p-1 text-xs font-mono font-medium text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-medium text-[#991b1b] block mb-0.5">
                        UPI (₹)
                      </label>
                      <input
                        type="number"
                        value={splitPayment.upi}
                        onChange={(e) =>
                          setSplitPayment({ ...splitPayment, upi: parseFloat(e.target.value) || 0 })
                        }
                        className="w-full rounded-[3px] border border-[#cbd5e1] bg-white p-1 text-xs font-mono font-medium text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-medium text-[#991b1b] block mb-0.5">
                        Card (₹)
                      </label>
                      <input
                        type="number"
                        value={splitPayment.card}
                        onChange={(e) =>
                          setSplitPayment({ ...splitPayment, card: parseFloat(e.target.value) || 0 })
                        }
                        className="w-full rounded-[3px] border border-[#cbd5e1] bg-white p-1 text-xs font-mono font-medium text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                      />
                    </div>
                  </div>
                  {(() => {
                    const allocated =
                      (splitPayment.cash || 0) +
                      (splitPayment.upi || 0) +
                      (splitPayment.card || 0);
                    const remaining = finalTotal - allocated;
                    return (
                      <div className="flex items-center justify-between text-[10px] pt-1 border-t border-[#99d8b5]">
                        <span>
                          Allocated: <strong className="font-mono">₹{allocated}</strong> / ₹{finalTotal}
                        </span>
                        {remaining !== 0 ? (
                          <button
                            type="button"
                            onClick={() =>
                              setSplitPayment({
                                ...splitPayment,
                                cash: (splitPayment.cash || 0) + remaining,
                              })
                            }
                            title="Auto-fill remaining split difference [Shift+F5]"
                            className="font-medium text-[#8b1e2b] hover:underline cursor-pointer"
                          >
                            Diff: ₹{remaining} (Auto-Fill ⇧F5)
                          </button>
                        ) : (
                          <span className="font-medium text-[#0e6b4c] flex items-center gap-1">
                            <Check className="h-3 w-3" /> Balanced
                          </span>
                        )}
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Footer Bar: Customer Notes + Desktop Action Buttons */}
      <div className="border-t border-[#cbd5e1] bg-[#f4f5f7] px-3 sm:px-4 py-2 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 shrink-0">
        {/* Customer Notes */}
        <div className="flex-1 max-w-md space-y-1">
          <div className="flex items-center justify-between">
            <label className="text-[11px] font-medium text-[#991b1b] inline-flex items-center gap-1">
              <span>Customer Notes :</span>
              <kbd className="rounded-[2px] border border-[#cbd5e1] bg-white px-1 text-[8.5px] font-mono text-[#475569]">
                Alt+/
              </kbd>
            </label>
            {missingEmployeeCount > 0 && isEditable && (
              <span className="rounded-[3px] bg-[#fcf3cf] border border-[#e7ce7e] px-1.5 py-0.2 text-[10px] font-medium text-[#78350f]">
                Assign Staff Code to {missingEmployeeCount} item{missingEmployeeCount > 1 ? "s" : ""} (⇧F6)
              </span>
            )}
          </div>
          <textarea
            ref={billNotesRef}
            rows={2}
            value={billNotes}
            onChange={(e) => setBillNotes(e.target.value)}
            placeholder="Regular customer note / alteration / delivery remark... [Alt+/]"
            className="w-full rounded-[3px] border border-[#cbd5e1] bg-white px-2.5 py-1 text-xs text-[#0f172a] placeholder:text-[#64748b] focus:border-[#0284c7] focus:outline-hidden resize-none"
          />
        </div>

        {/* Bottom Action Buttons */}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {isEditable && (
            <button
              type="button"
              disabled={cartItems.length === 0}
              onClick={handleClearCurrentBill}
              className="h-10 px-3.5 rounded-[3px] border border-[#cbd5e1] bg-white hover:bg-[#f1f5f9] disabled:opacity-40 text-[#1e293b] flex items-center gap-2 text-xs font-medium cursor-pointer transition-colors"
            >
              <RotateCcw className="h-4 w-4 text-[#475569]" />
              <div className="text-left leading-tight">
                <div>Clear</div>
                <div className="text-[10px] font-mono opacity-80">(Alt+Del)</div>
              </div>
            </button>
          )}

          <button
            type="button"
            onClick={handleDraftBill}
            disabled={cartItems.length === 0 || !isEditable}
            className="h-10 px-3.5 rounded-[3px] border border-[#99d8b5] bg-[#eefcf3] hover:bg-[#ddf7ec] disabled:opacity-40 text-[#157444] flex items-center gap-2 text-xs font-medium cursor-pointer transition-colors"
          >
            <Save className="h-4 w-4 text-[#157444]" />
            <div className="text-left leading-tight">
              <div>Hold / Draft</div>
              <div className="text-[10px] font-mono opacity-80">(F9)</div>
            </div>
          </button>

          <button
            type="button"
            onClick={handleSettleBill}
            disabled={cartItems.length === 0 || settlingBill || !isEditable}
            className={`h-10 px-4 sm:px-5 rounded-[3px] border disabled:opacity-50 text-white flex items-center gap-2.5 text-xs font-medium cursor-pointer transition-colors ${
              finalTotal < 0
                ? "border-[#7f1d1d] bg-[#991b1b] hover:bg-[#7f1d1d]"
                : "border-[#14532d] bg-[#15803d] hover:bg-[#166534]"
            }`}
          >
            {settlingBill ? (
              <span className="flex items-center gap-2">
                <span className="h-4 w-4 rounded-full border-2 border-white border-t-transparent animate-spin" />
                <span>Settling Bill...</span>
              </span>
            ) : (
              <>
                <Printer className="h-4 w-4 text-white/90" />
                <div className="text-left leading-tight">
                  <div>
                    {finalTotal < 0
                      ? `Settle & Refund (-₹${formatCleanNumber(Math.abs(finalTotal))})`
                      : `Settle & Print (${formatCurrency(finalTotal)})`}
                  </div>
                  <div className="text-[10px] font-mono text-white/85">(Shift+Enter)</div>
                </div>
              </>
            )}
          </button>
        </div>
      </div>

      {/* ================= MODAL: ENTER AMOUNT FOR MANUAL PRODUCT ================= */}
      {pendingAmountProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-[3px] bg-white border border-[#cbd5e1] shadow-xl overflow-hidden">
            <div
              className={`flex items-center justify-between px-4 py-2.5 border-b text-white ${
                activeEntryMode === "return"
                  ? "border-[#7f1d1d] bg-[#991b1b]"
                  : activeEntryMode === "exchange"
                    ? "border-[#312e81] bg-[#4338ca]"
                    : "border-[#96410f] bg-[#b85418]"
              }`}
            >
              <div>
                <h3 className="text-sm font-medium text-white">
                  {activeEntryMode === "return"
                    ? "Enter Return Item Amount (-)"
                    : activeEntryMode === "exchange"
                      ? "Enter Exchange Item Amount (-)"
                      : "Enter Item Amount"}
                </h3>
                <p className="text-[11px] text-white/80">
                  {activeEntryMode !== "sale"
                    ? `Will deduct as ${activeEntryMode} item (${returnReason})`
                    : "Set sale price before adding to bill"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingAmountProduct(null)}
                className="p-1.5 rounded-[3px] text-white/90 hover:text-white hover:bg-white/15 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const amountNum = Number(pendingAmountValue);
                const qtyNum = Math.max(1, Math.floor(Number(pendingAmountQty) || 1));
                if (!Number.isFinite(amountNum) || amountNum < 0) {
                  setToast({ type: "error", message: "Please enter a valid amount." });
                  return;
                }
                handleAddProductWithAmount(pendingAmountProduct, amountNum, qtyNum);
              }}
              className="p-5 space-y-4"
            >
              <div className="rounded-[3px] border border-[#cbd5e1] bg-[#f8fafc] p-3">
                <div className="text-xs font-medium text-[#0f172a]">{pendingAmountProduct.title}</div>
                <div className="mt-1 flex flex-wrap gap-2 text-[11px] text-[#475569] font-mono">
                  {pendingAmountProduct.sku && <span>SKU: {pendingAmountProduct.sku}</span>}
                  <span>• {pendingAmountProduct.categoryName || "General"}</span>
                  {pendingAmountProduct.hsnCode && <span>• HSN: {pendingAmountProduct.hsnCode}</span>}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block text-[11px] font-medium text-[#991b1b] mb-1">
                    Amount (₹) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    autoFocus
                    required
                    value={pendingAmountValue}
                    onChange={(e) => setPendingAmountValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        pendingAmountQtyRef.current?.focus();
                        pendingAmountQtyRef.current?.select();
                      }
                    }}
                    placeholder="0"
                    className="w-full h-9 rounded-[3px] border border-[#cbd5e1] bg-white px-3 text-sm font-mono font-medium text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#991b1b] mb-1">
                    Qty
                  </label>
                  <input
                    ref={pendingAmountQtyRef}
                    type="number"
                    min="1"
                    step="1"
                    required
                    value={pendingAmountQty}
                    onChange={(e) => setPendingAmountQty(e.target.value)}
                    className="w-full h-9 rounded-[3px] border border-[#cbd5e1] bg-white px-3 text-sm font-mono font-medium text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#cbd5e1]">
                <button
                  type="button"
                  onClick={() => setPendingAmountProduct(null)}
                  className="rounded-[3px] border border-[#cbd5e1] bg-white px-3.5 py-1.5 text-xs font-medium text-[#334155] hover:bg-[#f1f5f9] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={`rounded-[3px] border px-4 py-1.5 text-xs font-medium text-white cursor-pointer ${
                    activeEntryMode === "return"
                      ? "border-[#7f1d1d] bg-[#991b1b] hover:bg-[#7f1d1d]"
                      : activeEntryMode === "exchange"
                        ? "border-[#312e81] bg-[#4338ca] hover:bg-[#3730a3]"
                        : "border-[#14532d] bg-[#15803d] hover:bg-[#166534]"
                  }`}
                >
                  {activeEntryMode === "return"
                    ? "Add Return (-)"
                    : activeEntryMode === "exchange"
                      ? "Add Exchange (-)"
                      : "Add to Bill"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: APPLY EMPLOYEE TO ALL LINE ITEMS ================= */}
      {pendingApplyAllEmployee && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onKeyDown={(e) => {
            if (e.key === "y" || e.key === "Y" || e.key === "Enter") {
              e.preventDefault();
              applyEmployeeToAllLines(pendingApplyAllEmployee.employee);
            } else if (e.key === "n" || e.key === "N" || e.key === "Escape") {
              e.preventDefault();
              setPendingApplyAllEmployee(null);
            }
          }}
        >
          <div className="w-full max-w-sm rounded-[3px] bg-white border border-[#cbd5e1] shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#96410f] bg-[#b85418] text-white">
              <div className="flex items-center gap-2">
                <User className="h-4 w-4 text-white" />
                <h3 className="text-sm font-medium text-white">Apply Employee to All Items?</h3>
              </div>
              <button
                type="button"
                onClick={() => setPendingApplyAllEmployee(null)}
                className="p-1 rounded-[3px] text-white/90 hover:text-white hover:bg-white/15 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-xs text-[#334155] leading-relaxed">
                Assign Employee Code <span className="font-mono font-medium text-[#0f172a]">{pendingApplyAllEmployee.employee.employeeId}</span> to all line items in this bill for sales tracking?
              </p>
              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#cbd5e1]">
                <button
                  type="button"
                  onClick={() => setPendingApplyAllEmployee(null)}
                  className="rounded-[3px] border border-[#cbd5e1] bg-white px-3.5 py-1.5 text-xs font-medium text-[#334155] hover:bg-[#f1f5f9] cursor-pointer"
                >
                  Only This Item (N)
                </button>
                <button
                  type="button"
                  autoFocus
                  onClick={() => applyEmployeeToAllLines(pendingApplyAllEmployee.employee)}
                  className="rounded-[3px] border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-4 py-1.5 text-xs font-medium text-white cursor-pointer"
                >
                  Yes, Apply to All (Y)
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: ADD CUSTOMER (Full Customers Page Form) ================= */}
      <CustomerFormModal
        isOpen={showAddCustomerModal}
        mode="add"
        prefillQuery={customerSearchQuery}
        existingCustomers={customers}
        onClose={() => setShowAddCustomerModal(false)}
        onSaved={handleCustomerSavedFromModal}
        onError={(msg) => setToast({ type: "error", message: msg })}
      />

      {/* ================= MODAL: AVAILABLE COUPONS ================= */}
      {showCouponModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 animate-fadeIn">
          <div className="w-full max-w-xl rounded-[3px] bg-white shadow-xl border border-[#cbd5e1] overflow-hidden flex flex-col max-h-[85vh]">
            <div className="px-4 py-2.5 border-b border-[#96410f] flex items-center justify-between bg-[#b85418] text-white shrink-0">
              <div className="flex items-center gap-2">
                <div className="h-7 w-7 rounded-[3px] border border-[#cbd5e1] bg-white text-[#157444] flex items-center justify-center">
                  <BadgePercent className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-medium text-white">Active Coupons &amp; Discounts</h3>
                  <p className="text-[10px] text-white/80">Mint cards qualify for current bill. Rose cards require more spend.</p>
                </div>
              </div>
              <button
                onClick={() => {
                  setShowCouponModal(false);
                  setInspectingCoupon(null);
                }}
                className="h-7 w-7 rounded-[3px] hover:bg-white/15 flex items-center justify-center text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-3 flex-1 bg-[#f8fafc]">
              {coupons.length === 0 ? (
                <div className="text-center py-8 text-[#64748b] text-xs">
                  No active store coupons found. Create discounts in Discount Manager.
                </div>
              ) : (
                coupons.map((cp) => {
                  const { qualified, reason } = checkCouponQualification(cp);
                  const isCurrentApplied = appliedCoupon?.id === cp.id;

                  return (
                    <div
                      key={cp.id}
                      className={`rounded-[3px] border p-3.5 transition-colors ${
                        qualified
                          ? "border-[#99d8b5] bg-[#ddf7ec]"
                          : "border-[#e2b4b4] bg-[#f6dfe1]"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex-1">
                          <div className="flex items-center gap-2">
                            <span
                              className={`rounded-[3px] px-2 py-0.5 text-xs font-mono font-medium border ${
                                qualified
                                  ? "bg-white border-[#99d8b5] text-[#0e6b4c]"
                                  : "bg-white border-[#e2b4b4] text-[#8b1e2b]"
                              }`}
                            >
                              {cp.code}
                            </span>
                            <h4 className="text-xs font-medium text-[#0f172a]">{cp.name}</h4>
                            <span className="text-[10px] font-medium text-[#475569] uppercase">
                              ({cp.type} discount)
                            </span>
                          </div>

                          <div className="mt-1 text-xs font-medium text-[#0f172a]">
                            Offer: {cp.value}
                            {cp.method === "percentage" ? "% Off" : " Flat Off"}
                            {cp.maxDiscountAmount ? ` (Capped at ₹${cp.maxDiscountAmount})` : ""}
                          </div>

                          <div
                            className={`mt-1.5 text-[11px] font-medium flex items-center gap-1 ${
                              qualified ? "text-[#0e6b4c]" : "text-[#8b1e2b]"
                            }`}
                          >
                            {qualified ? (
                              <CheckCircle2 className="h-3.5 w-3.5 text-[#15803d] shrink-0" />
                            ) : (
                              <AlertCircle className="h-3.5 w-3.5 text-[#8b1e2b] shrink-0" />
                            )}
                            <span>{reason}</span>
                          </div>
                        </div>

                        {/* Actions */}
                        <div className="flex flex-col gap-1.5 shrink-0">
                          {qualified ? (
                            <button
                              onClick={() => {
                                setAppliedCoupon(cp);
                                setShowCouponModal(false);
                                setToast({
                                  type: "success",
                                  message: `Coupon ${cp.code} applied!`,
                                });
                              }}
                              className={`rounded-[3px] px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                                isCurrentApplied
                                  ? "border border-[#60acd6] bg-[#83c7ed] text-[#0f172a]"
                                  : "border border-[#14532d] bg-[#15803d] text-white hover:bg-[#166534]"
                              }`}
                            >
                              {isCurrentApplied ? "Applied ✓" : "Apply Coupon"}
                            </button>
                          ) : (
                            <span className="rounded-[3px] border border-[#e2b4b4] bg-white px-2.5 py-1 text-[10px] font-medium text-[#8b1e2b] text-center">
                              Not Qualified
                            </span>
                          )}

                          {/* View details button */}
                          <button
                            type="button"
                            onClick={() =>
                              setInspectingCoupon(inspectingCoupon?.id === cp.id ? null : cp)
                            }
                            className="text-[11px] font-medium text-[#334155] hover:text-[#0f172a] underline text-center cursor-pointer"
                          >
                            {inspectingCoupon?.id === cp.id ? "Hide Details" : "View Conditions"}
                          </button>
                        </div>
                      </div>

                      {/* Expanded View Conditions */}
                      {inspectingCoupon?.id === cp.id && (
                        <div className="mt-3 pt-3 border-t border-[#cbd5e1] text-[11px] text-[#334155] space-y-1 bg-white p-3 rounded-[3px]">
                          <div className="font-medium text-[#0f172a] mb-1">Coupon Terms &amp; Conditions:</div>
                          <div>• Minimum Order Required: ₹{cp.minOrderValue || 0}</div>
                          {cp.maxDiscountAmount && (
                            <div>• Maximum Discount Cap: ₹{cp.maxDiscountAmount}</div>
                          )}
                          <div>• Validity: {cp.startDate} to {cp.endDate}</div>
                          <div>• Store: {cp.store || "All Outlets"}</div>
                          {cp.description && <div>• Details: {cp.description}</div>}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= OFFCANVAS: PARKED DRAFT BILLS ================= */}
      {showDraftsDrawer && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40 animate-fadeIn">
          <div className="w-full max-w-md bg-white h-full border-l border-[#cbd5e1] shadow-2xl flex flex-col justify-between overflow-hidden animate-slideLeft">
            <div className="px-4 py-3 border-b border-[#96410f] flex items-center justify-between bg-[#b85418] text-white">
              <div className="flex items-center gap-2">
                <Clock className="h-5 w-5 text-white" />
                <div>
                  <h3 className="text-sm font-medium text-white">Parked / Drafted Bills</h3>
                  <span className="text-[10px] text-white/80">Resume any parked counter transaction</span>
                </div>
              </div>
              <button
                onClick={() => setShowDraftsDrawer(false)}
                className="h-7 w-7 rounded-[3px] hover:bg-white/15 flex items-center justify-center text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#f8fafc]">
              {draftedBills.length === 0 ? (
                <div className="h-64 flex flex-col items-center justify-center text-center p-6 text-[#64748b]">
                  <FolderOpen className="h-10 w-10 text-[#94a3b8] mb-2" />
                  <p className="text-xs font-medium text-[#334155]">No Parked Bills</p>
                  <p className="text-[11px] text-[#64748b] mt-0.5">
                    Click &ldquo;Hold / Draft&rdquo; during any active bill to hold it here.
                  </p>
                </div>
              ) : (
                draftedBills.map((draft) => (
                  <div
                    key={draft.id}
                    className="rounded-[3px] border border-[#cbd5e1] bg-white p-3.5 space-y-2 hover:border-[#60acd6] transition-colors"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-medium text-[#78350f] bg-[#fcf3cf] px-2 py-0.5 rounded-[3px] border border-[#e7ce7e]">
                        {draft.id}
                      </span>
                      <span className="text-[10px] text-[#64748b] font-mono">
                        Parked at {draft.createdAt}
                      </span>
                    </div>

                    <div className="text-xs text-[#334155]">
                      <span className="font-medium text-[#991b1b]">Customer:</span> {draft.customer ? draft.customer.customerName : "Walk-in Buyer"}
                    </div>

                    <div className="text-[11px] text-[#64748b]">
                      Items: {draft.items.length} lines ({draft.items.map((i) => i.title).join(", ").slice(0, 45)}...)
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-[#e2e8f0]">
                      <span className="text-sm font-medium text-[#0e6b4c] font-mono">
                        ₹{draft.totalAmount.toFixed(2)}
                      </span>
                      <div className="flex gap-2">
                        <button
                          onClick={() => handleDiscardDraft(draft.id)}
                          className="px-2.5 py-1 rounded-[3px] text-xs font-medium text-[#8b1e2b] bg-[#f6dfe1] border border-[#e2b4b4] hover:bg-[#f0cdd0] cursor-pointer"
                        >
                          Discard
                        </button>
                        <button
                          onClick={() => handleResumeDraft(draft)}
                          className="px-3 py-1 rounded-[3px] border border-[#14532d] bg-[#15803d] text-xs font-medium text-white hover:bg-[#166534] cursor-pointer"
                        >
                          Resume Bill →
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="p-3.5 border-t border-[#cbd5e1] bg-[#f4f5f7]">
              <button
                onClick={() => setShowDraftsDrawer(false)}
                className="w-full py-2 rounded-[3px] border border-[#cbd5e1] bg-white text-xs font-medium text-[#334155] hover:bg-[#f1f5f9] cursor-pointer"
              >
                Close Drawer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: ADD EXCHANGE VALUE BY CUSTOMER MOBILE ================= */}
      {showExchangeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-xl rounded-[3px] bg-white shadow-xl border border-[#cbd5e1] overflow-hidden flex flex-col max-h-[85vh]">
            <div className="px-4 py-2.5 border-b border-[#96410f] flex items-center justify-between bg-[#b85418] text-white shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="h-7 w-7 rounded-[3px] bg-white border border-[#cbd5e1] text-[#b85418] flex items-center justify-center">
                  <ArrowLeftRight className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-medium text-white">
                    Add Exchange Value to Bill
                  </h3>
                  <p className="text-[11px] text-white/80">
                    Enter Customer Mobile Number to find &amp; apply their saved exchange credit
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowExchangeModal(false)}
                className="h-7 w-7 rounded-[3px] hover:bg-white/15 flex items-center justify-center text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-4 border-b border-[#cbd5e1] bg-[#f8fafc] space-y-1.5">
              <label className="block text-[11px] font-medium text-[#991b1b]">
                Customer Mobile Number (or Exchange No / Name)
              </label>
              <div className="relative">
                <Phone className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#b85418]" />
                <input
                  type="text"
                  autoFocus
                  value={exchangeSearchQuery}
                  onChange={(e) => setExchangeSearchQuery(e.target.value)}
                  placeholder="Enter 10-digit customer mobile number (e.g. 9876543210)..."
                  className="w-full rounded-[3px] border border-[#cbd5e1] bg-white pl-9 pr-8 py-2 text-xs font-mono font-medium text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                />
                {exchangeSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setExchangeSearchQuery("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748b] hover:text-[#0f172a] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="p-4 overflow-y-auto space-y-2.5 flex-1">
              {exchangesLoading ? (
                <div className="py-10 text-center text-xs text-[#64748b]">
                  Loading available exchanges...
                </div>
              ) : (
                (() => {
                  const q = exchangeSearchQuery.trim().toLowerCase();
                  const qDigits = exchangeSearchQuery.replace(/[^0-9]/g, "");
                  const filtered = availableExchanges.filter((ex) => {
                    if (!q) return true;
                    const exMobileDigits = (ex.customerMobile || "").replace(/[^0-9]/g, "");
                    if (qDigits.length >= 3 && exMobileDigits.includes(qDigits)) return true;
                    return (
                      ex.customerMobile?.toLowerCase().includes(q) ||
                      ex.customerName?.toLowerCase().includes(q) ||
                      ex.exchangeNo?.toLowerCase().includes(q) ||
                      ex.billNo?.toLowerCase().includes(q) ||
                      ex.items?.some((i) => i.title?.toLowerCase().includes(q))
                    );
                  });

                  if (filtered.length === 0) {
                    return (
                      <div className="py-10 text-center text-xs text-[#64748b]">
                        No available exchange credit found for &ldquo;{exchangeSearchQuery || "all"}&rdquo;.
                        Use <span className="font-medium text-[#0f172a]">Add Return / Exchange</span> above the items list or create an Exchange record first.
                      </div>
                    );
                  }

                  return filtered.map((ex) => (
                    <div
                      key={ex.id}
                      className="rounded-[3px] border border-[#cbd5e1] bg-white hover:border-[#60acd6] hover:bg-[#eef7fc] p-3.5 flex items-center justify-between gap-3 transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="rounded-[3px] bg-[#e6e8fa] border border-[#c7cbe8] text-[#312e81] font-mono font-medium text-[10px] px-1.5 py-0.5">
                            {ex.exchangeNo}
                          </span>
                          {ex.customerMobile && (
                            <span className="rounded-[3px] bg-[#ddf7ec] border border-[#99d8b5] px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-[#0e6b4c]">
                              Mob: {ex.customerMobile}
                            </span>
                          )}
                          <span className="text-[10px] text-[#64748b]">
                            {new Date(ex.timestamp || ex.createdAt).toLocaleDateString("en-IN")}
                          </span>
                        </div>
                        <div className="mt-1 text-xs font-medium text-[#0f172a]">
                          {ex.customerName || "Customer"}{" "}
                          {ex.billNo ? (
                            <span className="font-mono font-normal text-[#64748b]">
                              (Bill: {ex.billNo})
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#475569] truncate">
                          Exchanged:{" "}
                          {(ex.items || [])
                            .map((i) => `${i.title} × ${i.quantity}`)
                            .join(", ")}
                        </div>
                      </div>

                      <div className="text-right shrink-0 space-y-1.5">
                        <div className="text-sm font-mono font-medium text-[#0e6b4c]">
                          -₹{ex.exchangeValue.toFixed(2)}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleSelectExchange(ex)}
                          className="rounded-[3px] border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-3 py-1.5 text-[11px] font-medium text-white cursor-pointer"
                        >
                          Add Exchange Value
                        </button>
                      </div>
                    </div>
                  ));
                })()
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: ADMIN EMAIL OTP VERIFICATION FOR BILL DATE ================= */}
      {otpModalTargetDate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setOtpModalTargetDate(null)}
        >
          <div
            className="w-full max-w-md rounded-[3px] bg-white shadow-xl border border-[#cbd5e1] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-2.5 border-b border-[#96410f] bg-[#b85418] text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="h-7 w-7 rounded-[3px] bg-white text-[#b85418] flex items-center justify-center border border-[#cbd5e1]">
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-medium text-white">
                    Admin OTP Required for Date Change
                  </h3>
                  <p className="text-[11px] text-white/80">
                    Billing for <span className="font-mono font-medium text-white">{otpModalTargetDate}</span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOtpModalTargetDate(null)}
                className="h-7 w-7 rounded-[3px] hover:bg-white/15 flex items-center justify-center text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleVerifyDateOtp(e)} className="p-5 space-y-4 text-xs">
              <div className="rounded-[3px] border border-[#cbd5e1] bg-[#f8fafc] p-3 flex items-start gap-2.5 text-[#334155]">
                <Mail className="h-4 w-4 text-[#15803d] shrink-0 mt-0.5" />
                <div>
                  {otpSending ? (
                    <span>Sending a secure 6-digit OTP to Admin Email...</span>
                  ) : otpSent ? (
                    <span>
                      A 6-digit OTP was sent to{" "}
                      <span className="font-mono font-medium text-[#0f172a]">{otpMaskedEmail}</span>. Enter
                      it below (valid for 5 minutes).
                    </span>
                  ) : (
                    <span>
                      Staff members need Admin Email OTP approval to bill for past or future dates.
                    </span>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block font-medium text-[#991b1b]">Enter 6-Digit Admin OTP</label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  autoFocus
                  value={otpCodeInput}
                  onChange={(e) => setOtpCodeInput(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))}
                  placeholder="000000"
                  className="w-full h-11 rounded-[3px] border border-[#cbd5e1] bg-white px-4 text-center text-lg font-mono font-medium tracking-[0.4em] text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                />
              </div>

              {otpError && (
                <div className="rounded-[3px] border border-[#e2b4b4] bg-[#f6dfe1] px-3 py-2 text-[#8b1e2b] font-medium flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{otpError}</span>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#cbd5e1]">
                <button
                  type="button"
                  disabled={otpSending}
                  onClick={() => void sendAdminDateOtp(otpModalTargetDate)}
                  className="text-xs font-medium text-[#157444] hover:underline disabled:opacity-50 cursor-pointer"
                >
                  {otpSending ? "Sending..." : "Resend OTP"}
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setOtpModalTargetDate(null)}
                    className="rounded-[3px] border border-[#cbd5e1] bg-white px-3.5 py-1.5 font-medium text-[#334155] hover:bg-[#f1f5f9] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={otpVerifying || otpCodeInput.trim().length !== 6}
                    className="rounded-[3px] border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-4 py-1.5 font-medium text-white disabled:opacity-50 cursor-pointer"
                  >
                    {otpVerifying ? "Verifying..." : "Verify & Unlock Date"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: KEYBOARD SHORTCUTS REFERENCE (F1) ================= */}
      {showShortcutsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-2xl rounded-[3px] bg-white border border-[#cbd5e1] shadow-xl overflow-hidden flex flex-col max-h-[85vh]">
            <div className="px-4 py-2.5 border-b border-[#96410f] flex items-center justify-between bg-[#b85418] text-white shrink-0">
              <div className="flex items-center gap-2">
                <Keyboard className="h-4 w-4 text-white" />
                <div>
                  <h3 className="text-sm font-medium text-white">POS Billing Keyboard Shortcuts</h3>
                  <p className="text-[10px] text-white/80">Fast mouse-free controls for every button &amp; dropdown</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowShortcutsModal(false)}
                className="h-7 w-7 rounded-[3px] hover:bg-white/15 flex items-center justify-center text-white cursor-pointer"
                title="Close (Esc)"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-[#f8fafc]">
              {[
                {
                  group: "Scanning & Items",
                  items: [
                    ["F2", "Focus Barcode Input (Enter adds / empty jumps to Add. Dis)"],
                    ["F3", "Search Custom Product Dropdown (↑/↓/Enter)"],
                    ["Alt + Q", "Toggle Camera Barcode Scanner"],
                    ["Enter / ↑ / ↓ (in Add. Dis)", "Move Next / Prev Item Additional Discount"],
                    ["Ctrl + ↑ / ↓", "Move Highlighted Cart Row"],
                    ["Alt + = / Alt + -", "Increase / Decrease Active Row Qty"],
                    ["Shift + Del", "Remove Highlighted Cart Row"],
                  ],
                },
                {
                  group: "Return / Exchange Deduction",
                  items: [
                    ["Alt + Z", "Toggle Add Return / Exchange Bar"],
                    ["Alt + 6", "Switch Scan Mode to Return (-)"],
                    ["Alt + 7", "Switch Scan Mode to Exchange (-)"],
                    ["Alt + 8", "Focus Return / Exchange Reason Dropdown"],
                  ],
                },
                {
                  group: "Header & Dropdowns",
                  items: [
                    ["F4", "Search / Open Customer Dropdown (↑/↓/Enter)"],
                    ["Shift + F4", "Open Add New Customer Modal"],
                    ["Alt + N", "Focus Customer Mobile Phone Input"],
                    ["Alt + Y", "Focus / Open Billing Date Picker"],
                    ["F6", "Open Default Staff Code Dropdown"],
                    ["Shift + F6", "Open Cart Row Staff Code Dropdown"],
                  ],
                },
                {
                  group: "Discounts, Payment & Settle",
                  items: [
                    ["F7 / Shift + F7", "Coupon Modal / Focus Additional Discount"],
                    ["Alt + 9 / Alt + 0", "Switch Additional Discount % / ₹"],
                    ["F8 / Shift + F8", "Exchange Modal / Apply First Exchange"],
                    ["Alt + 1 / 2 / 3 / 4", "Cash / UPI / Card / Split Payment"],
                    ["Alt + 5", "Focus Payment Mode Dropdown"],
                    ["Alt + J / Shift+F5", "Amount Received / Auto-Fill Split Diff"],
                    ["Alt + /", "Focus Customer Notes"],
                    ["F9 / F10 / Shift+F10", "Hold Draft / Open Drafts / Sales Ledger"],
                    ["Alt + Del", "Clear All Cart Items"],
                    ["Shift + Enter / F12", "Settle & Print / Refund"],
                  ],
                },
              ].map((sec) => (
                <div key={sec.group} className="rounded-[3px] border border-[#cbd5e1] bg-white overflow-hidden">
                  <div className="border-b border-[#60acd6] bg-[#83c7ed] px-3 py-1.5 text-[11px] font-medium text-[#0f172a]">
                    {sec.group}
                  </div>
                  <div className="divide-y divide-[#e2e8f0]">
                    {sec.items.map(([key, desc]) => (
                      <div key={key} className="px-3 py-1.5 flex items-center justify-between gap-2">
                        <span className="text-[11px] text-[#334155]">{desc}</span>
                        <kbd className="shrink-0 rounded-[3px] border border-[#cbd5e1] bg-[#f4f5f7] px-1.5 py-0.5 text-[10px] font-mono font-medium text-[#0f172a]">
                          {key}
                        </kbd>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
