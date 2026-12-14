"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import {
  collection,
  getDocs,
  addDoc,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import Toast, { type ToastMessage } from "@/components/Toast";
import SearchableDropdown, { type DropdownOption } from "@/components/SearchableDropdown";
import {
  ArrowLeft,
  Check,
  RefreshCw,
  Tag,
  Barcode,
  Percent,
  Hash,
  Package,
} from "lucide-react";

// Keep exported for any existing consumers (e.g. ProductModals)
export function generate8DigitBarcode(): string {
  if (typeof window !== "undefined" && window.crypto && window.crypto.getRandomValues) {
    const array = new Uint32Array(1);
    window.crypto.getRandomValues(array);
    return (10000000 + (array[0] % 90000000)).toString();
  }
  return (10000000 + Math.floor(Date.now() % 90000000)).toString();
}

interface CategoryOption {
  id: string;
  name: string;
}

export default function AddProductView() {
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Only the 5 required product fields
  const [sku, setSku] = useState("");
  const [name, setName] = useState("");
  const [categoryValue, setCategoryValue] = useState("");
  const [hsnCode, setHsnCode] = useState("");
  const [discountable, setDiscountable] = useState<boolean>(true);

  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [loadingCategories, setLoadingCategories] = useState(true);
  const [savingProduct, setSavingProduct] = useState(false);

  // Load categories for the Category dropdown
  useEffect(() => {
    let cancelled = false;
    async function loadCategories() {
      try {
        const catSnap = await getDocs(collection(db, "categories"));
        const catList: CategoryOption[] = [];
        catSnap.forEach((docSnap) => {
          catList.push({
            id: docSnap.id,
            name: docSnap.data().name || "Unnamed Category",
          });
        });
        catList.sort((a, b) => a.name.localeCompare(b.name));
        if (!cancelled) {
          setCategories(catList);
        }
      } catch (err) {
        console.error("Error loading categories:", err);
      } finally {
        if (!cancelled) {
          setLoadingCategories(false);
        }
      }
    }

    loadCategories();
    return () => {
      cancelled = true;
    };
  }, []);

  const categoryOptions: DropdownOption[] = categories.map((c) => ({
    value: c.id,
    label: c.name,
  }));

  const handleSubmitProduct = async (e: React.FormEvent) => {
    e.preventDefault();

    const trimmedSku = sku.trim();
    const trimmedName = name.trim();
    const trimmedCategory = categoryValue.trim();
    const trimmedHsn = hsnCode.trim();

    if (!trimmedSku) {
      setToast({ type: "error", message: "Please enter product SKU" });
      return;
    }
    if (!trimmedName) {
      setToast({ type: "error", message: "Please enter product Name" });
      return;
    }
    if (!trimmedCategory) {
      setToast({ type: "error", message: "Please select or enter a Category" });
      return;
    }
    if (!trimmedHsn) {
      setToast({ type: "error", message: "Please enter HSN Code" });
      return;
    }

    setSavingProduct(true);
    try {
      const nowIso = new Date().toISOString();

      // Resolve existing category or create it if user typed a new category
      let matchedCategory = categories.find(
        (c) =>
          c.id === trimmedCategory ||
          c.name.toLowerCase() === trimmedCategory.toLowerCase()
      );

      if (!matchedCategory) {
        const createdCatRef = await addDoc(collection(db, "categories"), {
          name: trimmedCategory,
          status: "Active",
          createdAt: nowIso,
        });
        matchedCategory = { id: createdCatRef.id, name: trimmedCategory };
        setCategories((prev) =>
          [...prev, matchedCategory!].sort((a, b) => a.name.localeCompare(b.name))
        );
      }

      const productPayload = {
        sku: trimmedSku,
        name: trimmedName,
        title: trimmedName,
        categoryId: matchedCategory.id,
        categoryName: matchedCategory.name,
        hsnCode: trimmedHsn,
        discountable,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      await addDoc(collection(db, "products"), productPayload);

      setSku("");
      setName("");
      setCategoryValue("");
      setHsnCode("");
      setDiscountable(true);

      setToast({
        type: "success",
        message: `Product "${trimmedName}" (${trimmedSku}) saved successfully!`,
      });
    } catch (err: unknown) {
      console.error("Error creating product:", err);
      const msg = err instanceof Error ? err.message : "Failed to create product";
      setToast({ type: "error", message: msg });
    } finally {
      setSavingProduct(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 md:h-[calc(100vh-3rem)] md:overflow-y-auto bg-[#f3f5f8] text-[#0f172a] font-sans select-none">
      {/* Top Sticky Header Bar */}
      <div className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-[#96410f] bg-[#b85418] text-white px-4 sm:px-6 py-2.5 shadow-2xs">
        <div className="flex items-center gap-3">
          <Link
            href="/products"
            className="flex h-8 w-8 items-center justify-center rounded-[3px] border border-[#cbd5e1] bg-white text-[#b85418] hover:bg-white hover:text-[#b85418] transition-colors cursor-pointer"
            title="Back to products list"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2 text-xs text-white/85">
              <Link href="/products" className="hover:underline">Product Manager</Link>
              <span className="text-[#88a7cb]">/</span>
              <Link href="/products" className="hover:underline">Products</Link>
              <span className="text-[#88a7cb]">/</span>
              <span className="font-medium text-white">Add Product</span>
            </div>
            <h1 className="text-base font-medium text-white tracking-tight">Add New Product</h1>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/products"
            className="rounded-[3px] border border-[#cbd5e1] bg-white px-3.5 py-1.5 text-xs font-medium text-[#0f172a] hover:bg-[#f1f5f9] transition-colors cursor-pointer"
          >
            Cancel
          </Link>
          <button
            type="submit"
            form="add-product-form"
            disabled={savingProduct}
            className="flex items-center gap-1.5 rounded-[3px] border border-[#14532d] bg-[#15803d] px-4 py-1.5 text-xs font-medium text-white shadow-xs hover:bg-[#166534] disabled:opacity-50 transition-colors cursor-pointer"
          >
            {savingProduct ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Check className="h-3.5 w-3.5" />
            )}
            <span>{savingProduct ? "Saving Product..." : "Save Product"}</span>
          </button>
        </div>
      </div>

      {/* Main Form Body */}
      <div className="w-full px-4 sm:px-6 py-6">
        <form
          id="add-product-form"
          onSubmit={handleSubmitProduct}
          className="rounded-[3px] border border-[#cbd5e1] bg-white shadow-xs overflow-hidden"
        >
          <div className="flex items-center justify-between border-b border-[#cbd5e1] bg-[#83c7ed] text-[#0f172a] px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-[3px] bg-white/85 text-[#0e6b4c] border border-[#99d8b5]">
                <Package className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-medium text-[#0f172a]">Product Details</h2>
                <p className="text-xs text-[#475569]">
                  Enter SKU, Name, Category, HSN Code, and Discount eligibility
                </p>
              </div>
            </div>
          </div>

          <div className="p-6 space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* 1. SKU */}
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#991b1b] flex items-center gap-1.5">
                  <Hash className="h-3.5 w-3.5 text-[#5b7798]" />
                  <span>
                    SKU <span className="text-[#8b1e2b]">*</span>
                  </span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. SKU-1001"
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                  className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-2 text-xs text-[#0f172a] font-mono focus:border-[#0284c7] focus:outline-hidden focus:ring-1 focus:ring-[#0284c7]"
                  autoFocus
                  required
                />
              </div>

              {/* 2. Name */}
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#991b1b] flex items-center gap-1.5">
                  <Tag className="h-3.5 w-3.5 text-[#5b7798]" />
                  <span>
                    Name <span className="text-[#8b1e2b]">*</span>
                  </span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. Cotton Kurta Set, Basmati Rice 5kg"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-2 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden focus:ring-1 focus:ring-[#0284c7]"
                  required
                />
              </div>

              {/* 3. Category */}
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#991b1b]">
                  Category <span className="text-[#8b1e2b]">*</span>
                </label>
                <SearchableDropdown
                  allowCustom
                  allowClear
                  options={categoryOptions}
                  value={categoryValue}
                  onChange={(val) => setCategoryValue(val)}
                  placeholder={loadingCategories ? "Loading categories..." : "Select or type category..."}
                  searchPlaceholder="Search or type new category..."
                />
              </div>

              {/* 4. HSN Code */}
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#991b1b] flex items-center gap-1.5">
                  <Barcode className="h-3.5 w-3.5 text-[#5b7798]" />
                  <span>
                    HSN Code <span className="text-[#8b1e2b]">*</span>
                  </span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. 6205, 1006, 3304"
                  value={hsnCode}
                  onChange={(e) => setHsnCode(e.target.value)}
                  className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-2 text-xs text-[#0f172a] font-mono focus:border-[#0284c7] focus:outline-hidden focus:ring-1 focus:ring-[#0284c7]"
                  required
                />
              </div>

              {/* 5. Discountable or Not */}
              <div className="md:col-span-2 space-y-2 pt-1">
                <label className="block text-xs font-medium text-[#991b1b] flex items-center gap-1.5">
                  <Percent className="h-3.5 w-3.5 text-[#5b7798]" />
                  <span>
                    Discountable or Not <span className="text-[#8b1e2b]">*</span>
                  </span>
                </label>
                <div className="inline-flex rounded-[3px] border border-[#cbd5e1] bg-[#f4f5f7] p-1 gap-1">
                  <button
                    type="button"
                    onClick={() => setDiscountable(true)}
                    className={`rounded px-4 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                      discountable
                        ? "border border-[#14532d] bg-[#15803d] text-white shadow-2xs"
                        : "text-[#355170] hover:text-[#0f172a] hover:bg-white"
                    }`}
                  >
                    Yes (Discountable)
                  </button>
                  <button
                    type="button"
                    onClick={() => setDiscountable(false)}
                    className={`rounded px-4 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                      !discountable
                        ? "border border-[#14532d] bg-[#15803d] text-white shadow-2xs"
                        : "text-[#355170] hover:text-[#0f172a] hover:bg-white"
                    }`}
                  >
                    No (Not Discountable)
                  </button>
                </div>
              </div>
            </div>

            <div className="border-t border-[#dbe6f0] pt-4 flex items-center justify-end gap-3">
              <Link
                href="/products"
                className="rounded-[3px] border border-[#cbd5e1] bg-[#f4f5f7] px-4 py-2 text-xs font-medium text-[#334155] hover:bg-[#eef7fc] transition-colors cursor-pointer"
              >
                Back to Products
              </Link>
              <button
                type="submit"
                disabled={savingProduct}
                className="flex items-center gap-1.5 rounded-[3px] border border-[#14532d] bg-[#15803d] px-5 py-2 text-xs font-medium text-white shadow-xs hover:bg-[#166534] disabled:opacity-50 transition-colors cursor-pointer"
              >
                {savingProduct ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Check className="h-3.5 w-3.5" />
                )}
                <span>{savingProduct ? "Saving..." : "Save Product"}</span>
              </button>
            </div>
          </div>
        </form>
      </div>

      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
