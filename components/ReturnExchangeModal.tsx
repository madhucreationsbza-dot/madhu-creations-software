"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import { collection, getDocs, limit, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import SearchableDropdown, { type DropdownOption } from "@/components/SearchableDropdown";
import {
  EXCHANGE_REASONS,
  RETURN_REASONS,
  lookupBarcodeForReturnExchange,
  processSimpleReturnOrExchange,
  type ExchangeRecord,
  type ReturnRecord,
  type ScannedBarcodeLookupResult,
} from "@/lib/returnsExchanges";
import { formatCurrency } from "@/lib/salesTypes";
import {
  AlertCircle,
  ArrowLeftRight,
  Barcode,
  Check,
  CheckCircle2,
  Package,
  Phone,
  RefreshCw,
  RotateCcw,
  Scan,
  Search,
  Sparkles,
  User,
  X,
} from "lucide-react";

export interface SimpleProductOption {
  id: string;
  sku?: string;
  shortcode?: string;
  name?: string;
  title: string;
  salePrice?: number;
  listPrice?: number;
  categoryName?: string;
}

interface ReturnExchangeModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialMode?: "return" | "exchange";
  allowModeSwitch?: boolean;
  productsList?: SimpleProductOption[];
  onCompleted?: (result: {
    mode: "return" | "exchange";
    refNo: string;
    record: ReturnRecord | ExchangeRecord;
    releasedBarcode?: string;
    productId: string;
    quantity: number;
  }) => void;
  onApplyExchangeToBill?: (exchangeRecord: ExchangeRecord) => void;
}

export default function ReturnExchangeModal({
  isOpen,
  onClose,
  initialMode = "return",
  allowModeSwitch = true,
  productsList,
  onCompleted,
  onApplyExchangeToBill,
}: ReturnExchangeModalProps) {
  const [mode, setMode] = useState<"return" | "exchange">(initialMode);
  const [entryType, setEntryType] = useState<"barcode" | "no_barcode">("barcode");

  // Barcode scan state
  const [barcodeInput, setBarcodeInput] = useState("");
  const [lookingUp, setLookingUp] = useState(false);
  const [lookupError, setLookupError] = useState("");
  const [scannedData, setScannedData] = useState<ScannedBarcodeLookupResult | null>(null);
  const barcodeInputRef = useRef<HTMLInputElement>(null);

  // No-barcode manual state
  const [fetchedProducts, setFetchedProducts] = useState<SimpleProductOption[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(false);
  const products = useMemo(
    () => (productsList && productsList.length > 0 ? productsList : fetchedProducts),
    [fetchedProducts, productsList]
  );
  const [manualProductId, setManualProductId] = useState("");
  const [manualQty, setManualQty] = useState("1");
  const [manualUnitPrice, setManualUnitPrice] = useState("");
  const [manualBillNo, setManualBillNo] = useState("");

  // Customer info (Mobile required for Exchange so value attaches to customer mobile)
  const [customerMobile, setCustomerMobile] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [matchedCustomerId, setMatchedCustomerId] = useState("");
  const [matchedCustomerCode, setMatchedCustomerCode] = useState("");
  const [lookingUpCustomer, setLookingUpCustomer] = useState(false);

  // Shared reason & notes & submit state
  const [reason, setReason] = useState(
    initialMode === "exchange" ? EXCHANGE_REASONS[0] : RETURN_REASONS[0]
  );
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [completedResult, setCompletedResult] = useState<{
    mode: "return" | "exchange";
    refNo: string;
    record: ReturnRecord | ExchangeRecord;
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    queueMicrotask(() => {
      setMode(initialMode);
      setEntryType("barcode");
      setBarcodeInput("");
      setLookupError("");
      setScannedData(null);
      setManualProductId("");
      setManualQty("1");
      setManualUnitPrice("");
      setManualBillNo("");
      setCustomerMobile("");
      setCustomerName("");
      setMatchedCustomerId("");
      setMatchedCustomerCode("");
      setReason(initialMode === "exchange" ? EXCHANGE_REASONS[0] : RETURN_REASONS[0]);
      setNotes("");
      setSubmitError("");
      setCompletedResult(null);
      barcodeInputRef.current?.focus();
    });
  }, [initialMode, isOpen]);

  useEffect(() => {
    if (!isOpen || (productsList && productsList.length > 0) || fetchedProducts.length > 0) return;
    let active = true;
    queueMicrotask(() => {
      if (active) setLoadingProducts(true);
    });
    getDocs(query(collection(db, "products"), limit(600)))
      .then((snap) => {
        if (!active) return;
        const list = snap.docs
          .map((d) => {
            const raw = d.data();
            const title = String(raw.name || raw.title || "Untitled Product");
            return {
              id: d.id,
              sku: String(raw.sku || ""),
              shortcode: String(raw.shortcode || ""),
              name: title,
              title,
              salePrice: typeof raw.salePrice === "number" ? raw.salePrice : undefined,
              listPrice: typeof raw.listPrice === "number" ? raw.listPrice : undefined,
              categoryName: String(raw.categoryName || "General"),
            };
          })
          .sort((a, b) => a.title.localeCompare(b.title));
        setFetchedProducts(list);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingProducts(false);
      });
    return () => {
      active = false;
    };
  }, [fetchedProducts.length, isOpen, productsList]);

  const handleModeChange = (nextMode: "return" | "exchange") => {
    setMode(nextMode);
    setReason(nextMode === "exchange" ? EXCHANGE_REASONS[0] : RETURN_REASONS[0]);
    setSubmitError("");
  };

  const handleBarcodeLookup = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const code = barcodeInput.trim();
    if (!code) {
      setLookupError("Please scan or enter a barcode first.");
      return;
    }
    setLookingUp(true);
    setLookupError("");
    setSubmitError("");
    setCompletedResult(null);
    try {
      const res = await lookupBarcodeForReturnExchange(code);
      if (!res) {
        setScannedData(null);
        setLookupError(`No item found for barcode "${code}". Use "No Barcode" tab if tag is missing.`);
      } else {
        setScannedData(res);
        if (res.customerMobile) {
          setCustomerMobile(res.customerMobile);
        }
        if (res.customerName && res.customerName !== "Walk-in Retail Buyer") {
          setCustomerName(res.customerName);
        }
        if (res.customerId) setMatchedCustomerId(res.customerId);
        if (res.customerCode) setMatchedCustomerCode(res.customerCode);
      }
    } catch (err) {
      console.error("Barcode lookup error:", err);
      setLookupError("Failed to look up barcode. Please try again.");
    } finally {
      setLookingUp(false);
    }
  };

  const selectedManualProduct = useMemo(
    () => products.find((p) => p.id === manualProductId) || null,
    [manualProductId, products]
  );

  const productOptions: DropdownOption[] = useMemo(
    () =>
      products.map((p) => {
        const codePart = [p.shortcode, p.sku].filter(Boolean).join(" / ");
        return {
          value: p.id,
          label: codePart ? `${codePart} — ${p.title}` : p.title,
          sublabel: p.categoryName || "General",
        };
      }),
    [products]
  );

  const handleSelectManualProduct = (val: string) => {
    setManualProductId(val);
    const prod = products.find((p) => p.id === val);
    if (prod) {
      const defaultPrice = prod.salePrice ?? prod.listPrice ?? 0;
      setManualUnitPrice(defaultPrice > 0 ? String(defaultPrice) : "0");
    }
  };

  const handleCustomerMobileChange = async (rawVal: string) => {
    const cleaned = rawVal.replace(/[^0-9+\- ]/g, "").slice(0, 15);
    setCustomerMobile(cleaned);
    const digits = cleaned.replace(/[^0-9]/g, "");
    if (digits.length === 10) {
      setLookingUpCustomer(true);
      try {
        let custSnap = await getDocs(
          query(collection(db, "customers"), where("mobile", "==", digits), limit(1))
        );
        if (custSnap.empty) {
          custSnap = await getDocs(
            query(collection(db, "customers"), where("mobile", "==", cleaned.trim()), limit(1))
          );
        }
        if (!custSnap.empty) {
          const d = custSnap.docs[0];
          const data = d.data();
          setMatchedCustomerId(d.id);
          setMatchedCustomerCode(String(data.customerId || data.code || ""));
          if (data.name) setCustomerName(String(data.name));
        } else {
          setMatchedCustomerId("");
          setMatchedCustomerCode("");
        }
      } catch {
        // Non-blocking
      } finally {
        setLookingUpCustomer(false);
      }
    } else if (digits.length < 10) {
      setMatchedCustomerId("");
      setMatchedCustomerCode("");
    }
  };

  const handleConfirm = async () => {
    if (submitting) return;
    setSubmitError("");

    const mobileDigits = customerMobile.replace(/[^0-9]/g, "");
    if (mode === "exchange" && mobileDigits.length < 10) {
      setSubmitError("Customer Mobile Number (at least 10 digits) is required to save an Exchange.");
      return;
    }

    if (!reason.trim()) {
      setSubmitError("Please select or enter a reason.");
      return;
    }

    if (entryType === "barcode") {
      if (!scannedData) {
        setSubmitError("Scan a barcode first to view item details.");
        return;
      }

      setSubmitting(true);
      try {
        const finalMobile = mobileDigits || scannedData.customerMobile || "";
        const finalName =
          customerName.trim() ||
          scannedData.customerName ||
          (finalMobile ? `Customer (${finalMobile})` : "Walk-in Retail Buyer");
        const res = await processSimpleReturnOrExchange({
          mode,
          hasBarcode: true,
          barcode: scannedData.barcode,
          purchaseId: scannedData.purchaseId,
          productId: scannedData.productId,
          productName: scannedData.productName,
          brand: scannedData.brand,
          size: scannedData.size,
          color: scannedData.color,
          design: scannedData.design,
          quantity: 1,
          unitPrice: scannedData.salePrice,
          reason: reason.trim(),
          notes: notes.trim(),
          billId: scannedData.billId,
          billNo: scannedData.billNo,
          customerId: matchedCustomerId || scannedData.customerId,
          customerCode: matchedCustomerCode || scannedData.customerCode,
          customerName: finalName,
          customerMobile: finalMobile,
        });

        const msg = `${mode === "exchange" ? "Exchange" : "Return"} ${res.refNo} confirmed! +1 added to "${scannedData.productName}" and barcode ${scannedData.barcode} is now Available.${mode === "exchange" && finalMobile ? ` Saved for customer mobile ${finalMobile}.` : ""}`;
        setCompletedResult({
          mode,
          refNo: res.refNo,
          record: res.record,
          message: msg,
        });
        onCompleted?.({
          mode,
          refNo: res.refNo,
          record: res.record,
          releasedBarcode: scannedData.barcode,
          productId: scannedData.productId,
          quantity: 1,
        });
        setScannedData(null);
        setBarcodeInput("");
        setCustomerMobile("");
        setCustomerName("");
        setMatchedCustomerId("");
        setMatchedCustomerCode("");
        setNotes("");
      } catch (err) {
        console.error("Failed processing barcode return/exchange:", err);
        setSubmitError(err instanceof Error ? err.message : "Failed to save.");
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // No Barcode manual flow
    if (!selectedManualProduct) {
      setSubmitError("Please select a product.");
      return;
    }
    const qtyNum = parseInt(manualQty, 10);
    if (!qtyNum || qtyNum < 1) {
      setSubmitError("Quantity must be at least 1.");
      return;
    }
    const priceNum = Math.max(0, parseFloat(manualUnitPrice) || 0);

    setSubmitting(true);
    try {
      const finalMobile = mobileDigits;
      const finalName =
        customerName.trim() ||
        (finalMobile ? `Customer (${finalMobile})` : "Walk-in Retail Buyer");
      const res = await processSimpleReturnOrExchange({
        mode,
        hasBarcode: false,
        productId: selectedManualProduct.id,
        productName: selectedManualProduct.title,
        quantity: qtyNum,
        unitPrice: priceNum,
        reason: reason.trim(),
        notes: notes.trim(),
        billNo: manualBillNo.trim() || "Direct",
        customerId: matchedCustomerId || undefined,
        customerCode: matchedCustomerCode || undefined,
        customerName: finalName,
        customerMobile: finalMobile || undefined,
      });

      const msg = `${mode === "exchange" ? "Exchange" : "Return"} ${res.refNo} confirmed! +${qtyNum} qty added to "${selectedManualProduct.title}".${mode === "exchange" && finalMobile ? ` Saved for customer mobile ${finalMobile}.` : ""}`;
      setCompletedResult({
        mode,
        refNo: res.refNo,
        record: res.record,
        message: msg,
      });
      onCompleted?.({
        mode,
        refNo: res.refNo,
        record: res.record,
        productId: selectedManualProduct.id,
        quantity: qtyNum,
      });
      setManualProductId("");
      setManualQty("1");
      setManualUnitPrice("");
      setManualBillNo("");
      setCustomerMobile("");
      setCustomerName("");
      setMatchedCustomerId("");
      setMatchedCustomerCode("");
      setNotes("");
    } catch (err) {
      console.error("Failed processing manual return/exchange:", err);
      setSubmitError(err instanceof Error ? err.message : "Failed to save.");
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  const isExchange = mode === "exchange";
  const reasonOptions = (isExchange ? EXCHANGE_REASONS : RETURN_REASONS).map((r) => ({
    value: r,
    label: r,
  }));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-[3px] bg-white shadow-xl border border-[#cbd5e1] overflow-hidden flex flex-col max-h-[92vh] text-[#0f172a]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#96410f] bg-[#b85418] text-white flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div
              className={`h-9 w-9 rounded border flex items-center justify-center ${
                isExchange
                  ? "bg-[#eef7fc] border-[#cbd5e1] text-[#b85418]"
                  : "bg-[#ddf7ec] border-[#9fd4b0] text-[#0e6b4c]"
              }`}
            >
              {isExchange ? (
                <ArrowLeftRight className="h-4.5 w-4.5" />
              ) : (
                <RotateCcw className="h-4.5 w-4.5" />
              )}
            </div>
            <div>
              <h3 className="text-sm font-medium text-white">
                {allowModeSwitch
                  ? "Return & Exchange"
                  : isExchange
                    ? "New Exchange"
                    : "New Return"}
              </h3>
              <p className="text-[11px] text-[#456890]">
                Scan barcode to view details &amp; click Okay, or add quantity directly without barcode
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {allowModeSwitch && (
              <div className="inline-flex rounded border border-[#cbd5e1] bg-white/90 p-0.5">
                <button
                  type="button"
                  onClick={() => handleModeChange("return")}
                  className={`inline-flex items-center gap-1 rounded-sm px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    !isExchange
                      ? "bg-[#15803d] text-white"
                      : "text-[#b85418] hover:bg-[#f1f5f9]"
                  }`}
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Return</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleModeChange("exchange")}
                  className={`inline-flex items-center gap-1 rounded-sm px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    isExchange
                      ? "bg-[#15803d] text-white"
                      : "text-[#b85418] hover:bg-[#f1f5f9]"
                  }`}
                >
                  <ArrowLeftRight className="h-3 w-3" />
                  <span>Exchange</span>
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              className="h-7 w-7 rounded border border-[#cbd5e1] bg-white hover:bg-white flex items-center justify-center text-[#b85418] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {/* Entry Type Switch: Scan Barcode vs No Barcode */}
          <div className="grid grid-cols-2 gap-2 rounded-[3px] border border-[#cbd5e1] bg-[#f4f5f7] p-1">
            <button
              type="button"
              onClick={() => {
                setEntryType("barcode");
                setSubmitError("");
                window.setTimeout(() => barcodeInputRef.current?.focus(), 40);
              }}
              className={`flex items-center justify-center gap-2 rounded-sm py-2 text-xs font-medium transition-all cursor-pointer ${
                entryType === "barcode"
                  ? "bg-white text-[#0e6b4c] shadow-2xs border border-[#9fd4b0]"
                  : "text-[#475569] hover:text-[#0f172a]"
              }`}
            >
              <Scan className="h-3.5 w-3.5" />
              <span>Scan Barcode</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setEntryType("no_barcode");
                setSubmitError("");
              }}
              className={`flex items-center justify-center gap-2 rounded-sm py-2 text-xs font-medium transition-all cursor-pointer ${
                entryType === "no_barcode"
                  ? "bg-white text-[#b85418] shadow-2xs border border-[#cbd5e1]"
                  : "text-[#475569] hover:text-[#0f172a]"
              }`}
            >
              <Package className="h-3.5 w-3.5" />
              <span>No Barcode (Add Qty)</span>
            </button>
          </div>

          {/* Success Banner */}
          {completedResult && (
            <div className="rounded-[3px] border border-[#99d8b5] bg-[#ddf7ec] p-3.5 space-y-2.5">
              <div className="flex items-start gap-2.5 text-[#0e6b4c]">
                <CheckCircle2 className="h-4 w-4 text-[#0e6b4c] shrink-0 mt-0.5" />
                <div className="flex-1">
                  <div className="font-medium">{completedResult.message}</div>
                </div>
              </div>
              {completedResult.mode === "exchange" &&
                onApplyExchangeToBill &&
                "exchangeNo" in completedResult.record && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        onApplyExchangeToBill(completedResult.record as ExchangeRecord);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1.5 rounded border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>
                        Apply {completedResult.refNo} (-
                        {formatCurrency((completedResult.record as ExchangeRecord).exchangeValue)}) to
                        POS Bill
                      </span>
                    </button>
                  </div>
                )}
            </div>
          )}

          {entryType === "barcode" ? (
            <div className="space-y-4">
              {/* Scan Input */}
              <form onSubmit={handleBarcodeLookup} className="space-y-1.5">
                <label className="block font-medium text-[#991b1b]">
                  1. Scan or Enter Barcode
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Barcode className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#0e6b4c]" />
                    <input
                      ref={barcodeInputRef}
                      type="text"
                      value={barcodeInput}
                      onChange={(e) => setBarcodeInput(e.target.value)}
                      placeholder="Scan barcode tag or type barcode & press Enter..."
                      className="w-full h-9 rounded border border-[#cbd5e1] bg-white pl-9 pr-8 text-sm font-mono font-medium text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                    />
                    {barcodeInput && (
                      <button
                        type="button"
                        onClick={() => {
                          setBarcodeInput("");
                          setScannedData(null);
                          setLookupError("");
                          barcodeInputRef.current?.focus();
                        }}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#7188a3] hover:text-[#0f172a] cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <button
                    type="submit"
                    disabled={lookingUp}
                    className="inline-flex items-center gap-1.5 rounded border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-4 h-9 text-xs font-medium text-white cursor-pointer disabled:opacity-50"
                  >
                    {lookingUp ? (
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Search className="h-3.5 w-3.5" />
                    )}
                    <span>{lookingUp ? "Finding..." : "Lookup"}</span>
                  </button>
                </div>
              </form>

              {lookupError && (
                <div className="rounded-[3px] border border-[#e2b4b4] bg-[#f6dfe1] px-3.5 py-2.5 flex items-center justify-between gap-3 text-[#8b1e2b]">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{lookupError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEntryType("no_barcode")}
                    className="shrink-0 rounded border border-[#e2b4b4] bg-white px-2.5 py-1 text-[11px] font-medium text-[#8b1e2b] hover:bg-[#f6dfe1] cursor-pointer"
                  >
                    Use No Barcode
                  </button>
                </div>
              )}

              {/* Displayed Scanned Data */}
              {scannedData && (
                <div className="rounded-[3px] border border-[#99d8b5] bg-[#ddf7ec] p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#99d8b5] pb-2.5">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-sm font-medium text-[#0f172a]">
                          {scannedData.barcode}
                        </span>
                        <span
                          className={`rounded border px-2 py-0.5 text-[10px] font-medium ${
                            scannedData.isUsed
                              ? "border-[#e7ce7e] bg-[#fcf3cf] text-[#78350f]"
                              : "border-[#99d8b5] bg-[#ddf7ec] text-[#0e6b4c]"
                          }`}
                        >
                          {scannedData.isUsed ? "Sold / Used" : "Available"}
                        </span>
                      </div>
                      <div className="text-sm font-medium text-[#0f172a] mt-1">
                        {scannedData.productName}
                      </div>
                      {scannedData.productSku && (
                        <div className="text-[11px] font-mono text-[#475569]">
                          SKU: {scannedData.productSku}
                        </div>
                      )}
                    </div>

                    <div className="text-right font-mono">
                      <div className="text-[10px] uppercase text-[#3a7352]">
                        {scannedData.billId ? "Sold Net Price" : "Sale Price"}
                      </div>
                      <div className="text-base font-medium text-[#0e6b4c]">
                        {formatCurrency(scannedData.salePrice)}
                      </div>
                      {(scannedData.additionalDiscountPerUnit || 0) > 0 && (
                        <div className="text-[9.5px] text-[#8b1e2b]">
                          Rate {formatCurrency(scannedData.saleRate || scannedData.salePrice)} − Disc {formatCurrency(scannedData.additionalDiscountPerUnit || 0)}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                    <div className="rounded bg-white border border-[#cbd5e1] p-2">
                      <div className="text-[9.5px] uppercase text-[#5c7490] font-medium">Purchase ID</div>
                      <div className="font-mono font-medium text-[#0f172a] mt-0.5">
                        {scannedData.purchaseNo ? `#${scannedData.purchaseNo}` : "—"}
                      </div>
                    </div>
                    <div className="rounded bg-white border border-[#cbd5e1] p-2">
                      <div className="text-[9.5px] uppercase text-[#5c7490] font-medium">Variant / Attrs</div>
                      <div className="font-medium text-[#0f172a] mt-0.5 truncate">
                        {[scannedData.brand, scannedData.size, scannedData.color, scannedData.design]
                          .filter(Boolean)
                          .join(" / ") || "Not Variant"}
                      </div>
                    </div>
                    <div className="rounded bg-white border border-[#cbd5e1] p-2">
                      <div className="text-[9.5px] uppercase text-[#5c7490] font-medium">Bill No</div>
                      <div className="font-mono font-medium text-[#0f172a] mt-0.5">
                        {scannedData.billNo || "—"}
                      </div>
                    </div>
                    <div className="rounded bg-white border border-[#cbd5e1] p-2">
                      <div className="text-[9.5px] uppercase text-[#5c7490] font-medium">Customer</div>
                      <div className="font-medium text-[#0f172a] mt-0.5 truncate">
                        {scannedData.customerName || "Walk-in"}
                      </div>
                    </div>
                  </div>

                  <div className="text-[11px] font-medium text-[#0e6b4c] bg-white rounded border border-[#99d8b5] px-3 py-2">
                    Click <strong>Okay</strong> below to add <strong>+1 quantity</strong> to{" "}
                    <strong>{scannedData.productName}</strong> and make barcode{" "}
                    <strong className="font-mono">{scannedData.barcode}</strong>{" "}
                    <strong>Available</strong> again.
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* NO BARCODE (MANUAL QTY) FLOW */
            <div className="space-y-3 rounded-[3px] border border-[#cbd5e1] bg-[#f4f5f7] p-4">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-6 space-y-1">
                  <label className="block font-medium text-[#991b1b]">
                    Select Product <span className="text-[#a64449]">*</span>
                  </label>
                  <SearchableDropdown
                    size="sm"
                    options={productOptions}
                    value={manualProductId}
                    onChange={handleSelectManualProduct}
                    placeholder={loadingProducts ? "Loading products..." : "Search SKU or Product Name..."}
                    searchPlaceholder="Type SKU or product name..."
                  />
                </div>

                <div className="sm:col-span-3 space-y-1">
                  <label className="block font-medium text-[#991b1b]">
                    Quantity <span className="text-[#a64449]">*</span>
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={manualQty}
                    onChange={(e) => setManualQty(e.target.value)}
                    className="w-full h-9 rounded border border-[#cbd5e1] bg-white px-3 text-sm font-mono font-medium text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  />
                </div>

                <div className="sm:col-span-3 space-y-1">
                  <label className="block font-medium text-[#991b1b]">
                    Unit Price (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0"
                    value={manualUnitPrice}
                    onChange={(e) => setManualUnitPrice(e.target.value)}
                    className="w-full h-9 rounded border border-[#cbd5e1] bg-white px-3 text-sm font-mono font-medium text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="block font-medium text-[#991b1b]">
                  Original Bill No (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. 071220261"
                  value={manualBillNo}
                  onChange={(e) => setManualBillNo(e.target.value)}
                  className="w-full h-8 rounded border border-[#cbd5e1] bg-white px-3 text-xs font-mono text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                />
              </div>
            </div>
          )}

          {/* Customer Mobile Number & Name (Required for Exchange so value links to customer) */}
          <div
            className={`rounded-[3px] border p-3.5 space-y-2.5 ${
              isExchange
                ? "border-[#cbd5e1] bg-[#eef7fc]"
                : "border-[#cbd5e1] bg-[#f4f5f7]"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-medium text-[#0f172a]">
                <Phone className={`h-3.5 w-3.5 ${isExchange ? "text-[#b85418]" : "text-[#5c7490]"}`} />
                <span>
                  Customer Mobile {isExchange ? "(Required to Save Exchange Value)" : "(Optional)"}
                </span>
                {isExchange && <span className="text-[#a64449]">*</span>}
              </div>
              {matchedCustomerCode && (
                <span className="rounded border border-[#99d8b5] bg-[#ddf7ec] px-2 py-0.5 text-[10px] font-mono font-medium text-[#0e6b4c]">
                  Matched: {matchedCustomerCode}
                </span>
              )}
              {lookingUpCustomer && (
                <span className="text-[10px] text-[#475569] font-medium">Checking...</span>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="relative">
                <Phone className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#7188a3]" />
                <input
                  type="tel"
                  value={customerMobile}
                  onChange={(e) => void handleCustomerMobileChange(e.target.value)}
                  placeholder="10-digit customer mobile..."
                  className="w-full h-9 rounded border border-[#cbd5e1] bg-white pl-8 pr-3 text-xs font-mono font-medium text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                />
              </div>
              <div className="relative">
                <User className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#7188a3]" />
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Customer name (auto-fills if registered)"
                  className="w-full h-9 rounded border border-[#cbd5e1] bg-white pl-8 pr-3 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                />
              </div>
            </div>
          </div>

          {/* Reason & Notes (Required for both Return and Exchange) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div className="space-y-1">
              <label className="block font-medium text-[#991b1b]">
                {isExchange ? "Exchange" : "Return"} Reason <span className="text-[#a64449]">*</span>
              </label>
              <SearchableDropdown
                size="sm"
                value={reason}
                onChange={(val) => setReason(val)}
                allowCustom
                searchPlaceholder="Search or type reason..."
                options={reasonOptions}
              />
            </div>

            <div className="space-y-1">
              <label className="block font-medium text-[#991b1b]">
                Notes / Remarks (Optional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Condition note, staff remark..."
                className="w-full h-9 rounded border border-[#cbd5e1] bg-white px-3 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
              />
            </div>
          </div>

          {submitError && (
            <div className="rounded border border-[#e2b4b4] bg-[#f6dfe1] px-3 py-2 text-[#8b1e2b] font-medium flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{submitError}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[#cbd5e1] bg-[#f4f5f7] flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-[#cbd5e1] bg-white px-4 py-2 text-xs font-medium text-[#334155] hover:bg-[#eef7fc] cursor-pointer"
          >
            Close
          </button>
          <button
            type="button"
            disabled={
              submitting ||
              (entryType === "barcode" ? !scannedData : !selectedManualProduct)
            }
            onClick={() => void handleConfirm()}
            className={`inline-flex items-center gap-1.5 rounded border px-5 py-2 text-xs font-medium text-white shadow-xs transition-colors cursor-pointer disabled:opacity-45 ${
              isExchange
                ? "border-[#14532d] bg-[#15803d] hover:bg-[#166534]"
                : "border-[#14532d] bg-[#15803d] hover:bg-[#166534]"
            }`}
          >
            {submitting ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Check className="h-3.5 w-3.5" />
            )}
            <span>
              {submitting
                ? "Saving..."
                : isExchange
                  ? "Okay — Confirm Exchange"
                  : "Okay — Confirm Return"}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
