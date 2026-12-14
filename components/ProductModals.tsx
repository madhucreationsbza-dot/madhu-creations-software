"use client";

import { useEffect, useState } from "react";
import { addDoc, collection, doc, getDocs, updateDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import type { ProductItem } from "./ProductsView";
import SearchableDropdown from "./SearchableDropdown";
import {
  Barcode,
  Check,
  Edit3,
  Eye,
  Hash,
  Percent,
  RefreshCw,
  Tag,
  X,
} from "lucide-react";

interface ViewProductModalProps {
  product: ProductItem | null;
  canEdit?: boolean;
  onClose: () => void;
  onEdit: (product: ProductItem) => void;
}

export function ViewProductModal({
  product,
  canEdit = true,
  onClose,
  onEdit,
}: ViewProductModalProps) {
  if (!product) return null;

  const displayName = product.name || product.title;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#10243d]/45 backdrop-blur-xs p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-[3px] border border-[#cbd5e1] bg-white shadow-2xl overflow-hidden flex flex-col text-[#0f172a]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#96410f] bg-[#b85418] text-white px-5 py-3.5 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[3px] bg-white text-[#b85418] border border-[#cbd5e1]">
              <Eye className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-medium text-white truncate">{displayName}</h3>
              <p className="text-[11px] text-white/85 mt-0.5 font-mono">
                SKU: {product.sku || "—"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1.5 text-white/85 hover:bg-white/15 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="rounded-[3px] border border-[#99d8b5] bg-[#ddf7ec] p-3.5">
            <div className="text-[10px] font-medium uppercase text-[#0e6b4c] flex items-center gap-1">
              <Hash className="h-3 w-3" />
              <span>SKU</span>
            </div>
            <div className="mt-1 font-mono font-medium text-[#0e6b4c]">
              {product.sku || "—"}
            </div>
          </div>

          <div className="rounded-[3px] border border-[#cbd5e1] bg-[#eef7fc] p-3.5">
            <div className="text-[10px] font-medium uppercase text-[#b85418]">Name</div>
            <div className="mt-1 font-medium text-[#0f172a]">{displayName}</div>
          </div>

          <div className="rounded-[3px] border border-[#c7cbe8] bg-[#e6e8fa] p-3.5">
            <div className="text-[10px] font-medium uppercase text-[#312e81] flex items-center gap-1">
              <Tag className="h-3 w-3" />
              <span>Category</span>
            </div>
            <div className="mt-1 font-medium text-[#0f172a]">
              {product.categoryName || "General"}
            </div>
          </div>

          <div className="rounded-[3px] border border-[#e7ce7e] bg-[#fcf3cf] p-3.5">
            <div className="text-[10px] font-medium uppercase text-[#78350f] flex items-center gap-1">
              <Barcode className="h-3 w-3" />
              <span>HSN Code</span>
            </div>
            <div className="mt-1 font-mono font-medium text-[#0f172a]">
              {product.hsnCode || "—"}
            </div>
          </div>

          <div className="sm:col-span-2 rounded-[3px] border border-[#cbd5e1] bg-[#f4f5f7] p-3.5 flex items-center justify-between">
            <div className="text-[10px] font-medium uppercase text-[#475569] flex items-center gap-1">
              <Percent className="h-3 w-3" />
              <span>Discountable or Not</span>
            </div>
            <span
              className={`inline-flex items-center rounded px-2.5 py-0.5 text-[11px] font-medium ${
                product.discountable
                  ? "bg-[#ddf7ec] text-[#0e6b4c] border border-[#99d8b5]"
                  : "bg-[#eef3f8] text-[#355170] border border-[#c4d4e4]"
              }`}
            >
              {product.discountable ? "Yes (Discountable)" : "No (Not Discountable)"}
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className="border-t border-[#cbd5e1] bg-[#f4f5f7] px-6 py-3.5 flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="rounded-[3px] border border-[#cbd5e1] bg-white px-4 py-1.5 text-xs font-medium text-[#334155] hover:bg-[#eef7fc] cursor-pointer"
          >
            Close
          </button>
          {canEdit && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onEdit(product);
              }}
              className="flex items-center gap-1.5 rounded-[3px] border border-[#14532d] bg-[#15803d] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#166534] cursor-pointer shadow-xs"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>Edit Product</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

interface EditProductModalProps {
  product: ProductItem | null;
  onClose: () => void;
  onUpdated: (updated: ProductItem) => void;
  onError: (msg: string) => void;
}

export function EditProductModal({
  product,
  onClose,
  onUpdated,
  onError,
}: EditProductModalProps) {
  if (!product) return null;
  return (
    <EditProductModalInner
      key={product.id}
      product={product}
      onClose={onClose}
      onUpdated={onUpdated}
      onError={onError}
    />
  );
}

function EditProductModalInner({
  product,
  onClose,
  onUpdated,
  onError,
}: {
  product: ProductItem;
  onClose: () => void;
  onUpdated: (updated: ProductItem) => void;
  onError: (msg: string) => void;
}) {
  const [categories, setCategories] = useState<Array<{ id: string; name: string }>>([]);

  const [sku, setSku] = useState(product.sku || "");
  const [name, setName] = useState(product.name || product.title || "");
  const [categoryValue, setCategoryValue] = useState(
    product.categoryId || product.categoryName || ""
  );
  const [hsnCode, setHsnCode] = useState(product.hsnCode || "");
  const [discountable, setDiscountable] = useState<boolean>(Boolean(product.discountable));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function loadCategories() {
      try {
        const catSnap = await getDocs(collection(db, "categories"));
        const catList: Array<{ id: string; name: string }> = [];
        catSnap.forEach((d) => {
          catList.push({ id: d.id, name: d.data().name || "General" });
        });
        catList.sort((a, b) => a.name.localeCompare(b.name));
        if (!cancelled) {
          setCategories(catList);
        }
      } catch {
        // Ignore fetch failures
      }
    }
    loadCategories();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();

    const trimmedSku = sku.trim();
    const trimmedName = name.trim();
    const trimmedCategory = categoryValue.trim();
    const trimmedHsn = hsnCode.trim();

    if (!trimmedSku) {
      onError("SKU is required.");
      return;
    }
    if (!trimmedName) {
      onError("Product name is required.");
      return;
    }
    if (!trimmedCategory) {
      onError("Category is required.");
      return;
    }
    if (!trimmedHsn) {
      onError("HSN Code is required.");
      return;
    }

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();

      let matchedCategory = categories.find(
        (c) =>
          c.id === trimmedCategory ||
          c.name.toLowerCase() === trimmedCategory.toLowerCase()
      );

      if (!matchedCategory) {
        const createdCat = await addDoc(collection(db, "categories"), {
          name: trimmedCategory,
          status: "Active",
          createdAt: nowIso,
        });
        matchedCategory = { id: createdCat.id, name: trimmedCategory };
      }

      const updatePayload = {
        sku: trimmedSku,
        name: trimmedName,
        title: trimmedName,
        categoryId: matchedCategory.id,
        categoryName: matchedCategory.name,
        hsnCode: trimmedHsn,
        discountable,
        updatedAt: nowIso,
      };

      await updateDoc(doc(db, "products", product.id), updatePayload);

      onUpdated({
        ...product,
        sku: trimmedSku,
        name: trimmedName,
        title: trimmedName,
        categoryId: matchedCategory.id,
        categoryName: matchedCategory.name,
        hsnCode: trimmedHsn,
        discountable,
        updatedAt: nowIso,
      });
      onClose();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to update product");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#10243d]/45 backdrop-blur-xs p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <form
        onSubmit={handleSave}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-[3px] border border-[#cbd5e1] bg-white shadow-2xl overflow-hidden flex flex-col text-[#0f172a]"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#96410f] bg-[#b85418] text-white px-5 py-3.5 shrink-0">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-[3px] bg-white/85 text-[#0e6b4c] border border-[#99d8b5]">
              <Edit3 className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-medium text-white">Edit Product</h3>
              <p className="text-xs text-white/85">
                Update SKU, Name, Category, HSN Code, and Discountable status
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1.5 text-white/85 hover:bg-white/15 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Form Body */}
        <div className="p-6 space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-medium text-[#991b1b] mb-1">
                SKU <span className="text-[#8b1e2b]">*</span>
              </label>
              <input
                type="text"
                required
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-2 text-xs font-mono text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
              />
            </div>

            <div>
              <label className="block font-medium text-[#991b1b] mb-1">
                Name <span className="text-[#8b1e2b]">*</span>
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-2 text-xs text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
              />
            </div>

            <div>
              <label className="block font-medium text-[#991b1b] mb-1">
                Category <span className="text-[#8b1e2b]">*</span>
              </label>
              <SearchableDropdown
                allowCustom
                value={categoryValue}
                onChange={(val) => setCategoryValue(val)}
                placeholder={product.categoryName || "Select or type category..."}
                searchPlaceholder="Search or type category..."
                options={categories.map((cat) => ({ value: cat.id, label: cat.name }))}
              />
            </div>

            <div>
              <label className="block font-medium text-[#991b1b] mb-1">
                HSN Code <span className="text-[#8b1e2b]">*</span>
              </label>
              <input
                type="text"
                required
                value={hsnCode}
                onChange={(e) => setHsnCode(e.target.value)}
                className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-2 text-xs font-mono text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
              />
            </div>
          </div>

          <div>
            <label className="block font-medium text-[#991b1b] mb-1.5">
              Discountable or Not <span className="text-[#8b1e2b]">*</span>
            </label>
            <div className="inline-flex rounded-[3px] border border-[#cbd5e1] bg-[#f4f5f7] p-1 gap-1">
              <button
                type="button"
                onClick={() => setDiscountable(true)}
                className={`rounded px-3.5 py-1.5 text-xs font-medium transition-all cursor-pointer ${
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
                className={`rounded px-3.5 py-1.5 text-xs font-medium transition-all cursor-pointer ${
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

        {/* Footer */}
        <div className="border-t border-[#cbd5e1] bg-[#f4f5f7] px-6 py-3.5 flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="rounded-[3px] border border-[#cbd5e1] bg-white px-4 py-1.5 text-xs font-medium text-[#334155] hover:bg-[#eef7fc] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="flex items-center gap-1.5 rounded-[3px] border border-[#14532d] bg-[#15803d] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#166534] disabled:opacity-50 cursor-pointer shadow-xs"
          >
            {saving ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Check className="h-3.5 w-3.5" />
            )}
            <span>{saving ? "Saving..." : "Save Changes"}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
