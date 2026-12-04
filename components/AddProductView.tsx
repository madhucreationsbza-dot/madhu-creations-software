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
    <div className="flex-1 flex flex-col min-h-0 md:h-[calc(100vh-3rem)] md:overflow-y-auto bg-white font-sans select-none">
      {/* Top Sticky Header Bar */}
      <div className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 bg-white px-4 sm:px-6 py-3.5 shadow-2xs">
        <div className="flex items-center gap-3">
          <Link
            href="/products"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 transition-colors cursor-pointer"
            title="Back to products list"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2 text-xs text-zinc-500">
              <Link href="/products" className="hover:underline">Product Manager</Link>
              <span>/</span>
              <Link href="/products" className="hover:underline">Products</Link>
              <span>/</span>
              <span className="font-semibold text-zinc-800">Add Product</span>
            </div>
            <h1 className="text-base font-bold text-zinc-900 tracking-tight">Add New Product</h1>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <Link
            href="/products"
            className="rounded-lg border border-zinc-200 bg-white px-3.5 py-1.5 text-xs font-medium text-zinc-600 hover:bg-zinc-50 transition-colors cursor-pointer"
          >
            Cancel
          </Link>
          <button
            type="submit"
            form="add-product-form"
            disabled={savingProduct}
            className="flex items-center gap-1.5 rounded-lg bg-[#107548] px-4 py-1.5 text-xs font-medium text-white shadow-xs hover:bg-[#0d603a] disabled:opacity-50 transition-colors cursor-pointer"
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
      <div className="w-full max-w-4xl mx-auto px-6 py-8">
        <form
          id="add-product-form"
          onSubmit={handleSubmitProduct}
          className="rounded-xl border border-zinc-200 bg-white p-6 shadow-2xs space-y-6"
        >
          <div className="flex items-center justify-between border-b border-zinc-100 pb-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200/60">
                <Package className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-zinc-900">Product Details</h2>
                <p className="text-xs text-zinc-500">
                  Enter SKU, Name, Category, HSN Code, and Discount eligibility
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* 1. SKU */}
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-zinc-700 flex items-center gap-1.5">
                <Hash className="h-3.5 w-3.5 text-zinc-400" />
                <span>
                  SKU <span className="text-rose-500">*</span>
                </span>
              </label>
              <input
                type="text"
                placeholder="e.g. SKU-1001"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-900 font-mono focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                autoFocus
                required
              />
            </div>

            {/* 2. Name */}
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-zinc-700 flex items-center gap-1.5">
                <Tag className="h-3.5 w-3.5 text-zinc-400" />
                <span>
                  Name <span className="text-rose-500">*</span>
                </span>
              </label>
              <input
                type="text"
                placeholder="e.g. Cotton Kurta Set, Basmati Rice 5kg"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                required
              />
            </div>

            {/* 3. Category */}
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-zinc-700">
                Category <span className="text-rose-500">*</span>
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
              <label className="block text-xs font-medium text-zinc-700 flex items-center gap-1.5">
                <Barcode className="h-3.5 w-3.5 text-zinc-400" />
                <span>
                  HSN Code <span className="text-rose-500">*</span>
                </span>
              </label>
              <input
                type="text"
                placeholder="e.g. 6205, 1006, 3304"
                value={hsnCode}
                onChange={(e) => setHsnCode(e.target.value)}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-900 font-mono focus:border-emerald-500 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                required
              />
            </div>

            {/* 5. Discountable or Not */}
            <div className="md:col-span-2 space-y-2 pt-1">
              <label className="block text-xs font-medium text-zinc-700 flex items-center gap-1.5">
                <Percent className="h-3.5 w-3.5 text-zinc-400" />
                <span>
                  Discountable or Not <span className="text-rose-500">*</span>
                </span>
              </label>
              <div className="inline-flex rounded-lg border border-zinc-200 bg-zinc-50 p-1 gap-1">
                <button
                  type="button"
                  onClick={() => setDiscountable(true)}
                  className={`rounded-md px-4 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                    discountable
                      ? "bg-[#107548] text-white shadow-2xs"
                      : "text-zinc-600 hover:text-zinc-900 hover:bg-white"
                  }`}
                >
                  Yes (Discountable)
                </button>
                <button
                  type="button"
                  onClick={() => setDiscountable(false)}
                  className={`rounded-md px-4 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                    !discountable
                      ? "bg-zinc-800 text-white shadow-2xs"
                      : "text-zinc-600 hover:text-zinc-900 hover:bg-white"
                  }`}
                >
                  No (Not Discountable)
                </button>
              </div>
            </div>
          </div>

          <div className="border-t border-zinc-100 pt-4 flex items-center justify-end gap-3">
            <Link
              href="/products"
              className="rounded-lg border border-zinc-200 bg-white px-4 py-2 text-xs font-medium text-zinc-600 hover:bg-zinc-50 transition-colors cursor-pointer"
            >
              Back to Products
            </Link>
            <button
              type="submit"
              disabled={savingProduct}
              className="flex items-center gap-1.5 rounded-lg bg-[#107548] px-5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#0d603a] disabled:opacity-50 transition-colors cursor-pointer"
            >
              {savingProduct ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )}
              <span>{savingProduct ? "Saving..." : "Save Product"}</span>
            </button>
          </div>
        </form>
      </div>

      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
