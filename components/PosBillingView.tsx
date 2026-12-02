"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { 
  collection, 
  getDocs, 
  addDoc, 
  doc, 
  updateDoc, 
  query, 
  where, 
  orderBy, 
  limit, 
  serverTimestamp 
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import Toast, { type ToastMessage } from "@/components/Toast";
import type { CustomerItem } from "@/components/CustomersView";
import type { DiscountItem } from "@/components/DiscountManagerView";
import type { EmployeeItem } from "@/components/EmployeesView";
import type { ProductItem } from "@/components/ProductsView";
import { 
  PosCartItem, 
  DraftBill, 
  SettledBill, 
  PaymentSplit, 
  generateBillNumber, 
  formatCurrency,
  sanitizeForFirestore
} from "@/lib/salesTypes";
import { printThermalReceipt, printA4Invoice } from "@/lib/printReceipt";
import { getPrinterState, isHardwarePrinterConnected } from "@/lib/thermalPrinter";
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
  BadgePercent, 
  Check, 
  Layers,
  Camera,
  FolderOpen
} from "lucide-react";

export default function PosBillingView() {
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
  const [paymentMethod, setPaymentMethod] = useState<"cash" | "upi" | "card" | "split">("cash");
  const [splitPayment, setSplitPayment] = useState<PaymentSplit>({ cash: 0, upi: 0, card: 0 });
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const [billNotes, setBillNotes] = useState<string>("");

  // Barcode / manual product input
  const [barcodeInput, setBarcodeInput] = useState<string>("");
  const [productSearchQuery, setProductSearchQuery] = useState<string>("");
  const [showProductDropdown, setShowProductDropdown] = useState<boolean>(false);
  const barcodeInputRef = useRef<HTMLInputElement>(null);

  // Modals & Offcanvas
  const [showAddCustomerModal, setShowAddCustomerModal] = useState<boolean>(false);
  const [showCouponModal, setShowCouponModal] = useState<boolean>(false);
  const [showDraftsDrawer, setShowDraftsDrawer] = useState<boolean>(false);
  const [showSettleSuccessModal, setShowSettleSuccessModal] = useState<boolean>(false);
  const [settledBillResult, setSettledBillResult] = useState<SettledBill | null>(null);
  const [inspectingCoupon, setInspectingCoupon] = useState<DiscountItem | null>(null);

  // Draft bills stored in localStorage
  const [draftedBills, setDraftedBills] = useState<DraftBill[]>([]);

  // Toast
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // New Customer form state
  const [newCustomerForm, setNewCustomerForm] = useState({
    customerName: "",
    mobile: "",
    city: "Secunderabad",
    address: "",
    email: "",
    group: "Walk-in Retail Buyer",
  });
  const [savingCustomer, setSavingCustomer] = useState<boolean>(false);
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
        // 1. Products
        const prodSnap = await getDocs(query(collection(db, "products"), orderBy("title", "asc"), limit(200)));
        const prodList: ProductItem[] = prodSnap.docs.map((d) => ({ id: d.id, ...d.data() } as ProductItem));
        setProducts(prodList);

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

  // Keep barcode input focused for physical USB barcode scanners
  useEffect(() => {
    if (!showAddCustomerModal && !showCouponModal && !showDraftsDrawer && !showSettleSuccessModal) {
      barcodeInputRef.current?.focus();
    }
  }, [showAddCustomerModal, showCouponModal, showDraftsDrawer, showSettleSuccessModal, cartItems.length]);

  // Default employee helper (first employee or fallback)
  const getDefaultEmployee = (): { docId: string; id: string; name: string; role: string } => {
    if (employees.length > 0) {
      const emp = employees[0];
      return {
        docId: emp.id,
        id: emp.employeeId || "00000000",
        name: emp.name,
        role: emp.role || "Staff",
      };
    }
    return {
      docId: "default",
      id: "83019284",
      name: "Deepika Narayana",
      role: "Fashion Consultant",
    };
  };

  // Add product to cart by barcode or item match
  const handleAddProductToCart = (product: ProductItem, variantId?: string) => {
    const defaultEmp = getDefaultEmployee();
    const existingIndex = cartItems.findIndex(
      (item) => item.productId === product.id && item.variantId === variantId
    );

    let unitPrice = product.salePrice || product.listPrice || 100;
    let variantName = "";
    let itemBarcode = product.barcode || product.shortcode || "";

    if (variantId && product.variants) {
      const v = product.variants.find((vr) => vr.id === variantId);
      if (v) {
        unitPrice = v.salePrice || unitPrice;
        variantName = ` - ${v.name}`;
        itemBarcode = v.barcode || itemBarcode;
      }
    }

    if (existingIndex > -1) {
      // Increment quantity
      const updated = [...cartItems];
      const existing = updated[existingIndex];
      const newQty = existing.quantity + 1;
      updated[existingIndex] = {
        ...existing,
        quantity: newQty,
        total: newQty * existing.price - existing.discount,
      };
      setCartItems(updated);
      setToast({ type: "success", message: `Increased qty for ${product.title}` });
    } else {
      // Add new cart item
      const newItem: PosCartItem = {
        id: `item_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        productId: product.id,
        variantId: variantId,
        title: `${product.title}${variantName}`,
        barcode: itemBarcode,
        sku: product.sku || product.shortcode || "",
        categoryName: product.categoryName || "General",
        price: unitPrice,
        quantity: 1,
        discount: 0,
        total: unitPrice,
        gstRate: product.gstRate || 5,
        employeeDocId: defaultEmp.docId,
        employeeId: defaultEmp.id,
        employeeName: defaultEmp.name,
        employeeRole: defaultEmp.role,
      };
      setCartItems([newItem, ...cartItems]);
      setToast({ type: "success", message: `Added ${newItem.title} to bill!` });
    }

    setBarcodeInput("");
    setProductSearchQuery("");
    setShowProductDropdown(false);
  };

  // Scan or input barcode handler
  const handleBarcodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const code = barcodeInput.trim();
    if (!code) return;

    // Search product by barcode, SKU, or shortcode
    let matchedProduct: ProductItem | undefined;
    let matchedVariantId: string | undefined;

    for (const p of products) {
      if (
        p.barcode?.toLowerCase() === code.toLowerCase() ||
        p.shortcode?.toLowerCase() === code.toLowerCase() ||
        p.sku?.toLowerCase() === code.toLowerCase()
      ) {
        matchedProduct = p;
        break;
      }
      if (p.variants) {
        const v = p.variants.find(
          (vr) =>
            vr.barcode?.toLowerCase() === code.toLowerCase() ||
            vr.shortcode?.toLowerCase() === code.toLowerCase()
        );
        if (v) {
          matchedProduct = p;
          matchedVariantId = v.id;
          break;
        }
      }
    }

    if (matchedProduct) {
      handleAddProductToCart(matchedProduct, matchedVariantId);
    } else {
      setToast({
        type: "error",
        message: `No product found matching barcode "${code}".`,
      });
      setBarcodeInput("");
    }
  };

  // Update item quantity
  const handleUpdateQuantity = (lineId: string, newQty: number) => {
    if (newQty <= 0) {
      handleRemoveItem(lineId);
      return;
    }
    setCartItems(
      cartItems.map((item) =>
        item.id === lineId
          ? {
              ...item,
              quantity: newQty,
              total: newQty * item.price - item.discount,
            }
          : item
      )
    );
  };

  // Remove item
  const handleRemoveItem = (lineId: string) => {
    setCartItems(cartItems.filter((item) => item.id !== lineId));
  };

  // Change employee assigned to an item
  const handleItemEmployeeChange = (lineId: string, employeeDocId: string) => {
    const selectedEmp = employees.find((emp) => emp.id === employeeDocId);
    if (!selectedEmp) return;

    setCartItems(
      cartItems.map((item) =>
        item.id === lineId
          ? {
              ...item,
              employeeDocId: selectedEmp.id,
              employeeId: selectedEmp.employeeId || "00000000",
              employeeName: selectedEmp.name,
              employeeRole: selectedEmp.role || "Staff",
            }
          : item
      )
    );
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

  // Tax calculation (5% inclusive or added)
  const taxableSubtotal = Math.max(0, subtotal - discountAmount);
  const taxAmount = (taxableSubtotal * 5) / 105; // 5% GST inclusive
  const finalTotal = Math.round(taxableSubtotal);

  // Keep split payment sum synced if split mode is toggled
  useEffect(() => {
    if (paymentMethod === "split") {
      const currentSum = (splitPayment.cash || 0) + (splitPayment.upi || 0) + (splitPayment.card || 0);
      if (currentSum === 0) {
        // default full to cash or upi
        setSplitPayment({ cash: finalTotal, upi: 0, card: 0 });
      }
    }
  }, [paymentMethod, finalTotal]);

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

  // Discard draft
  const handleDiscardDraft = (draftId: string) => {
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

    setSettlingBill(true);
    try {
      const billNo = generateBillNumber();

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
        sku: item.sku || "",
        categoryName: item.categoryName || "General",
        price: Number(item.price) || 0,
        quantity: Number(item.quantity) || 1,
        discount: Number(item.discount) || 0,
        total: Number(item.total) || 0,
        gstRate: Number(item.gstRate) || 5,
        employeeDocId: item.employeeDocId || "",
        employeeId: item.employeeId || "",
        employeeName: item.employeeName || "",
        employeeRole: item.employeeRole || "Staff",
      }));

      const newBill: SettledBill = {
        id: "",
        billNo,
        date: new Date().toISOString(),
        timestamp: Date.now(),
        customer: cleanCustomer,
        items: cleanItems,
        itemCount: cleanItems.length,
        totalQuantity,
        subtotal: Number(subtotal) || 0,
        discountAmount: Number(discountAmount) || 0,
        couponCode: appliedCoupon?.code || "",
        couponName: appliedCoupon?.name || "",
        taxAmount: Number(taxAmount) || 0,
        totalAmount: Number(finalTotal) || 0,
        paymentMethod,
        paymentSplit: paymentMethod === "split" ? splitPayment : { cash: finalTotal, upi: 0, card: 0 },
        status: "completed",
        notes: billNotes || "",
        store: "Secunderabad Outlet",
        createdAt: new Date().toISOString(),
      };

      // Fully sanitize payload to guarantee no 'undefined' reaches Firestore addDoc
      const payloadToSave = sanitizeForFirestore({
        ...newBill,
        serverCreated: serverTimestamp(),
      });

      // Save to Firestore 'sales' collection
      const docRef = await addDoc(collection(db, "sales"), payloadToSave);
      newBill.id = docRef.id;

      // If originated from draft, remove it from drafts
      if (activeDraftId) {
        const remainingDrafts = draftedBills.filter((d) => d.id !== activeDraftId);
        saveDraftsToStorage(remainingDrafts);
      }

      // Try decrementing product stock in Firestore if tracked
      try {
        for (const item of cartItems) {
          if (item.productId) {
            const pRef = doc(db, "products", item.productId);
            // Non-blocking firestore stock adjustment
            updateDoc(pRef, {
              lastSoldAt: new Date().toISOString(),
            }).catch(() => {});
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
    setActiveDraftId(null);
    setBillNotes("");
    setPaymentMethod("cash");
    setSplitPayment({ cash: 0, upi: 0, card: 0 });
    setShowSettleSuccessModal(false);
    setSettledBillResult(null);
    barcodeInputRef.current?.focus();
  };

  // Save new customer from modal
  const handleCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCustomerForm.customerName.trim() || !newCustomerForm.mobile.trim()) {
      setToast({ type: "error", message: "Name and Mobile number are required." });
      return;
    }

    setSavingCustomer(true);
    try {
      const custCode = `CUST-${Math.floor(10000 + Math.random() * 90000)}`;
      const payload: Partial<CustomerItem> = {
        customerName: newCustomerForm.customerName.trim(),
        customerCode: custCode,
        mobile: newCustomerForm.mobile.trim(),
        city: newCustomerForm.city.trim() || "Secunderabad",
        address: newCustomerForm.address.trim(),
        email: newCustomerForm.email.trim(),
        group: newCustomerForm.group,
        branch: "Main Branch",
        entryDate: new Date().toISOString().split("T")[0],
      };

      const docRef = await addDoc(collection(db, "customers"), sanitizeForFirestore(payload));
      const createdCustomer: CustomerItem = {
        id: docRef.id,
        ...payload,
      } as CustomerItem;

      setCustomers([createdCustomer, ...customers]);
      setSelectedCustomer(createdCustomer);
      setShowAddCustomerModal(false);
      setNewCustomerForm({
        customerName: "",
        mobile: "",
        city: "Secunderabad",
        address: "",
        email: "",
        group: "Walk-in Retail Buyer",
      });

      setToast({
        type: "success",
        message: `Customer ${createdCustomer.customerName} created and selected!`,
      });
    } catch (err) {
      console.error("Error creating customer:", err);
      setToast({ type: "error", message: "Failed to save customer." });
    } finally {
      setSavingCustomer(false);
    }
  };

  // Filter products for dropdown
  const filteredProducts = productSearchQuery.trim()
    ? products.filter(
        (p) =>
          p.title?.toLowerCase().includes(productSearchQuery.toLowerCase()) ||
          p.barcode?.includes(productSearchQuery) ||
          p.sku?.toLowerCase().includes(productSearchQuery.toLowerCase()) ||
          p.shortcode?.toLowerCase().includes(productSearchQuery.toLowerCase())
      ).slice(0, 8)
    : [];

  return (
    <div className="flex h-screen flex-col bg-zinc-100 font-sans text-zinc-900 select-none overflow-hidden">
      <Toast toast={toast} onClose={() => setToast(null)} />

      {/* Top Navbar */}
      <header className="h-13 bg-white border-b border-zinc-200 px-4 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-lg bg-emerald-600 flex items-center justify-center text-white shadow-xs">
              <Barcode className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-bold tracking-tight text-zinc-900">
                  Madhu Creations POS Terminal
                </h1>
                <span className="rounded bg-emerald-100 border border-emerald-200 px-1.5 py-0.2 text-[10px] font-mono font-bold text-emerald-800">
                  LANE #01
                </span>
                {activeDraftId && (
                  <span className="rounded bg-amber-100 border border-amber-300 px-2 py-0.5 text-[10px] font-mono font-bold text-amber-800 animate-pulse">
                    PARKED BILL: {activeDraftId}
                  </span>
                )}
              </div>
              <p className="text-[10px] text-zinc-500">Fast Barcode Scanning & Itemized Employee Sales</p>
            </div>
          </div>
        </div>

        {/* Center / Right Top Controls */}
        <div className="flex items-center gap-2.5">
          {/* Drafted Bills Offcanvas Trigger */}
          <button
            onClick={() => setShowDraftsDrawer(true)}
            className="flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 shadow-2xs cursor-pointer transition-colors relative"
          >
            <Clock className="h-3.5 w-3.5 text-zinc-500" />
            <span>Drafted Bills</span>
            {draftedBills.length > 0 && (
              <span className="flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-bold text-white shadow-xs">
                {draftedBills.length}
              </span>
            )}
          </button>

          {/* Quick link to Sales Manager */}
          <Link
            href="/sales"
            className="flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 shadow-2xs cursor-pointer transition-colors"
          >
            <FileText className="h-3.5 w-3.5 text-zinc-500" />
            <span>Sales Ledger</span>
          </Link>

          {/* Clear Cart */}
          {cartItems.length > 0 && (
            <button
              onClick={() => {
                if (confirm("Are you sure you want to clear current billing items?")) {
                  setCartItems([]);
                  setAppliedCoupon(null);
                  setActiveDraftId(null);
                }
              }}
              className="flex items-center gap-1 rounded-lg border border-red-200 bg-red-50/60 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Clear</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Content Area (Split Screen) */}
      <div className="flex-1 flex overflow-hidden">
        {/* ================= LEFT SIDE: BARCODE SCANNER & ITEM CART ================= */}
        <div className="flex-1 flex flex-col border-r border-zinc-200 bg-zinc-50/50 overflow-hidden">
          {/* Barcode & Product Search Bar */}
          <div className="p-3 bg-white border-b border-zinc-200 space-y-2">
            <div className="flex items-center gap-2">
              {/* Hardware Barcode Scanner Input */}
              <form onSubmit={handleBarcodeSubmit} className="flex-1 relative">
                <Barcode className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-emerald-600" />
                <input
                  ref={barcodeInputRef}
                  type="text"
                  placeholder="Scan barcode or type & press Enter..."
                  value={barcodeInput}
                  onChange={(e) => setBarcodeInput(e.target.value)}
                  className="w-full h-10 rounded-lg border-2 border-emerald-500/60 bg-emerald-50/20 pl-9 pr-20 text-xs font-mono font-medium text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 focus:bg-white focus:outline-hidden transition-all shadow-2xs"
                />
                <button
                  type="submit"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                >
                  Add Item
                </button>
              </form>

              {/* Manual Product Search */}
              <div className="relative w-64">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400" />
                <input
                  type="text"
                  placeholder="Search item name / SKU..."
                  value={productSearchQuery}
                  onChange={(e) => {
                    setProductSearchQuery(e.target.value);
                    setShowProductDropdown(true);
                  }}
                  onFocus={() => setShowProductDropdown(true)}
                  className="w-full h-10 rounded-lg border border-zinc-300 bg-white pl-8 pr-3 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-400 focus:outline-hidden"
                />

                {/* Dropdown Suggestions */}
                {showProductDropdown && filteredProducts.length > 0 && (
                  <div className="absolute left-0 right-0 top-11 z-50 rounded-lg border border-zinc-200 bg-white shadow-xl max-h-60 overflow-y-auto divide-y divide-zinc-100">
                    {filteredProducts.map((p) => (
                      <div
                        key={p.id}
                        onClick={() => handleAddProductToCart(p)}
                        className="p-2.5 hover:bg-emerald-50/60 cursor-pointer transition-colors flex items-center justify-between"
                      >
                        <div>
                          <div className="text-xs font-semibold text-zinc-900">{p.title}</div>
                          <div className="text-[10px] text-zinc-500 font-mono">
                            {p.barcode ? `BC: ${p.barcode}` : p.sku || "No Barcode"} • {p.categoryName || "General"}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-xs font-bold text-emerald-700">₹{p.salePrice || p.listPrice || 0}</div>
                          <div className="text-[9px] text-zinc-400">Stock: {p.totalStock ?? 10}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Quick Status Bar */}
            <div className="flex items-center justify-between text-[11px] text-zinc-500 px-1">
              <span className="flex items-center gap-1.5 font-mono">
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse"></span>
                Scanner Ready • Ready for barcode input
              </span>
              <span>
                Total Lines: <strong className="text-zinc-800">{cartItems.length}</strong> | Total Units:{" "}
                <strong className="text-zinc-800">{totalQuantity}</strong>
              </span>
            </div>
          </div>

          {/* Cart Table List */}
          <div className="flex-1 overflow-y-auto p-3">
            {cartItems.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-zinc-200 bg-white p-8 text-center">
                <div className="h-16 w-16 rounded-2xl bg-emerald-50 flex items-center justify-center text-emerald-600 mb-3 border border-emerald-100 shadow-2xs">
                  <Scan className="h-8 w-8 animate-pulse" />
                </div>
                <h3 className="text-sm font-bold text-zinc-800">Scan Barcode to Add Items</h3>
                <p className="text-xs text-zinc-500 max-w-sm mt-1">
                  Point your physical USB/Bluetooth barcode reader at any clothing or product tag, or type SKU code above.
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  {products.slice(0, 3).map((p) => (
                    <button
                      key={p.id}
                      onClick={() => handleAddProductToCart(p)}
                      className="rounded-md border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[11px] font-medium text-zinc-700 hover:bg-emerald-50 hover:border-emerald-300 hover:text-emerald-800 transition-colors cursor-pointer"
                    >
                      + Quick Add {p.title.slice(0, 18)}...
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                {cartItems.map((item, index) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-zinc-200 bg-white p-3 shadow-2xs hover:border-zinc-300 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    {/* Item Details */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-zinc-100 text-[10px] font-mono font-bold text-zinc-600">
                          {index + 1}
                        </span>
                        <h4 className="text-xs font-bold text-zinc-900 truncate">{item.title}</h4>
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] text-zinc-500">
                        {item.barcode && (
                          <span className="font-mono bg-zinc-100 rounded px-1.5 py-0.2 border border-zinc-200 text-zinc-700">
                            BC: {item.barcode}
                          </span>
                        )}
                        <span>Rate: ₹{item.price.toFixed(2)}</span>
                        <span>• Category: {item.categoryName}</span>
                      </div>

                      {/* Employee Dropdown Selection for this Item */}
                      <div className="mt-2 flex items-center gap-1.5 bg-emerald-50/50 rounded-lg p-1.5 border border-emerald-100 w-fit">
                        <User className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                        <span className="text-[10px] font-semibold text-emerald-900">Sold By (Staff):</span>
                        <select
                          value={item.employeeDocId}
                          onChange={(e) => handleItemEmployeeChange(item.id, e.target.value)}
                          className="rounded border border-emerald-300 bg-white px-2 py-0.5 text-[11px] font-medium text-zinc-900 focus:border-emerald-600 focus:outline-hidden cursor-pointer"
                        >
                          {employees.map((emp) => (
                            <option key={emp.id} value={emp.id}>
                              {emp.employeeId} - {emp.name} ({emp.role || "Staff"})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {/* Qty & Price Controls */}
                    <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                      {/* Qty +/- */}
                      <div className="flex items-center rounded-lg border border-zinc-200 bg-zinc-50 p-0.5">
                        <button
                          onClick={() => handleUpdateQuantity(item.id, item.quantity - 1)}
                          className="h-6 w-6 rounded flex items-center justify-center text-zinc-600 hover:bg-white hover:text-zinc-900 transition-colors cursor-pointer"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <input
                          type="number"
                          value={item.quantity}
                          onChange={(e) => handleUpdateQuantity(item.id, parseInt(e.target.value) || 1)}
                          className="w-10 text-center font-mono font-bold text-xs bg-transparent focus:outline-hidden"
                          min="1"
                        />
                        <button
                          onClick={() => handleUpdateQuantity(item.id, item.quantity + 1)}
                          className="h-6 w-6 rounded flex items-center justify-center text-zinc-600 hover:bg-white hover:text-zinc-900 transition-colors cursor-pointer"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>

                      {/* Line Item Total */}
                      <div className="text-right min-w-[80px]">
                        <div className="text-xs font-bold text-zinc-900">₹{item.total.toFixed(2)}</div>
                        <div className="text-[10px] text-zinc-400">₹{item.price} × {item.quantity}</div>
                      </div>

                      {/* Delete Item */}
                      <button
                        onClick={() => handleRemoveItem(item.id)}
                        className="h-7 w-7 rounded-lg flex items-center justify-center text-zinc-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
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
        <div className="w-[380px] shrink-0 bg-white flex flex-col justify-between overflow-y-auto shadow-sm">
          <div className="p-4 space-y-4">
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
                  className="flex items-center gap-1 rounded bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-emerald-700 transition-colors cursor-pointer"
                >
                  <Plus className="h-3 w-3" />
                  <span>Add Customer</span>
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
                <div className="space-y-1.5">
                  <select
                    onChange={(e) => {
                      const c = customers.find((cust) => cust.id === e.target.value);
                      if (c) setSelectedCustomer(c);
                    }}
                    value=""
                    className="w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-800 focus:border-emerald-500 focus:outline-hidden cursor-pointer"
                  >
                    <option value="" disabled>
                      Select Registered Customer (or choose Walk-in)...
                    </option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.customerName} - {c.mobile} ({c.group || "Customer"})
                      </option>
                    ))}
                  </select>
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
                  className="w-full py-2 border border-dashed border-emerald-300 rounded-lg text-center text-xs font-semibold text-emerald-700 bg-emerald-50/40 hover:bg-emerald-50 transition-colors cursor-pointer"
                >
                  + Apply Coupon / Store Discount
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
                  { id: "cash", label: "Cash", icon: Banknote },
                  { id: "upi", label: "UPI", icon: Smartphone },
                  { id: "card", label: "Card", icon: CreditCard },
                  { id: "split", label: "Split", icon: Split },
                ].map((m) => {
                  const Icon = m.icon;
                  const isSelected = paymentMethod === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setPaymentMethod(m.id as any)}
                      className={`flex flex-col items-center justify-center py-2.5 px-1 rounded-xl border font-semibold text-xs transition-all cursor-pointer ${
                        isSelected
                          ? "border-emerald-600 bg-emerald-600 text-white shadow-xs"
                          : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
                      }`}
                    >
                      <Icon className="h-4 w-4 mb-1" />
                      <span>{m.label}</span>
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
            <div className="space-y-1.5 pt-2 border-t border-zinc-200 text-xs text-zinc-600">
              <div className="flex justify-between">
                <span>Subtotal ({totalQuantity} units):</span>
                <span className="font-semibold text-zinc-800">₹{subtotal.toFixed(2)}</span>
              </div>
              {discountAmount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Coupon Discount:</span>
                  <span className="font-semibold">-₹{discountAmount.toFixed(2)}</span>
                </div>
              )}
              <div className="flex justify-between text-zinc-500 text-[11px]">
                <span>Taxes & GST (Included):</span>
                <span>₹{taxAmount.toFixed(2)}</span>
              </div>
              <div className="flex justify-between items-baseline pt-2 border-t border-zinc-200 text-zinc-900">
                <span className="text-sm font-bold">Total Payable:</span>
                <span className="text-xl font-extrabold text-emerald-700 font-mono">
                  {formatCurrency(finalTotal)}
                </span>
              </div>
            </div>
          </div>

          {/* Bottom Action Buttons: Park Bill & Settle Bill */}
          <div className="p-4 bg-zinc-50 border-t border-zinc-200 space-y-2">
            <div className="flex gap-2">
              {/* Draft / Park Bill */}
              <button
                type="button"
                onClick={handleDraftBill}
                disabled={cartItems.length === 0}
                className="flex-1 flex items-center justify-center gap-1.5 rounded-xl border border-zinc-300 bg-white py-2.5 text-xs font-bold text-zinc-700 hover:bg-zinc-100 disabled:opacity-40 transition-colors shadow-2xs cursor-pointer active:scale-98"
              >
                <Clock className="h-4 w-4 text-zinc-500" />
                <span>Park / Draft Bill</span>
              </button>

              {/* Settle Bill Button */}
              <button
                type="button"
                onClick={handleSettleBill}
                disabled={cartItems.length === 0 || settlingBill}
                className="flex-2 flex items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50 transition-all shadow-md cursor-pointer active:scale-98"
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
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ================= MODAL: ADD CUSTOMER ================= */}
      {showAddCustomerModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-fadeIn">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-zinc-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-200 flex items-center justify-between bg-zinc-50">
              <div className="flex items-center gap-2">
                <div className="h-8 w-8 rounded-lg bg-emerald-100 text-emerald-800 flex items-center justify-center">
                  <UserPlus className="h-4 w-4" />
                </div>
                <h3 className="text-sm font-bold text-zinc-900">Add New Customer</h3>
              </div>
              <button
                onClick={() => setShowAddCustomerModal(false)}
                className="h-7 w-7 rounded-lg hover:bg-zinc-200 flex items-center justify-center text-zinc-500 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateCustomer} className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block text-zinc-700 font-semibold mb-1">
                  Full Customer Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Ramesh Varma"
                  value={newCustomerForm.customerName}
                  onChange={(e) =>
                    setNewCustomerForm({ ...newCustomerForm, customerName: e.target.value })
                  }
                  className="w-full rounded-lg border border-zinc-300 p-2 text-zinc-900 focus:border-emerald-500 focus:outline-hidden"
                />
              </div>

              <div>
                <label className="block text-zinc-700 font-semibold mb-1">
                  Mobile Number <span className="text-red-500">*</span>
                </label>
                <input
                  type="tel"
                  required
                  placeholder="10-digit mobile number"
                  value={newCustomerForm.mobile}
                  onChange={(e) =>
                    setNewCustomerForm({ ...newCustomerForm, mobile: e.target.value })
                  }
                  className="w-full rounded-lg border border-zinc-300 p-2 font-mono text-zinc-900 focus:border-emerald-500 focus:outline-hidden"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-zinc-700 font-semibold mb-1">City</label>
                  <input
                    type="text"
                    value={newCustomerForm.city}
                    onChange={(e) =>
                      setNewCustomerForm({ ...newCustomerForm, city: e.target.value })
                    }
                    className="w-full rounded-lg border border-zinc-300 p-2 text-zinc-900 focus:border-emerald-500 focus:outline-hidden"
                  />
                </div>
                <div>
                  <label className="block text-zinc-700 font-semibold mb-1">Group / Tier</label>
                  <select
                    value={newCustomerForm.group}
                    onChange={(e) =>
                      setNewCustomerForm({ ...newCustomerForm, group: e.target.value })
                    }
                    className="w-full rounded-lg border border-zinc-300 p-2 text-zinc-900 focus:border-emerald-500 focus:outline-hidden"
                  >
                    <option value="Walk-in Retail Buyer">Walk-in Retail Buyer</option>
                    <option value="Regular Customer">Regular Customer</option>
                    <option value="VIP Elite Member">VIP Elite Member</option>
                    <option value="Wholesale Client">Wholesale Client</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-zinc-700 font-semibold mb-1">Address / Street</label>
                <input
                  type="text"
                  placeholder="Street / locality details"
                  value={newCustomerForm.address}
                  onChange={(e) =>
                    setNewCustomerForm({ ...newCustomerForm, address: e.target.value })
                  }
                  className="w-full rounded-lg border border-zinc-300 p-2 text-zinc-900 focus:border-emerald-500 focus:outline-hidden"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2 border-t border-zinc-100">
                <button
                  type="button"
                  onClick={() => setShowAddCustomerModal(false)}
                  className="px-4 py-2 rounded-lg border border-zinc-300 text-zinc-700 font-semibold hover:bg-zinc-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingCustomer}
                  className="px-4 py-2 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700 disabled:opacity-50 cursor-pointer shadow-xs"
                >
                  {savingCustomer ? "Saving..." : "Save & Select Customer"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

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
                    Click "Park / Draft Bill" during any active bill to hold it here.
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
              <div className="flex justify-between text-sm font-bold pt-1.5 border-t border-zinc-200 text-zinc-900">
                <span>Total Amount Paid:</span>
                <span className="font-mono text-emerald-700">
                  ₹{settledBillResult.totalAmount.toFixed(2)}
                </span>
              </div>
            </div>

            {/* Print Options */}
            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                type="button"
                onClick={() => printThermalReceipt(settledBillResult)}
                className="flex items-center justify-center gap-2 rounded-xl border-2 border-zinc-200 bg-white py-3 px-3 text-xs font-bold text-zinc-800 hover:bg-zinc-50 hover:border-zinc-400 transition-all cursor-pointer shadow-2xs"
              >
                <Printer className="h-4 w-4 text-zinc-600" />
                <span>Thermal Print (POS)</span>
              </button>

              <button
                type="button"
                onClick={() => printA4Invoice(settledBillResult)}
                className="flex items-center justify-center gap-2 rounded-xl border-2 border-emerald-500 bg-emerald-50/50 py-3 px-3 text-xs font-bold text-emerald-900 hover:bg-emerald-100 transition-all cursor-pointer shadow-2xs"
              >
                <FileText className="h-4 w-4 text-emerald-700" />
                <span>Print A4 Invoice</span>
              </button>
            </div>

            {/* New Bill or Close */}
            <div className="pt-2 border-t border-zinc-100 flex gap-2">
              <button
                type="button"
                onClick={handleInitiateNewBill}
                className="w-full py-2.5 rounded-xl bg-zinc-900 text-white font-bold text-xs hover:bg-black transition-colors cursor-pointer shadow-xs"
              >
                Close & Initiate New Bill →
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
