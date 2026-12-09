"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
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
import { printThermalReceipt, printA4Invoice } from "@/lib/printReceipt";
import { getPrinterState, isHardwarePrinterConnected } from "@/lib/thermalPrinter";
import SearchableDropdown from "@/components/SearchableDropdown";
import ReturnExchangeModal from "@/components/ReturnExchangeModal";
import type { ExchangeRecord } from "@/lib/returnsExchanges";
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
  ChevronRight, 
  X, 
  Sparkles, 
  AlertCircle, 
  ShoppingBag, 
  ArrowRight, 
  ArrowLeftRight,
  BadgePercent, 
  Check, 
  Layers,
  Camera,
  Calendar,
  Lock,
  Mail,
  Phone,
  ShieldCheck,
  Volume2,
  FolderOpen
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

export default function PosBillingView() {
  const { isAdmin, canEdit } = useAuth();
  const isEditable = canEdit("/pos");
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
  const barcodeInputRef = useRef<HTMLInputElement>(null);
  const productSearchInputRef = useRef<HTMLInputElement>(null);
  const customerSearchInputRef = useRef<HTMLInputElement>(null);
  const pendingAmountQtyRef = useRef<HTMLInputElement>(null);
  const shortcutHandlersRef = useRef<{
    handleSettle: () => void;
    handleDraft: () => void;
    handleOpenExchange: () => void;
    handleClear: () => void;
    handlePaymentMode: (nextMode: "cash" | "upi" | "card" | "split") => void;
  }>({
    handleSettle: () => {},
    handleDraft: () => {},
    handleOpenExchange: () => {},
    handleClear: () => {},
    handlePaymentMode: () => {},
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
  const [showReturnExchangeModal, setShowReturnExchangeModal] = useState<boolean>(false);
  const [exchangeSearchQuery, setExchangeSearchQuery] = useState<string>("");
  const [availableExchanges, setAvailableExchanges] = useState<ExchangeRecord[]>([]);
  const [exchangesLoading, setExchangesLoading] = useState<boolean>(false);
  const [showDraftsDrawer, setShowDraftsDrawer] = useState<boolean>(false);
  const [showSettleSuccessModal, setShowSettleSuccessModal] = useState<boolean>(false);
  const [settledBillResult, setSettledBillResult] = useState<SettledBill | null>(null);
  const [inspectingCoupon, setInspectingCoupon] = useState<DiscountItem | null>(null);

  // Draft bills stored in localStorage
  const [draftedBills, setDraftedBills] = useState<DraftBill[]>([]);

  // Toast
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Customer search & modal state
  const [customerSearchQuery, setCustomerSearchQuery] = useState<string>("");
  const [showCustomerDropdown, setShowCustomerDropdown] = useState<boolean>(false);
  const [settlingBill, setSettlingBill] = useState<boolean>(false);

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
      !showReturnExchangeModal &&
      !showDraftsDrawer &&
      !showSettleSuccessModal &&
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
    showReturnExchangeModal,
    showDraftsDrawer,
    showSettleSuccessModal,
    pendingAmountProduct,
    pendingApplyAllEmployee,
    otpModalTargetDate,
    showProductDropdown,
    showCustomerDropdown,
    cartItems.length,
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

  // Add item from scanned Purchase barcode (groups by same Short Code if variant, or same Product if no Short Code)
  const addPurchaseRecordToCart = (
    pur: Partial<PurchaseEntryRecord>,
    scannedCode: string,
    trackUniqueBarcode = true
  ) => {
    const itemTitle = String(pur.productName || "Untitled Product");
    const salePrice = Number(pur.salePrice) || Number(pur.listPrice) || 0;
    const cleanScanned = scannedCode.trim();
    const scannedLower = cleanScanned.toLowerCase();
    const normProductId = String(pur.productId || "");
    const normShortcode = String(pur.shortcode || "").trim().toUpperCase();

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
      const itemShortcode = (item.shortcode || "").trim().toUpperCase();
      const samePrice = Math.abs(Number(item.price) - salePrice) < 0.001;
      if (!samePrice) return false;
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
        updated[existingIndex] = {
          ...existing,
          scannedBarcodes: trackUniqueBarcode ? [...prevCodes, cleanScanned] : prevCodes,
          quantity: newQty,
          total: newQty * existing.price - existing.discount,
        };
        return updated;
      }

      const newItem: PosCartItem = {
        id: `item_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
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
        listPrice: Number(pur.listPrice) || 0,
        discountRupees: Number(pur.discountRupees) || 0,
        categoryName: String(pur.categoryName || "General"),
        price: salePrice,
        quantity: 1,
        discount: 0,
        total: salePrice,
        gstRate: 5,
        employeeDocId: "",
        employeeId: "",
        employeeName: "",
        employeeRole: "",
      };
      return [newItem, ...prev];
    });

    if (trackUniqueBarcode && cleanScanned) {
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
    setToast({
      type: "success",
      message: alreadyInCart
        ? `Increased qty for ${normShortcode ? `${itemTitle} [${normShortcode}]` : itemTitle} (${cleanScanned})`
        : `Added ${itemTitle}${normShortcode ? ` [${normShortcode}]` : ""} (${cleanScanned}) — select Staff required`,
    });
    setBarcodeInput("");
  };

  // Add product to cart with explicit entered amount (groups by shortcode if present, else productId without shortcode)
  const handleAddProductWithAmount = (
    product: ProductItem,
    unitPrice: number,
    qty = 1,
    scannedUniqueBarcode?: string
  ) => {
    const displayName = product.name || product.title || "Untitled Product";
    const safePrice = Number(unitPrice) || 0;
    const safeQty = Math.max(1, Math.floor(qty));
    const cleanScanned = scannedUniqueBarcode?.trim() || "";
    const targetBarcode = cleanScanned || product.barcode || "";
    const normShortcode = (product.shortcode || "").trim().toUpperCase();

    if (cleanScanned && isBarcodeAlreadyInCart(cleanScanned)) {
      playScanBeep("error");
      setToast({
        type: "error",
        message: `Duplicate barcode (${cleanScanned}) is already selected — not acceptable!`,
      });
      setBarcodeInput("");
      return;
    }

    setCartItems((prev) => {
      const existingIndex = prev.findIndex((item) => {
        const itemShortcode = (item.shortcode || "").trim().toUpperCase();
        const samePrice = Math.abs(Number(item.price) - safePrice) < 0.001;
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
        updated[existingIndex] = {
          ...existing,
          scannedBarcodes: cleanScanned ? [...prevCodes, cleanScanned] : prevCodes,
          quantity: newQty,
          total: newQty * existing.price - existing.discount,
        };
        return updated;
      }

      const newItem: PosCartItem = {
        id: `item_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        productId: product.id,
        variantId: "",
        title: displayName,
        barcode: targetBarcode,
        scannedBarcodes: cleanScanned ? [cleanScanned] : [],
        shortcode: normShortcode,
        sku: product.sku || "",
        categoryName: product.categoryName || "General",
        price: safePrice,
        quantity: safeQty,
        discount: 0,
        total: safePrice * safeQty,
        gstRate: product.gstRate || 5,
        employeeDocId: "",
        employeeId: "",
        employeeName: "",
        employeeRole: "",
      };
      return [newItem, ...prev];
    });

    if (cleanScanned) {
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
    setToast({
      type: "success",
      message: `Added ${displayName} at ₹${safePrice.toFixed(2)} — select Staff required`,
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

    // Live check in Firestore used_barcodes (Sold), reserved_barcodes (Reserved in POS), & O(1) barcode_index in parallel
    setScanningBarcode(true);
    try {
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

      // 1. O(1) in-memory map hit (zero array scan)
      if (cachedInMap) {
        addPurchaseRecordToCart(cachedInMap, code, true);
        return;
      }

      // 2. O(1) direct Firestore barcode_index hit (~300B doc)
      if (indexSnap && indexSnap.exists()) {
        const idx = indexSnap.data() as BarcodeIndexEntry;
        const indexedPur: Partial<PurchaseEntryRecord> = {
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
        };
        barcodeMapRef.current.set(codeLower, indexedPur);
        addPurchaseRecordToCart(indexedPur, code, true);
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
        addPurchaseRecordToCart(pur, code, true);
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

  const handleBarcodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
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

  // Collect tracked unique barcodes from one or more cart items
  const collectBarcodesFromItems = (itemsList: PosCartItem[]): string[] => {
    const out: string[] = [];
    for (const item of itemsList) {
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

  // Update item quantity (releasing excess barcodes from Reserved in POS when reduced)
  const handleUpdateQuantity = (lineId: string, newQty: number) => {
    if (newQty <= 0) {
      handleRemoveItem(lineId);
      return;
    }
    const targetItem = cartItems.find((item) => item.id === lineId);
    if (targetItem && Array.isArray(targetItem.scannedBarcodes) && newQty < targetItem.scannedBarcodes.length) {
      const removedCodes = targetItem.scannedBarcodes.slice(newQty);
      if (removedCodes.length > 0) {
        void releaseReservedBarcodes(db, removedCodes).catch(() => {});
      }
    }
    setCartItems(
      cartItems.map((item) =>
        item.id === lineId
          ? {
              ...item,
              quantity: newQty,
              scannedBarcodes: Array.isArray(item.scannedBarcodes)
                ? item.scannedBarcodes.slice(0, newQty)
                : item.scannedBarcodes,
              total: newQty * item.price - item.discount,
            }
          : item
      )
    );
  };

  // Remove item and release its POS-reserved barcodes back to Available
  const handleRemoveItem = (lineId: string) => {
    const targetItem = cartItems.find((item) => item.id === lineId);
    if (targetItem) {
      const codesToRelease = collectBarcodesFromItems([targetItem]);
      if (codesToRelease.length > 0) {
        void releaseReservedBarcodes(db, codesToRelease).catch(() => {});
      }
    }
    setCartItems(cartItems.filter((item) => item.id !== lineId));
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
    setToast({
      type: "success",
      message: `Assigned Employee Code ${emp.employeeId} to all ${cartItems.length} line items!`,
    });
  };

  // Calculate bill totals
  const subtotal = cartItems.reduce((acc, item) => acc + item.price * item.quantity, 0);
  const totalQuantity = cartItems.reduce((acc, item) => acc + item.quantity, 0);

  // Calculate coupon discount
  let discountAmount = 0;
  if (appliedCoupon) {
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

  // Tax calculation (5% inclusive) + Exchange deduction
  const subtotalAfterDiscount = Math.max(0, subtotal - discountAmount);
  const rawExchangeValue = appliedExchange ? Number(appliedExchange.exchangeValue || 0) : 0;
  const exchangeCreditApplied = Number(
    Math.min(subtotalAfterDiscount, rawExchangeValue).toFixed(2)
  );
  const netPayableSubtotal = Math.max(0, subtotalAfterDiscount - exchangeCreditApplied);
  const taxAmount = (netPayableSubtotal * 5) / 105; // 5% GST inclusive
  const finalTotal = Math.round(netPayableSubtotal);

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
    setExchangeSearchQuery(selectedCustomer?.mobile || "");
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
      if (matched) setSelectedCustomer(matched);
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

    const draftId = activeDraftId || `DRAFT-${Date.now().toString().slice(-6)}`;
    const newDraft: DraftBill = {
      id: draftId,
      createdAt: new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }),
      timestamp: Date.now(),
      customer: selectedCustomer,
      items: cartItems,
      subtotal,
      discountAmount,
      couponCode: appliedCoupon?.code,
      couponName: appliedCoupon?.name,
      taxAmount,
      totalAmount: finalTotal,
      notes: billNotes,
    };

    // Filter out previous version if updating
    const updatedDrafts = [newDraft, ...draftedBills.filter((d) => d.id !== draftId)];
    saveDraftsToStorage(updatedDrafts);

    // Reset current POS
    setCartItems([]);
    setSelectedCustomer(null);
    setAppliedCoupon(null);
    setAppliedExchange(null);
    setActiveDraftId(null);
    setBillNotes("");

    setToast({
      type: "success",
      message: `Bill parked in Drafts! (${newDraft.id})`,
    });
  };

  // Resume drafted bill
  const handleResumeDraft = (draft: DraftBill) => {
    setCartItems(draft.items);
    setSelectedCustomer(draft.customer);
    setActiveDraftId(draft.id);
    setBillNotes(draft.notes || "");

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

  // Settle bill
  const handleSettleBill = async () => {
    if (cartItems.length === 0) {
      setToast({ type: "error", message: "Please scan or add items before settling." });
      return;
    }

    // Require employee selection on every line item for employee sales tracking
    const missingEmployeeItem = cartItems.find((item) => !item.employeeDocId);
    if (missingEmployeeItem) {
      setToast({
        type: "error",
        message: `Select an Employee / Staff for "${missingEmployeeItem.title}" before settling.`,
      });
      return;
    }

    if (paymentMethod === "split") {
      const splitTotal = (splitPayment.cash || 0) + (splitPayment.upi || 0) + (splitPayment.card || 0);
      if (splitTotal !== finalTotal) {
        setToast({
          type: "error",
          message: `Split payment sum (₹${splitTotal}) does not match Total (₹${finalTotal}). Difference: ₹${finalTotal - splitTotal}`,
        });
        return;
      }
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
      const billNo = await generateDailyBillNumber(billDateObj);

      // Clean customer object to ensure no undefined fields
      const cleanCustomer = selectedCustomer
        ? {
            id: selectedCustomer.id || "",
            customerCode: selectedCustomer.customerCode || "",
            customerName: selectedCustomer.customerName || "Customer",
            mobile: selectedCustomer.mobile || "",
            city: selectedCustomer.city || "",
            address: selectedCustomer.address || "",
            email: selectedCustomer.email || "",
          }
        : null;

      // Clean items to ensure no undefined fields
      const cleanItems = cartItems.map((item) => ({
        id: item.id || `item_${Date.now()}`,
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
        categoryName: item.categoryName || "General",
        price: Number(item.price) || 0,
        quantity: Number(item.quantity) || 1,
        discount: Number(item.discount) || 0,
        total: Number(item.total) || 0,
        gstRate: Number(item.gstRate) || 5,
        employeeDocId: item.employeeDocId || "",
        employeeId: item.employeeId || "",
        employeeName: item.employeeName || "",
        employeeRole: item.employeeRole || "",
      }));

      const grossSubtotal = cleanItems.reduce((acc, it) => {
        const lu =
          typeof it.listPrice === "number" && it.listPrice > it.price
            ? it.listPrice
            : it.price;
        return acc + lu * (Number(it.quantity) || 1);
      }, 0);
      const isCustomerDiscount = appliedCoupon?.type === "customer";
      const customerDiscountAmount = isCustomerDiscount ? Number(discountAmount) || 0 : 0;
      const couponDiscountAmount = isCustomerDiscount ? 0 : Number(discountAmount) || 0;

      const newBill: SettledBill = {
        id: "",
        billNo,
        date: billDateObj.toISOString(),
        timestamp: billDateObj.getTime(),
        customer: cleanCustomer,
        items: cleanItems,
        itemCount: cleanItems.length,
        totalQuantity,
        subtotal: Number(subtotal) || 0,
        grossSubtotal: Math.round(grossSubtotal * 100) / 100,
        discountAmount: Number(discountAmount) || 0,
        customerDiscountAmount: Math.round(customerDiscountAmount * 100) / 100,
        couponDiscountAmount: Math.round(couponDiscountAmount * 100) / 100,
        couponCode: appliedCoupon?.code || "",
        couponName: appliedCoupon?.name || "",
        ...(appliedExchange
          ? {
              exchangeId: appliedExchange.id,
              exchangeNo: appliedExchange.exchangeNo,
              exchangeBillNo: appliedExchange.billNo,
              exchangeAmount: Number(exchangeCreditApplied) || 0,
            }
          : {}),
        taxAmount: Number(taxAmount) || 0,
        totalAmount: Number(finalTotal) || 0,
        paymentMethod,
        paymentSplit: paymentMethod === "split" ? splitPayment : { cash: finalTotal, upi: 0, card: 0 },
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

      // Mark all scanned unique barcodes in this settled bill as USED so they cannot be scanned/sold again
      try {
        const soldNowIso = new Date().toISOString();
        const usedRecords: Array<{
          barcode: string;
          productId: string;
          productTitle: string;
          shortcode: string;
          price: number;
        }> = [];
        for (const item of cleanItems) {
          const itemCodes = Array.isArray(item.scannedBarcodes) ? [...item.scannedBarcodes] : [];
          if (
            itemCodes.length === 0 &&
            item.barcode &&
            item.barcode.trim().toUpperCase() !== (item.shortcode || "").trim().toUpperCase()
          ) {
            itemCodes.push(item.barcode.trim());
          }
          for (const rawBc of itemCodes) {
            const bc = rawBc.trim();
            if (!bc) continue;
            usedRecords.push({
              barcode: bc,
              productId: item.productId || "",
              productTitle: item.title || "",
              shortcode: item.shortcode || "",
              price: Number(item.price) || 0,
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

      // Mark applied exchange as redeemed so credit cannot be double-used
      if (appliedExchange?.id) {
        await updateDoc(doc(db, "exchanges", appliedExchange.id), {
          status: "redeemed",
          redeemedBillId: docRef.id,
          redeemedBillNo: billNo,
          redeemedAmount: Number(exchangeCreditApplied) || 0,
          redeemedAt: new Date().toISOString(),
        }).catch((e) => console.warn("Failed to mark exchange redeemed:", e));
      }

      // If originated from draft, remove it from drafts
      if (activeDraftId) {
        const remainingDrafts = draftedBills.filter((d) => d.id !== activeDraftId);
        saveDraftsToStorage(remainingDrafts);
      }

      // Decrement product totalStock & record lastSoldAt in Firestore
      try {
        for (const item of cartItems) {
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

      setSettledBillResult(newBill);
      setShowSettleSuccessModal(true);
      setToast({ type: "success", message: `Bill ${billNo} settled successfully!` });

      if (isHardwarePrinterConnected() && getPrinterState().autoPrintOnSettle) {
        void printThermalReceipt(newBill);
      }
    } catch (err) {
      console.error("Error settling bill:", err);
      setToast({ type: "error", message: "Failed to settle bill. Please try again." });
    } finally {
      setSettlingBill(false);
    }
  };

  // Start new bill after settlement
  const handleInitiateNewBill = () => {
    setCartItems([]);
    setSelectedCustomer(null);
    setAppliedCoupon(null);
    setAppliedExchange(null);
    setActiveDraftId(null);
    setBillNotes("");
    setBillDate(getTodayLocalIso());
    setPaymentMethod("cash");
    setSplitPayment({ cash: 0, upi: 0, card: 0 });
    setShowSettleSuccessModal(false);
    setSettledBillResult(null);
    barcodeInputRef.current?.focus();
  };

  // Handle customer created from full CustomerFormModal
  const handleCustomerSavedFromModal = (createdCustomer: CustomerItem) => {
    setCustomers((prev) => [createdCustomer, ...prev]);
    setSelectedCustomer(createdCustomer);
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

  const missingEmployeeCount = cartItems.filter((item) => !item.employeeDocId).length;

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
      handleClear: () => {
        if (cartItems.length > 0 && isEditable) {
          if (confirm("Are you sure you want to clear current billing items?")) {
            const codes = collectBarcodesFromItems(cartItems);
            if (codes.length > 0) {
              void releaseReservedBarcodes(db, codes).catch(() => {});
            }
            setCartItems([]);
            setAppliedCoupon(null);
            setAppliedExchange(null);
            setActiveDraftId(null);
          }
        }
      },
      handlePaymentMode: (nextMode) => {
        selectPaymentMode(nextMode);
      },
    };
  });

  // POS global keyboard shortcuts for every action button (avoids Sidebar Alt+ shortcuts & browser F5/F11)
  useEffect(() => {
    const onPosKeyDown = (e: KeyboardEvent) => {
      const hasOpenModal =
        showAddCustomerModal ||
        showCouponModal ||
        showExchangeModal ||
        showReturnExchangeModal ||
        showDraftsDrawer ||
        showSettleSuccessModal ||
        Boolean(pendingAmountProduct) ||
        Boolean(pendingApplyAllEmployee) ||
        Boolean(otpModalTargetDate);

      if (e.key === "Escape") {
        if (otpModalTargetDate) setOtpModalTargetDate(null);
        else if (showExchangeModal) setShowExchangeModal(false);
        else if (showCouponModal) setShowCouponModal(false);
        else if (showDraftsDrawer) setShowDraftsDrawer(false);
        else if (pendingAmountProduct) setPendingAmountProduct(null);
        return;
      }

      if (hasOpenModal) return;

      if (e.key === "F2") {
        e.preventDefault();
        barcodeInputRef.current?.focus();
        barcodeInputRef.current?.select();
        return;
      }
      if (e.key === "F3") {
        e.preventDefault();
        productSearchInputRef.current?.focus();
        productSearchInputRef.current?.select();
        return;
      }
      if (e.key === "F4") {
        e.preventDefault();
        if (e.shiftKey) {
          if (isEditable) setShowAddCustomerModal(true);
        } else {
          customerSearchInputRef.current?.focus();
          customerSearchInputRef.current?.select();
        }
        return;
      }
      if (e.key === "F6") {
        e.preventDefault();
        if (isEditable) setShowReturnExchangeModal(true);
        return;
      }
      if (e.key === "F7") {
        e.preventDefault();
        setShowCouponModal(true);
        return;
      }
      if (e.key === "F8") {
        e.preventDefault();
        shortcutHandlersRef.current.handleOpenExchange();
        return;
      }
      if (e.key === "F9") {
        e.preventDefault();
        shortcutHandlersRef.current.handleDraft();
        return;
      }
      if (e.key === "F10") {
        e.preventDefault();
        setShowDraftsDrawer(true);
        return;
      }
      if (e.key === "F12" || (e.ctrlKey && e.key === "Enter")) {
        e.preventDefault();
        shortcutHandlersRef.current.handleSettle();
        return;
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
    showReturnExchangeModal,
    showSettleSuccessModal,
  ]);

  const isNonTodayDate = billDate !== getTodayLocalIso();

  return (
    <div className="flex flex-1 flex-col lg:h-full bg-white font-sans text-zinc-900 select-none lg:overflow-hidden">
      <Toast toast={toast} onClose={() => setToast(null)} />

      {/* Top Page Header matching Products / Customers / Sales design language */}
      <div className="border-b border-zinc-200 bg-white px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <div className="flex items-center gap-2 text-xs text-zinc-500 mb-1">
            <span>Sales Manager</span>
            <span className="text-zinc-300">/</span>
            <span className="font-semibold text-zinc-800">POS Terminal</span>
            <span className="rounded border border-emerald-500/30 bg-emerald-50 px-1.5 py-0.2 text-[10px] font-mono font-medium text-emerald-700">
              LANE #01
            </span>
            {activeDraftId && (
              <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.2 text-[10px] font-mono font-semibold text-amber-800">
                PARKED: {activeDraftId}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-lg font-bold text-zinc-900 tracking-tight">POS Billing Terminal</h1>
            <span className="rounded-full bg-zinc-100 border border-zinc-200 px-2 py-0.5 text-[11px] font-mono font-semibold text-zinc-700">
              {cartItems.length} {cartItems.length === 1 ? "line" : "lines"} • {totalQuantity} pcs
            </span>
          </div>
        </div>

        {/* Top Action Controls + Billing Date Selector */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Billing Date Selector (Default Today; Non-today requires Admin Email OTP for Staff, bypassed for Super Admin) */}
          <div
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs shadow-2xs ${
              isNonTodayDate
                ? "border-amber-300 bg-amber-50/70 text-amber-900"
                : "border-zinc-200 bg-zinc-50 text-zinc-700"
            }`}
          >
            <Calendar className="h-3.5 w-3.5 text-[#107548] shrink-0" />
            <span className="text-[10.5px] font-semibold text-zinc-500 hidden sm:inline">
              Bill Date:
            </span>
            <input
              type="date"
              value={billDate}
              onChange={(e) => void handleBillDateChange(e.target.value)}
              disabled={!isEditable}
              className="bg-transparent font-mono text-xs font-bold text-zinc-900 focus:outline-hidden cursor-pointer"
              title={
                isAdmin
                  ? "Super Admin: select any billing date without OTP"
                  : "Staff: changing away from today's date requires Admin Email OTP"
              }
            />
            {isAdmin ? (
              <span className="rounded bg-emerald-100 border border-emerald-200 px-1 py-0.2 text-[9px] font-mono font-bold text-emerald-800">
                ADMIN
              </span>
            ) : isNonTodayDate && verifiedOtpDate === billDate ? (
              <span className="rounded bg-emerald-100 border border-emerald-200 px-1 py-0.2 text-[9px] font-mono font-bold text-emerald-800">
                OTP OK
              </span>
            ) : !isNonTodayDate ? (
              <span className="rounded bg-zinc-200/70 px-1 py-0.2 text-[9px] font-mono font-semibold text-zinc-600">
                TODAY
              </span>
            ) : (
              <Lock className="h-3 w-3 text-amber-600 shrink-0" />
            )}
          </div>

          {isEditable && (
            <button
              type="button"
              onClick={() => setShowReturnExchangeModal(true)}
              className="flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 shadow-2xs cursor-pointer transition-colors"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              <span>Return &amp; Exchange</span>
              <kbd className="rounded bg-white/80 border border-blue-200 px-1 text-[10px] font-mono text-blue-700">
                F6
              </kbd>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowDraftsDrawer(true)}
            className="flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 shadow-2xs cursor-pointer transition-colors"
          >
            <Clock className="h-3.5 w-3.5 text-zinc-500" />
            <span>Drafted Bills</span>
            {draftedBills.length > 0 && (
              <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-mono font-bold text-white">
                {draftedBills.length}
              </span>
            )}
            <kbd className="rounded bg-zinc-100 border border-zinc-200 px-1 text-[10px] font-mono text-zinc-500">
              F10
            </kbd>
          </button>

          <Link
            href="/sales"
            className="flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 shadow-2xs cursor-pointer transition-colors"
          >
            <FileText className="h-3.5 w-3.5 text-zinc-500" />
            <span>Sales Ledger</span>
          </Link>

          {cartItems.length > 0 && isEditable && (
            <button
              type="button"
              onClick={() => {
                if (confirm("Are you sure you want to clear current billing items?")) {
                  const codes = collectBarcodesFromItems(cartItems);
                  if (codes.length > 0) {
                    void releaseReservedBarcodes(db, codes).catch(() => {});
                  }
                  setCartItems([]);
                  setAppliedCoupon(null);
                  setAppliedExchange(null);
                  setActiveDraftId(null);
                }
              }}
              className="flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50/70 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 cursor-pointer transition-colors"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Clear</span>
              <kbd className="rounded bg-white/80 border border-rose-200 px-1 text-[10px] font-mono text-rose-700">
                Alt+Del
              </kbd>
            </button>
          )}
        </div>
      </div>

      {/* Main Content Area (Split Screen on Desktop, Stacked App Layout on Mobile) */}
      <div className="flex-1 flex flex-col lg:flex-row lg:min-h-0 lg:overflow-hidden">
        {/* ================= LEFT SIDE: BARCODE SCANNER & ITEM CART ================= */}
        <div className="flex-1 flex flex-col border-b lg:border-b-0 lg:border-r border-zinc-200 bg-zinc-50/40 min-w-0 lg:overflow-hidden">
          {/* Mobile Top Camera Barcode Scanner Bar (Mobile-first quick scan) */}
          <div className="lg:hidden border-b border-zinc-200 bg-white px-3 py-2 space-y-2 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={!isEditable}
                onClick={() => {
                  unlockScanAudio();
                  setCameraError("");
                  setCameraScannerOpen((prev) => !prev);
                }}
                className={`flex-1 flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-bold shadow-xs transition-all cursor-pointer disabled:opacity-50 ${
                  cameraScannerOpen
                    ? "bg-rose-600 hover:bg-rose-700 text-white"
                    : "bg-[#107548] hover:bg-[#0e633d] text-white active:scale-[0.99]"
                }`}
              >
                {cameraScannerOpen ? (
                  <>
                    <X className="h-4 w-4" />
                    <span>Close Barcode Scanner</span>
                  </>
                ) : (
                  <>
                    <Camera className="h-4 w-4" />
                    <span>Scan Barcode with Camera</span>
                    <kbd className="rounded bg-white/20 px-1 text-[10px] font-mono">Alt+Q</kbd>
                    <Volume2 className="h-3.5 w-3.5 opacity-80" />
                  </>
                )}
              </button>
            </div>

            {cameraScannerOpen && (
              <div className="rounded-xl border border-zinc-200 bg-zinc-950 overflow-hidden shadow-inner">
                <div className="relative h-[148px] w-full overflow-hidden bg-zinc-950 flex items-center justify-center">
                  <div
                    id="pos-mobile-barcode-reader"
                    className="w-full shrink-0 bg-zinc-950"
                  />

                  {/* Compact edge-to-edge aim laser overlay */}
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-4">
                    <div className="w-full h-[2px] bg-emerald-400/80 shadow-[0_0_8px_rgba(52,211,153,0.9)] rounded-full" />
                  </div>

                  <div className="pointer-events-none absolute top-1.5 left-2 right-2 flex items-center justify-between text-[10px] font-mono text-white/90">
                    <span className="inline-flex items-center gap-1 rounded bg-black/55 px-1.5 py-0.5 backdrop-blur-xs">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                      <span>LIVE</span>
                    </span>
                    <span className="inline-flex items-center gap-1 rounded bg-black/55 px-1.5 py-0.5 text-emerald-300 backdrop-blur-xs">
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
          </div>

          {/* Barcode & Product Search Bar */}
          <div className="px-4 py-3 bg-white border-b border-zinc-200 space-y-2 shrink-0">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              {/* Hardware Barcode Scanner Input */}
              <form onSubmit={handleBarcodeSubmit} className="flex-1 relative">
                <Barcode className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-emerald-600" />
                <input
                  ref={barcodeInputRef}
                  type="text"
                  placeholder="Scan barcode [F2] & press Enter..."
                  value={barcodeInput}
                  onChange={(e) => setBarcodeInput(e.target.value)}
                  className="w-full h-9 rounded-lg border border-zinc-200 bg-zinc-50/70 pl-9 pr-24 text-xs font-mono text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-500 focus:bg-white focus:outline-hidden transition-colors"
                />
                <button
                  type="submit"
                  disabled={scanningBarcode}
                  className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex items-center gap-1 rounded-md bg-[#107548] hover:bg-[#0e633d] disabled:opacity-60 px-2.5 py-1 text-[11px] font-medium text-white cursor-pointer transition-colors"
                >
                  <span>{scanningBarcode ? "Finding..." : "Add"}</span>
                  <kbd className="rounded bg-white/20 px-1 text-[9.5px] font-mono">F2</kbd>
                </button>
              </form>

              {/* Manual Product Search */}
              <div className="relative w-full sm:w-64">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400" />
                <input
                  ref={productSearchInputRef}
                  type="text"
                  placeholder="Search item / SKU... [F3]"
                  value={productSearchQuery}
                  onChange={(e) => {
                    setProductSearchQuery(e.target.value);
                    setShowProductDropdown(true);
                  }}
                  onFocus={() => setShowProductDropdown(true)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && filteredProducts.length > 0) {
                      e.preventDefault();
                      openAmountPromptForProduct(filteredProducts[0]);
                    } else if (e.key === "Escape") {
                      setShowProductDropdown(false);
                    }
                  }}
                  className="w-full h-9 rounded-lg border border-zinc-200 bg-zinc-50/70 pl-8 pr-3 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-500 focus:bg-white focus:outline-hidden transition-colors"
                />

                {/* Dropdown Suggestions */}
                {showProductDropdown && filteredProducts.length > 0 && (
                  <div className="absolute left-0 right-0 top-10 z-50 rounded-lg border border-zinc-200 bg-white shadow-xl max-h-60 overflow-y-auto divide-y divide-zinc-100">
                    {filteredProducts.map((p) => (
                      <div
                        key={p.id}
                        onClick={() => openAmountPromptForProduct(p)}
                        className="p-2.5 hover:bg-emerald-50/60 cursor-pointer transition-colors flex items-center justify-between"
                      >
                        <div className="min-w-0 pr-2">
                          <div className="text-xs font-semibold text-zinc-900 truncate">
                            {(p.shortcode || p.sku) ? (
                              <>
                                <span className="font-mono text-[#107548]">
                                  {p.shortcode || p.sku}
                                </span>
                                <span className="text-zinc-400"> — </span>
                              </>
                            ) : null}
                            {p.title}
                          </div>
                          <div className="text-[10px] text-zinc-500 font-mono truncate">
                            {p.shortcode && p.sku ? `SKU: ${p.sku} • ` : ""}
                            {p.barcode ? `BC: ${p.barcode} • ` : ""}
                            {p.categoryName || "General"}
                            {p.hsnCode ? ` • HSN: ${p.hsnCode}` : ""}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-[11px] font-semibold text-emerald-700">
                            {(p.salePrice || p.listPrice) ? `₹${p.salePrice || p.listPrice}` : "Enter ₹"}
                          </div>
                          <div className="text-[9px] text-zinc-400">Select</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Quick Status Bar */}
            <div className="flex items-center justify-between text-[11px] text-zinc-500 px-0.5 font-mono">
              <span className="flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                <span>Scanner Ready</span>
              </span>
              <span>
                Lines: <strong className="text-zinc-800">{cartItems.length}</strong> | Units:{" "}
                <strong className="text-zinc-800">{totalQuantity}</strong>
              </span>
            </div>
          </div>

          {/* Cart Table List */}
          <div className="flex-1 overflow-y-auto p-4">
            {cartItems.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center rounded-xl border border-dashed border-zinc-200 bg-white p-8 text-center">
                <div className="h-12 w-12 rounded-xl bg-emerald-50 flex items-center justify-center text-emerald-600 mb-3 border border-emerald-200/60">
                  <Scan className="h-6 w-6" />
                </div>
                <h3 className="text-sm font-semibold text-zinc-900">Scan Barcode to Add Items</h3>
                <p className="text-xs text-zinc-500 max-w-sm mt-1">
                  Point your USB/Bluetooth barcode scanner at a product tag, or search by product name or SKU above.
                </p>
                {products.length > 0 && (
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    {products.slice(0, 3).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => openAmountPromptForProduct(p)}
                        className="rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-[11px] font-medium text-zinc-700 hover:bg-emerald-50 hover:border-emerald-300 hover:text-emerald-800 transition-colors cursor-pointer"
                      >
                        + {p.title.slice(0, 22)}{p.title.length > 22 ? "..." : ""}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                {cartItems.map((item, index) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-zinc-200 bg-white p-3.5 shadow-2xs hover:border-zinc-300 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    {/* Item Details */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="flex h-5 w-5 items-center justify-center rounded-md bg-zinc-100 border border-zinc-200 text-[10px] font-mono font-semibold text-zinc-600 shrink-0">
                          {index + 1}
                        </span>
                        <h4 className="text-xs font-semibold text-zinc-900 truncate">{item.title}</h4>
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-zinc-500 font-mono">
                        {Array.isArray(item.scannedBarcodes) && item.scannedBarcodes.length > 0 ? (
                          <span className="bg-emerald-50 rounded px-1.5 py-0.5 border border-emerald-200 text-emerald-800 font-semibold">
                            BC: {item.scannedBarcodes.join(", ")}
                          </span>
                        ) : item.barcode ? (
                          <span className="bg-zinc-100 rounded px-1.5 py-0.5 border border-zinc-200 text-zinc-700">
                            BC: {item.barcode}
                          </span>
                        ) : null}
                        {item.shortcode && (
                          <span className="bg-blue-50 rounded px-1.5 py-0.5 border border-blue-200 text-blue-800 font-bold">
                            SC: {item.shortcode}
                          </span>
                        )}
                        {item.sku && (
                          <span className="bg-zinc-100 rounded px-1.5 py-0.5 border border-zinc-200 text-zinc-700">
                            SKU: {item.sku}
                          </span>
                        )}
                        <span>Rate: ₹{item.price.toFixed(2)}</span>
                        {typeof item.listPrice === "number" && item.listPrice > item.price && (
                          <span className="line-through text-zinc-400">MRP: ₹{item.listPrice.toFixed(0)}</span>
                        )}
                        {typeof item.discountRupees === "number" && item.discountRupees > 0 && (
                          <span className="text-emerald-700">Disc: ₹{item.discountRupees.toFixed(0)}</span>
                        )}
                        <span className="font-sans">• {item.categoryName}</span>
                      </div>

                      {(item.brand || item.size || item.color || item.design) && (
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-zinc-500">
                          {item.brand && <span className="rounded bg-zinc-50 border border-zinc-200 px-1.5 py-0.5">Brand: {item.brand}</span>}
                          {item.size && <span className="rounded bg-zinc-50 border border-zinc-200 px-1.5 py-0.5">Size: {item.size}</span>}
                          {item.color && <span className="rounded bg-zinc-50 border border-zinc-200 px-1.5 py-0.5">Color: {item.color}</span>}
                          {item.design && <span className="rounded bg-zinc-50 border border-zinc-200 px-1.5 py-0.5">Design: {item.design}</span>}
                        </div>
                      )}

                      {/* Staff Selector (Required before settling bill) */}
                      <div
                        className={`mt-2 inline-flex items-center gap-1.5 rounded-lg px-2 py-1 border transition-colors ${
                          item.employeeDocId
                            ? "border-emerald-200 bg-emerald-50/50"
                            : "border-amber-300 bg-amber-50/70"
                        }`}
                      >
                        <User className={`h-3.5 w-3.5 shrink-0 ${item.employeeDocId ? "text-emerald-700" : "text-amber-600"}`} />
                        <span className="text-[10px] font-medium text-zinc-700">Code:</span>
                        <SearchableDropdown
                          size="sm"
                          allowClear
                          className="w-32 sm:w-36!"
                          minMenuWidth={140}
                          placeholder="-- Code --"
                          searchPlaceholder="Search code..."
                          value={item.employeeDocId}
                          onChange={(val) => handleItemEmployeeChange(item.id, val)}
                          options={employees.map((emp) => ({
                            value: emp.id,
                            label: emp.employeeId || emp.id,
                          }))}
                          triggerClassName="py-1! text-[11px]! font-mono font-bold!"
                        />
                      </div>
                    </div>

                    {/* Qty & Price Controls */}
                    <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                      <div className="flex items-center rounded-lg border border-zinc-200 bg-zinc-50 p-0.5">
                        <button
                          type="button"
                          onClick={() => handleUpdateQuantity(item.id, item.quantity - 1)}
                          className="h-6 w-6 rounded flex items-center justify-center text-zinc-600 hover:bg-white hover:text-zinc-900 transition-colors cursor-pointer"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <input
                          type="number"
                          value={item.quantity}
                          onChange={(e) => handleUpdateQuantity(item.id, parseInt(e.target.value) || 1)}
                          className="w-10 text-center font-mono font-semibold text-xs bg-transparent focus:outline-hidden"
                          min="1"
                        />
                        <button
                          type="button"
                          onClick={() => handleUpdateQuantity(item.id, item.quantity + 1)}
                          className="h-6 w-6 rounded flex items-center justify-center text-zinc-600 hover:bg-white hover:text-zinc-900 transition-colors cursor-pointer"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>

                      <div className="text-right min-w-[80px] font-mono">
                        <div className="text-xs font-bold text-zinc-900">₹{item.total.toFixed(2)}</div>
                        <div className="text-[10px] text-zinc-400">₹{item.price} × {item.quantity}</div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleRemoveItem(item.id)}
                        className="h-7 w-7 rounded-lg flex items-center justify-center text-zinc-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                        title="Remove item"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* ================= RIGHT SIDE: CUSTOMER, COUPONS, PAYMENT & SETTLE ================= */}
        <div className="w-full lg:w-[385px] shrink-0 bg-white flex flex-col justify-between lg:min-h-0">
          <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
            {/* 1. Customer Selection Card */}
            <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-zinc-800 flex items-center gap-1.5">
                  <User className="h-3.5 w-3.5 text-zinc-600" />
                  Customer Details
                </span>
                <button
                  type="button"
                  onClick={() => setShowAddCustomerModal(true)}
                  disabled={!isEditable}
                  className="flex items-center gap-1 rounded-md bg-[#107548] hover:bg-[#0e633d] px-2.5 py-1 text-[10px] font-medium text-white disabled:opacity-40 transition-colors cursor-pointer"
                >
                  <Plus className="h-3 w-3" />
                  <span>Add Customer</span>
                  <kbd className="rounded bg-white/20 px-1 text-[9px] font-mono">Shift+F4</kbd>
                </button>
              </div>

              {selectedCustomer ? (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-2.5 flex items-center justify-between">
                  <div>
                    <div className="text-xs font-bold text-zinc-900">{selectedCustomer.customerName}</div>
                    <div className="text-[10px] font-mono text-zinc-600">
                      Mobile: {selectedCustomer.mobile} {selectedCustomer.customerCode ? `• ${selectedCustomer.customerCode}` : ""}
                    </div>
                    {selectedCustomer.city && (
                      <div className="text-[10px] text-zinc-500">City: {selectedCustomer.city}</div>
                    )}
                  </div>
                  <button
                    onClick={() => setSelectedCustomer(null)}
                    className="text-zinc-400 hover:text-zinc-700 text-xs p-1 cursor-pointer"
                    title="Change Customer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <div className="space-y-1.5 relative">
                  <div className="relative">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400" />
                    <input
                      ref={customerSearchInputRef}
                      type="text"
                      placeholder="Search customer mobile, name, or code... [F4]"
                      value={customerSearchQuery}
                      onChange={(e) => {
                        setCustomerSearchQuery(e.target.value);
                        setShowCustomerDropdown(true);
                      }}
                      onFocus={() => setShowCustomerDropdown(true)}
                      className="w-full rounded-md border border-zinc-300 bg-white pl-8 pr-7 py-1.5 text-xs text-zinc-800 placeholder:text-zinc-400 focus:border-emerald-500 focus:outline-hidden"
                    />
                    {customerSearchQuery && (
                      <button
                        type="button"
                        onClick={() => {
                          setCustomerSearchQuery("");
                          setShowCustomerDropdown(false);
                        }}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  {showCustomerDropdown && (
                    <div className="rounded-lg border border-zinc-200 bg-white shadow-lg max-h-48 overflow-y-auto divide-y divide-zinc-100">
                      {filteredCustomers.length > 0 ? (
                        <>
                          {filteredCustomers.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => {
                                setSelectedCustomer(c);
                                setCustomerSearchQuery("");
                                setShowCustomerDropdown(false);
                              }}
                              className="w-full text-left px-2.5 py-2 hover:bg-emerald-50/70 transition-colors flex items-center justify-between gap-2 cursor-pointer"
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-zinc-900 truncate">
                                  {c.customerName}
                                </div>
                                <div className="text-[10px] font-mono text-zinc-500">
                                  {c.mobile} {c.customerCode ? `• ${c.customerCode}` : ""}
                                </div>
                              </div>
                              <span className="text-[10px] text-emerald-700 font-medium shrink-0">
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
                            className="w-full text-left px-2.5 py-2 bg-zinc-50 hover:bg-emerald-50 text-[11px] font-semibold text-emerald-700 flex items-center gap-1.5 cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>Add New Customer</span>
                          </button>
                        </>
                      ) : (
                        <div className="p-3 text-center space-y-2">
                          <div className="text-[11px] text-zinc-500">
                            No customer found for &ldquo;{customerSearchQuery}&rdquo;
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setShowCustomerDropdown(false);
                              setShowAddCustomerModal(true);
                            }}
                            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700 transition-colors cursor-pointer"
                          >
                            <UserPlus className="h-3.5 w-3.5" />
                            <span>Add Customer</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="text-[10px] text-zinc-400 italic">
                    By default, sale is billed under Walk-in Retail Customer.
                  </div>
                </div>
              )}
            </div>

            {/* 2. Coupon Discount Section */}
            <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-zinc-800 flex items-center gap-1.5">
                  <Tag className="h-3.5 w-3.5 text-zinc-600" />
                  Coupons & Discounts
                </span>
                <button
                  type="button"
                  onClick={() => setShowCouponModal(true)}
                  className="flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:text-emerald-800 cursor-pointer"
                >
                  <Sparkles className="h-3 w-3 text-emerald-600" />
                  <span>Available Coupons ({coupons.length})</span>
                </button>
              </div>

              {appliedCoupon ? (
                <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-2.5 flex items-center justify-between">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="rounded bg-emerald-200 text-emerald-900 font-mono font-bold text-[10px] px-1.5 py-0.5">
                        {appliedCoupon.code}
                      </span>
                      <span className="text-xs font-bold text-emerald-950">{appliedCoupon.name}</span>
                    </div>
                    <div className="text-[10px] text-emerald-800 mt-0.5">
                      Discount Value: -₹{discountAmount.toFixed(2)} ({appliedCoupon.value}
                      {appliedCoupon.method === "percentage" ? "%" : " Flat"})
                    </div>
                  </div>
                  <button
                    onClick={() => setAppliedCoupon(null)}
                    className="h-6 w-6 rounded-md hover:bg-emerald-200/60 flex items-center justify-center text-emerald-700 cursor-pointer"
                    title="Remove coupon"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowCouponModal(true)}
                  className="w-full py-2 border border-dashed border-emerald-300 rounded-lg flex items-center justify-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50/40 hover:bg-emerald-50 transition-colors cursor-pointer"
                >
                  <span>+ Apply Coupon / Store Discount</span>
                  <kbd className="rounded bg-white border border-emerald-200 px-1 text-[10px] font-mono text-emerald-700">
                    F7
                  </kbd>
                </button>
              )}
            </div>

            {/* 2B. Include Exchange Credit Section */}
            <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-zinc-800 flex items-center gap-1.5">
                  <ArrowLeftRight className="h-3.5 w-3.5 text-blue-600" />
                  Exchange Adjustment
                </span>
                <button
                  type="button"
                  onClick={() => void handleOpenExchangeModal()}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:text-blue-800 cursor-pointer"
                >
                  <span>Search by Mobile</span>
                  <kbd className="rounded bg-white border border-blue-200 px-1 text-[9.5px] font-mono text-blue-700">
                    F8
                  </kbd>
                </button>
              </div>

              {appliedExchange ? (
                <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="rounded bg-blue-600 text-white font-mono font-bold text-[10px] px-1.5 py-0.5">
                        {appliedExchange.exchangeNo}
                      </span>
                      <span className="text-[11px] font-semibold text-zinc-800 truncate">
                        Bill: {appliedExchange.billNo}
                      </span>
                    </div>
                    <div className="text-[10px] text-blue-800 mt-0.5 font-mono">
                      Deducted: -₹{exchangeCreditApplied.toFixed(2)} (Voucher ₹
                      {appliedExchange.exchangeValue.toFixed(2)})
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAppliedExchange(null)}
                    className="h-6 w-6 rounded-md hover:bg-blue-200/60 flex items-center justify-center text-blue-700 cursor-pointer shrink-0"
                    title="Remove exchange"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleOpenExchangeModal()}
                  className="w-full py-2 border border-dashed border-blue-300 rounded-lg flex items-center justify-center gap-1.5 text-xs font-semibold text-blue-700 bg-blue-50/40 hover:bg-blue-50 transition-colors cursor-pointer"
                >
                  <span>+ Add Exchange Value (by Customer Mobile)</span>
                  <kbd className="rounded bg-white border border-blue-200 px-1 text-[10px] font-mono text-blue-700">
                    F8
                  </kbd>
                </button>
              )}
            </div>

            {/* 3. Payment Method Selector */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-zinc-800 flex items-center justify-between">
                <span>Payment Mode</span>
                <span className="text-[10px] font-normal text-zinc-500">Choose tender method</span>
              </label>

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
                      className={`flex flex-col items-center justify-center py-2 px-1 rounded-lg border font-medium text-xs transition-all cursor-pointer ${
                        isSelected
                          ? "border-[#107548] bg-[#107548] text-white shadow-xs"
                          : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
                      }`}
                    >
                      <Icon className="h-4 w-4 mb-0.5" />
                      <span>{m.label}</span>
                      <kbd
                        className={`mt-0.5 rounded px-1 text-[9px] font-mono ${
                          isSelected
                            ? "bg-white/20 text-white"
                            : "bg-zinc-100 text-zinc-500 border border-zinc-200"
                        }`}
                      >
                        {m.keyHint}
                      </kbd>
                    </button>
                  );
                })}
              </div>

              {/* Split Payment Detailed Inputs */}
              {paymentMethod === "split" && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3 space-y-2.5 animate-fadeIn">
                  <div className="text-[11px] font-bold text-emerald-900 flex items-center justify-between">
                    <span>Split Tender Breakdown</span>
                    <span className="font-mono text-[10px] text-emerald-700">Total: ₹{finalTotal}</span>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="text-[10px] font-semibold text-zinc-600 block mb-0.5">Cash (₹)</label>
                      <input
                        type="number"
                        value={splitPayment.cash}
                        onChange={(e) =>
                          setSplitPayment({ ...splitPayment, cash: parseFloat(e.target.value) || 0 })
                        }
                        className="w-full rounded border border-zinc-300 bg-white p-1 text-xs font-mono font-bold text-zinc-900 focus:border-emerald-500 focus:outline-hidden"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-semibold text-zinc-600 block mb-0.5">UPI (₹)</label>
                      <input
                        type="number"
                        value={splitPayment.upi}
                        onChange={(e) =>
                          setSplitPayment({ ...splitPayment, upi: parseFloat(e.target.value) || 0 })
                        }
                        className="w-full rounded border border-zinc-300 bg-white p-1 text-xs font-mono font-bold text-zinc-900 focus:border-emerald-500 focus:outline-hidden"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-semibold text-zinc-600 block mb-0.5">Card (₹)</label>
                      <input
                        type="number"
                        value={splitPayment.card}
                        onChange={(e) =>
                          setSplitPayment({ ...splitPayment, card: parseFloat(e.target.value) || 0 })
                        }
                        className="w-full rounded border border-zinc-300 bg-white p-1 text-xs font-mono font-bold text-zinc-900 focus:border-emerald-500 focus:outline-hidden"
                      />
                    </div>
                  </div>

                  {/* Split Summary / Auto-fill button */}
                  {(() => {
                    const allocated = (splitPayment.cash || 0) + (splitPayment.upi || 0) + (splitPayment.card || 0);
                    const remaining = finalTotal - allocated;
                    return (
                      <div className="flex items-center justify-between text-[10px] pt-1 border-t border-emerald-200">
                        <span>
                          Allocated: <strong className="font-mono">₹{allocated}</strong> / ₹{finalTotal}
                        </span>
                        {remaining !== 0 ? (
                          <button
                            type="button"
                            onClick={() => {
                              // Auto fill remaining to cash
                              setSplitPayment({
                                ...splitPayment,
                                cash: (splitPayment.cash || 0) + remaining,
                              });
                            }}
                            className="font-bold text-red-600 hover:underline cursor-pointer"
                          >
                            Remaining: ₹{remaining} (Auto-Fill)
                          </button>
                        ) : (
                          <span className="font-bold text-emerald-700 flex items-center gap-1">
                            <Check className="h-3 w-3" /> Exact Balance
                          </span>
                        )}
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>

            {/* Bill Summary Calculations */}
            {(() => {
              const grossSubtotal = cartItems.reduce((acc, it) => {
                const lu =
                  typeof it.listPrice === "number" && it.listPrice > it.price
                    ? it.listPrice
                    : it.price;
                return acc + lu * (Number(it.quantity) || 1);
              }, 0);
              const itemDiscountTotal = cartItems.reduce((acc, it) => {
                const q = Number(it.quantity) || 1;
                const lu =
                  typeof it.listPrice === "number" && it.listPrice > it.price
                    ? it.listPrice
                    : it.price;
                return acc + Math.max(0, lu - it.price) * q + (Number(it.discount) || 0);
              }, 0);
              const customerDiscountVal = appliedCoupon?.type === "customer" ? discountAmount : 0;
              const couponDiscountVal = appliedCoupon?.type === "customer" ? 0 : discountAmount;
              const totalDiscountSaved = itemDiscountTotal + customerDiscountVal + couponDiscountVal;
              return (
                <div className="space-y-1.5 pt-2 border-t border-zinc-200 text-xs text-zinc-600">
                  <div className="flex justify-between">
                    <span className="font-semibold text-zinc-800">Subtotal ({totalQuantity} units):</span>
                    <span className="font-mono font-bold text-zinc-900">₹{formatCleanNumber(grossSubtotal)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-700">
                    <span>Item Discount:</span>
                    <span className="font-mono font-semibold">
                      {itemDiscountTotal > 0 ? `-₹${formatCleanNumber(itemDiscountTotal)}` : "₹0"}
                    </span>
                  </div>
                  <div className="flex justify-between text-emerald-700">
                    <span>Customer Discount:</span>
                    <span className="font-mono font-semibold">
                      {customerDiscountVal > 0 ? `-₹${formatCleanNumber(customerDiscountVal)}` : "₹0"}
                    </span>
                  </div>
                  <div className="flex justify-between text-emerald-700">
                    <span>Coupon Discount{appliedCoupon && appliedCoupon.type !== "customer" ? ` (${appliedCoupon.code})` : ""}:</span>
                    <span className="font-mono font-semibold">
                      {couponDiscountVal > 0 ? `-₹${formatCleanNumber(couponDiscountVal)}` : "₹0"}
                    </span>
                  </div>
                  <div className="flex justify-between text-emerald-800 font-bold pt-1 border-t border-dashed border-emerald-200">
                    <span>Total Discount:</span>
                    <span className="font-mono">
                      {totalDiscountSaved > 0 ? `-₹${formatCleanNumber(totalDiscountSaved)}` : "₹0"}
                    </span>
                  </div>
                  {exchangeCreditApplied > 0 && appliedExchange && (
                    <div className="flex justify-between text-blue-700">
                      <span>Exchange ({appliedExchange.exchangeNo}):</span>
                      <span className="font-mono font-semibold">-₹{formatCleanNumber(exchangeCreditApplied)}</span>
                    </div>
                  )}
                  <div className="pt-2 border-t border-zinc-200 text-zinc-900">
                    <div className="flex justify-between items-baseline">
                      <span className="text-sm font-bold">Net Payable:</span>
                      <span className="text-xl font-extrabold text-emerald-700 font-mono">
                        {formatCurrency(finalTotal)}
                      </span>
                    </div>
                    <div className="text-right text-[10px] text-zinc-500">
                      (Inclusive of all taxes)
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Bottom Action Buttons: Park Bill & Settle Bill */}
          <div className="p-4 bg-zinc-50/70 border-t border-zinc-200 space-y-2 shrink-0">
            {missingEmployeeCount > 0 && isEditable && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] font-medium text-amber-800 flex items-center justify-between">
                <span>Staff selection required for {missingEmployeeCount} item{missingEmployeeCount > 1 ? "s" : ""} before settling.</span>
              </div>
            )}
            <div className="flex gap-2">
              {/* Draft / Park Bill */}
              <button
                type="button"
                onClick={handleDraftBill}
                disabled={cartItems.length === 0 || !isEditable}
                className="flex-1 flex items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white py-2.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 transition-colors shadow-2xs cursor-pointer"
              >
                <Clock className="h-4 w-4 text-zinc-500" />
                <span>Park / Draft</span>
                <kbd className="rounded bg-zinc-100 border border-zinc-200 px-1 text-[10px] font-mono text-zinc-500">
                  F9
                </kbd>
              </button>

              {/* Settle Bill Button */}
              <button
                type="button"
                onClick={handleSettleBill}
                disabled={cartItems.length === 0 || settlingBill || !isEditable}
                className="flex-[2] flex items-center justify-center gap-2 rounded-lg bg-[#107548] py-2.5 text-xs font-semibold text-white hover:bg-[#0e633d] disabled:opacity-50 transition-colors shadow-xs cursor-pointer"
              >
                {settlingBill ? (
                  <span className="flex items-center gap-1.5">
                    <span className="h-4 w-4 rounded-full border-2 border-white border-t-transparent animate-spin" />
                    Settling...
                  </span>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Settle Bill ({formatCurrency(finalTotal)})</span>
                    <kbd className="rounded bg-white/20 px-1.5 py-0.2 text-[10px] font-mono">
                      F12
                    </kbd>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ================= MODAL: ENTER AMOUNT FOR MANUAL PRODUCT ================= */}
      {pendingAmountProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white border border-zinc-200 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-zinc-200 bg-zinc-50/70">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900">Enter Item Amount</h3>
                <p className="text-[11px] text-zinc-500">Set sale price before adding to bill</p>
              </div>
              <button
                type="button"
                onClick={() => setPendingAmountProduct(null)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-600 hover:bg-zinc-100 cursor-pointer"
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
              <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
                <div className="text-xs font-semibold text-zinc-900">{pendingAmountProduct.title}</div>
                <div className="mt-1 flex flex-wrap gap-2 text-[11px] text-zinc-500 font-mono">
                  {pendingAmountProduct.sku && <span>SKU: {pendingAmountProduct.sku}</span>}
                  <span>• {pendingAmountProduct.categoryName || "General"}</span>
                  {pendingAmountProduct.hsnCode && <span>• HSN: {pendingAmountProduct.hsnCode}</span>}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block text-[11px] font-medium text-zinc-700 mb-1">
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
                    className="w-full h-10 rounded-lg border border-zinc-300 bg-white px-3 text-sm font-mono font-semibold text-zinc-900 focus:border-emerald-500 focus:outline-hidden"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-zinc-700 mb-1">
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
                    className="w-full h-10 rounded-lg border border-zinc-300 bg-white px-3 text-sm font-mono font-semibold text-zinc-900 focus:border-emerald-500 focus:outline-hidden"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-100">
                <button
                  type="button"
                  onClick={() => setPendingAmountProduct(null)}
                  className="rounded-lg border border-zinc-200 bg-white px-3.5 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#107548] hover:bg-[#0e633d] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  Add to Bill
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: APPLY EMPLOYEE TO ALL LINE ITEMS ================= */}
      {pendingApplyAllEmployee && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4"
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
          <div className="w-full max-w-sm rounded-2xl bg-white border border-zinc-200 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-zinc-200 bg-zinc-50/70">
              <div className="flex items-center gap-2">
                <User className="h-4 w-4 text-emerald-700" />
                <h3 className="text-sm font-semibold text-zinc-900">Apply Employee to All Items?</h3>
              </div>
              <button
                type="button"
                onClick={() => setPendingApplyAllEmployee(null)}
                className="p-1 rounded-lg text-zinc-400 hover:text-zinc-600 hover:bg-zinc-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-xs text-zinc-700 leading-relaxed">
                Assign Employee Code <span className="font-mono font-bold text-zinc-900">{pendingApplyAllEmployee.employee.employeeId}</span> to all line items in this bill for sales tracking?
              </p>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-100">
                <button
                  type="button"
                  onClick={() => setPendingApplyAllEmployee(null)}
                  className="rounded-lg border border-zinc-200 bg-white px-3.5 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                >
                  Only This Item (N)
                </button>
                <button
                  type="button"
                  autoFocus
                  onClick={() => applyEmployeeToAllLines(pendingApplyAllEmployee.employee)}
                  className="rounded-lg bg-[#107548] hover:bg-[#0e633d] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-fadeIn">
          <div className="w-full max-w-xl rounded-2xl bg-white shadow-2xl border border-zinc-200 overflow-hidden flex flex-col max-h-[85vh]">
            <div className="px-5 py-4 border-b border-zinc-200 flex items-center justify-between bg-zinc-50 shrink-0">
              <div className="flex items-center gap-2">
                <div className="h-8 w-8 rounded-lg bg-emerald-100 text-emerald-800 flex items-center justify-center">
                  <BadgePercent className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-zinc-900">Active Coupons & Discounts</h3>
                  <p className="text-[10px] text-zinc-500">Green cards qualify for current bill. Red cards require more spend.</p>
                </div>
              </div>
              <button
                onClick={() => {
                  setShowCouponModal(false);
                  setInspectingCoupon(null);
                }}
                className="h-7 w-7 rounded-lg hover:bg-zinc-200 flex items-center justify-center text-zinc-500 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-3 flex-1">
              {coupons.length === 0 ? (
                <div className="text-center py-8 text-zinc-500 text-xs">
                  No active store coupons found. Create discounts in Discount Manager.
                </div>
              ) : (
                coupons.map((cp) => {
                  const { qualified, reason } = checkCouponQualification(cp);
                  const isCurrentApplied = appliedCoupon?.id === cp.id;

                  return (
                    <div
                      key={cp.id}
                      className={`rounded-xl border p-4 transition-all ${
                        qualified
                          ? "border-emerald-300 bg-emerald-50/70 shadow-xs"
                          : "border-red-200 bg-red-50/50"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex-1">
                          <div className="flex items-center gap-2">
                            <span
                              className={`rounded px-2 py-0.5 text-xs font-mono font-bold ${
                                qualified
                                  ? "bg-emerald-600 text-white"
                                  : "bg-red-200 text-red-900"
                              }`}
                            >
                              {cp.code}
                            </span>
                            <h4 className="text-xs font-bold text-zinc-900">{cp.name}</h4>
                            <span className="text-[10px] font-semibold text-zinc-500 uppercase">
                              ({cp.type} discount)
                            </span>
                          </div>

                          <div className="mt-1 text-xs font-semibold text-zinc-800">
                            Offer: {cp.value}
                            {cp.method === "percentage" ? "% Off" : " Flat Off"}
                            {cp.maxDiscountAmount ? ` (Capped at ₹${cp.maxDiscountAmount})` : ""}
                          </div>

                          <div
                            className={`mt-1.5 text-[11px] font-medium flex items-center gap-1 ${
                              qualified ? "text-emerald-800" : "text-red-700"
                            }`}
                          >
                            {qualified ? (
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                            ) : (
                              <AlertCircle className="h-3.5 w-3.5 text-red-500 shrink-0" />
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
                              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer shadow-2xs ${
                                isCurrentApplied
                                  ? "bg-zinc-800 text-white"
                                  : "bg-emerald-600 text-white hover:bg-emerald-700"
                              }`}
                            >
                              {isCurrentApplied ? "Applied ✓" : "Apply Coupon"}
                            </button>
                          ) : (
                            <span className="rounded-lg border border-red-300 bg-white px-2.5 py-1 text-[10px] font-bold text-red-600 text-center">
                              Not Qualified
                            </span>
                          )}

                          {/* View details button */}
                          <button
                            type="button"
                            onClick={() =>
                              setInspectingCoupon(inspectingCoupon?.id === cp.id ? null : cp)
                            }
                            className="text-[11px] font-semibold text-zinc-600 hover:text-zinc-900 underline text-center cursor-pointer"
                          >
                            {inspectingCoupon?.id === cp.id ? "Hide Details" : "View Conditions"}
                          </button>
                        </div>
                      </div>

                      {/* Expanded View Conditions */}
                      {inspectingCoupon?.id === cp.id && (
                        <div className="mt-3 pt-3 border-t border-zinc-200 text-[11px] text-zinc-600 space-y-1 bg-white/70 p-3 rounded-lg">
                          <div className="font-bold text-zinc-900 mb-1">Coupon Terms & Conditions:</div>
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
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs animate-fadeIn">
          <div className="w-full max-w-md bg-white h-full shadow-2xl flex flex-col justify-between overflow-hidden animate-slideLeft">
            <div className="px-5 py-4 border-b border-zinc-200 flex items-center justify-between bg-zinc-50">
              <div className="flex items-center gap-2">
                <Clock className="h-5 w-5 text-amber-600" />
                <div>
                  <h3 className="text-sm font-bold text-zinc-900">Parked / Drafted Bills</h3>
                  <span className="text-[10px] text-zinc-500">Resume any parked counter transaction</span>
                </div>
              </div>
              <button
                onClick={() => setShowDraftsDrawer(false)}
                className="h-8 w-8 rounded-lg hover:bg-zinc-200 flex items-center justify-center text-zinc-500 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {draftedBills.length === 0 ? (
                <div className="h-64 flex flex-col items-center justify-center text-center p-6 text-zinc-400">
                  <FolderOpen className="h-10 w-10 text-zinc-300 mb-2" />
                  <p className="text-xs font-semibold text-zinc-700">No Parked Bills</p>
                  <p className="text-[11px] text-zinc-400 mt-0.5">
                    Click &ldquo;Park / Draft&rdquo; during any active bill to hold it here.
                  </p>
                </div>
              ) : (
                draftedBills.map((draft) => (
                  <div
                    key={draft.id}
                    className="rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 space-y-2 hover:border-zinc-300 transition-all"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-bold text-amber-900 bg-amber-100 px-2 py-0.5 rounded border border-amber-200">
                        {draft.id}
                      </span>
                      <span className="text-[10px] text-zinc-500 font-mono">
                        Parked at {draft.createdAt}
                      </span>
                    </div>

                    <div className="text-xs text-zinc-700">
                      <strong>Customer:</strong> {draft.customer ? draft.customer.customerName : "Walk-in Buyer"}
                    </div>

                    <div className="text-[11px] text-zinc-500">
                      Items: {draft.items.length} lines ({draft.items.map((i) => i.title).join(", ").slice(0, 45)}...)
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-zinc-200">
                      <span className="text-sm font-bold text-emerald-700 font-mono">
                        ₹{draft.totalAmount.toFixed(2)}
                      </span>
                      <div className="flex gap-2">
                        <button
                          onClick={() => handleDiscardDraft(draft.id)}
                          className="px-2.5 py-1 rounded text-xs font-semibold text-red-600 hover:bg-red-50 border border-transparent hover:border-red-200 cursor-pointer"
                        >
                          Discard
                        </button>
                        <button
                          onClick={() => handleResumeDraft(draft)}
                          className="px-3 py-1 rounded-md bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer shadow-xs"
                        >
                          Resume Bill →
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="p-4 border-t border-zinc-200 bg-zinc-50">
              <button
                onClick={() => setShowDraftsDrawer(false)}
                className="w-full py-2 rounded-lg border border-zinc-300 text-xs font-bold text-zinc-700 hover:bg-zinc-100 cursor-pointer"
              >
                Close Drawer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: SETTLE SUCCESS (PRINT A4, THERMAL OR NEW BILL) ================= */}
      {showSettleSuccessModal && settledBillResult && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-fadeIn">
          <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-zinc-200 overflow-hidden text-center p-6 space-y-4">
            <div className="h-16 w-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto border-2 border-emerald-300">
              <CheckCircle2 className="h-8 w-8" />
            </div>

            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                Transaction Completed
              </span>
              <h2 className="text-xl font-extrabold text-zinc-900 mt-0.5">
                Bill Settled Successfully!
              </h2>
              <div className="mt-1 font-mono text-sm font-bold text-zinc-700">
                Invoice No: {settledBillResult.billNo}
              </div>
            </div>

            {/* Quick Bill Summary Box */}
            <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4 text-xs text-left space-y-1.5">
              <div className="flex justify-between">
                <span className="text-zinc-500">Customer:</span>
                <span className="font-semibold text-zinc-900">
                  {settledBillResult.customer ? settledBillResult.customer.customerName : "Walk-in Retail Buyer"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Items / Units:</span>
                <span className="font-semibold text-zinc-900">
                  {settledBillResult.itemCount} items ({settledBillResult.totalQuantity} pcs)
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Payment Mode:</span>
                <span className="font-bold text-emerald-700 uppercase">
                  {settledBillResult.paymentMethod}
                </span>
              </div>
              {(settledBillResult.exchangeAmount || 0) > 0 && (
                <div className="flex justify-between text-blue-700">
                  <span>Exchange ({settledBillResult.exchangeNo || settledBillResult.exchangeBillNo}):</span>
                  <span className="font-mono font-semibold">
                    -₹{formatCleanNumber(settledBillResult.exchangeAmount || 0)}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-sm font-bold pt-1.5 border-t border-zinc-200 text-zinc-900">
                <span>Total Amount Paid:</span>
                <span className="font-mono text-emerald-700">
                  ₹{formatCleanNumber(settledBillResult.totalAmount)}
                </span>
              </div>
            </div>

            {/* Print Options */}
            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                type="button"
                onClick={() => printThermalReceipt(settledBillResult)}
                className="flex items-center justify-center gap-2 rounded-lg border border-zinc-200 bg-white py-2.5 px-3 text-xs font-semibold text-zinc-800 hover:bg-zinc-50 hover:border-zinc-300 transition-colors cursor-pointer shadow-2xs"
              >
                <Printer className="h-4 w-4 text-zinc-600" />
                <span>Thermal Print (POS)</span>
              </button>

              <button
                type="button"
                onClick={() => printA4Invoice(settledBillResult)}
                className="flex items-center justify-center gap-2 rounded-lg border border-emerald-600/30 bg-emerald-50 py-2.5 px-3 text-xs font-semibold text-[#107548] hover:bg-emerald-100 transition-colors cursor-pointer shadow-2xs"
              >
                <FileText className="h-4 w-4 text-[#107548]" />
                <span>Print A4 Invoice</span>
              </button>
            </div>

            {/* New Bill or Close */}
            <div className="pt-2 border-t border-zinc-100 flex gap-2">
              <button
                type="button"
                onClick={handleInitiateNewBill}
                className="w-full py-2.5 rounded-lg bg-[#107548] hover:bg-[#0e633d] text-white font-semibold text-xs transition-colors cursor-pointer shadow-xs"
              >
                Close &amp; Initiate New Bill →
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: ADD EXCHANGE VALUE BY CUSTOMER MOBILE ================= */}
      {showExchangeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-xl rounded-2xl bg-white shadow-2xl border border-zinc-200 overflow-hidden flex flex-col max-h-[85vh]">
            <div className="px-5 py-4 border-b border-zinc-200 flex items-center justify-between bg-zinc-50 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center">
                  <ArrowLeftRight className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-zinc-900">
                    Add Exchange Value to Bill
                  </h3>
                  <p className="text-[11px] text-zinc-500">
                    Enter Customer Mobile Number to find &amp; apply their saved exchange credit
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowExchangeModal(false)}
                className="h-7 w-7 rounded-lg hover:bg-zinc-200 flex items-center justify-center text-zinc-500 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-4 border-b border-zinc-100 bg-white space-y-1.5">
              <label className="block text-[11px] font-bold text-zinc-700">
                Customer Mobile Number (or Exchange No / Name)
              </label>
              <div className="relative">
                <Phone className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-blue-600" />
                <input
                  type="text"
                  autoFocus
                  value={exchangeSearchQuery}
                  onChange={(e) => setExchangeSearchQuery(e.target.value)}
                  placeholder="Enter 10-digit customer mobile number (e.g. 9876543210)..."
                  className="w-full rounded-lg border border-zinc-300 bg-zinc-50/70 pl-9 pr-8 py-2 text-xs font-mono font-semibold text-zinc-900 focus:border-[#107548] focus:bg-white focus:outline-hidden"
                />
                {exchangeSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setExchangeSearchQuery("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="p-4 overflow-y-auto space-y-2.5 flex-1">
              {exchangesLoading ? (
                <div className="py-10 text-center text-xs text-zinc-500">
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
                      <div className="py-10 text-center text-xs text-zinc-500">
                        No available exchange credit found for &ldquo;{exchangeSearchQuery || "all"}&rdquo;.
                        Save an exchange with this customer mobile number under{" "}
                        <strong>Return &amp; Exchange → Exchange</strong>.
                      </div>
                    );
                  }

                  return filtered.map((ex) => (
                    <div
                      key={ex.id}
                      className="rounded-xl border border-zinc-200 bg-white hover:border-blue-300 hover:bg-blue-50/30 p-3.5 flex items-center justify-between gap-3 transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="rounded bg-blue-600 text-white font-mono font-bold text-[10px] px-1.5 py-0.5">
                            {ex.exchangeNo}
                          </span>
                          {ex.customerMobile && (
                            <span className="rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-emerald-800">
                              Mob: {ex.customerMobile}
                            </span>
                          )}
                          <span className="text-[10px] text-zinc-400">
                            {new Date(ex.timestamp || ex.createdAt).toLocaleDateString("en-IN")}
                          </span>
                        </div>
                        <div className="mt-1 text-xs font-semibold text-zinc-900">
                          {ex.customerName || "Customer"}{" "}
                          {ex.billNo ? (
                            <span className="font-mono font-normal text-zinc-500">
                              (Bill: {ex.billNo})
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-0.5 text-[11px] text-zinc-600 truncate">
                          Exchanged:{" "}
                          {(ex.items || [])
                            .map((i) => `${i.title} × ${i.quantity}`)
                            .join(", ")}
                        </div>
                      </div>

                      <div className="text-right shrink-0 space-y-1.5">
                        <div className="text-sm font-mono font-extrabold text-[#107548]">
                          -₹{ex.exchangeValue.toFixed(2)}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleSelectExchange(ex)}
                          className="rounded-lg bg-[#107548] hover:bg-[#0d603a] px-3 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
          onClick={() => setOtpModalTargetDate(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-zinc-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-zinc-200 bg-zinc-50 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center border border-amber-200">
                  <ShieldCheck className="h-4.5 w-4.5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-zinc-900">
                    Admin OTP Required for Date Change
                  </h3>
                  <p className="text-[11px] text-zinc-500">
                    Billing for <span className="font-mono font-bold text-zinc-800">{otpModalTargetDate}</span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOtpModalTargetDate(null)}
                className="h-7 w-7 rounded-lg hover:bg-zinc-200 flex items-center justify-center text-zinc-500 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleVerifyDateOtp(e)} className="p-5 space-y-4 text-xs">
              <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 flex items-start gap-2.5 text-zinc-700">
                <Mail className="h-4 w-4 text-[#107548] shrink-0 mt-0.5" />
                <div>
                  {otpSending ? (
                    <span>Sending a secure 6-digit OTP to Admin Email...</span>
                  ) : otpSent ? (
                    <span>
                      A 6-digit OTP was sent to{" "}
                      <strong className="font-mono text-zinc-900">{otpMaskedEmail}</strong>. Enter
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
                <label className="block font-bold text-zinc-800">Enter 6-Digit Admin OTP</label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  autoFocus
                  value={otpCodeInput}
                  onChange={(e) => setOtpCodeInput(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))}
                  placeholder="000000"
                  className="w-full h-11 rounded-lg border border-zinc-300 bg-white px-4 text-center text-lg font-mono font-extrabold tracking-[0.4em] text-zinc-900 focus:border-[#107548] focus:outline-hidden focus:ring-2 focus:ring-[#107548]/20"
                />
              </div>

              {otpError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700 font-medium flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{otpError}</span>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-100">
                <button
                  type="button"
                  disabled={otpSending}
                  onClick={() => void sendAdminDateOtp(otpModalTargetDate)}
                  className="text-xs font-semibold text-[#107548] hover:underline disabled:opacity-50 cursor-pointer"
                >
                  {otpSending ? "Sending..." : "Resend OTP"}
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setOtpModalTargetDate(null)}
                    className="rounded-lg border border-zinc-200 bg-white px-3.5 py-2 font-semibold text-zinc-700 hover:bg-zinc-100 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={otpVerifying || otpCodeInput.trim().length !== 6}
                    className="rounded-lg bg-[#107548] hover:bg-[#0d603a] px-4 py-2 font-bold text-white disabled:opacity-50 cursor-pointer"
                  >
                    {otpVerifying ? "Verifying..." : "Verify & Unlock Date"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: RETURN & EXCHANGE ================= */}
      <ReturnExchangeModal
        isOpen={showReturnExchangeModal}
        onClose={() => setShowReturnExchangeModal(false)}
        initialMode="return"
        allowModeSwitch
        productsList={products}
        onCompleted={(res) => {
          if (res.releasedBarcode) {
            const relLower = res.releasedBarcode.toLowerCase();
            usedBarcodesRef.current.delete(relLower);
            purchasesCacheRef.current = purchasesCacheRef.current.map((p) =>
              Array.isArray(p.usedBarcodes)
                ? {
                    ...p,
                    usedBarcodes: p.usedBarcodes.filter(
                      (ub) => ub.trim().toLowerCase() !== relLower
                    ),
                  }
                : p
            );
          }
          setToast({
            type: "success",
            message: `${res.mode === "exchange" ? "Exchange" : "Return"} ${res.refNo} saved (+${res.quantity} qty restored${res.releasedBarcode ? `, barcode ${res.releasedBarcode} available` : ""}).`,
          });
        }}
        onApplyExchangeToBill={(ex) => {
          setAppliedExchange(ex);
          setToast({
            type: "success",
            message: `Applied Exchange ${ex.exchangeNo} (-₹${ex.exchangeValue.toFixed(2)}) to current bill.`,
          });
        }}
      />
    </div>
  );
}
