"use client";

import { useEffect, useState } from "react";
import { collection, doc, getDocs, updateDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { compressImageTo60KB } from "@/lib/imageCompressor";
import { generate8DigitBarcode } from "./AddProductView";
import type { ProductItem } from "./ProductsView";
import SearchableDropdown from "./SearchableDropdown";
import {
  Boxes,
  Check,
  Edit3,
  Eye,
  Image as ImageIcon,
  RefreshCw,
  Sliders,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  X,
} from "lucide-react";

interface ViewProductModalProps {
  product: ProductItem | null;
  canEdit?: boolean;
  onClose: () => void;
  onEdit: (product: ProductItem) => void;
}

export function ViewProductModal({ product, canEdit = true, onClose, onEdit }: ViewProductModalProps) {
  if (!product) return null;

  const images = product.media || [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[90vh] rounded-2xl border border-zinc-200 bg-white shadow-2xl overflow-hidden flex flex-col text-zinc-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-200 bg-zinc-50 px-6 py-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200/60">
              <Eye className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-zinc-900 truncate">{product.title}</h3>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-500 mt-0.5 font-mono">
                {product.shortcode && <span>Code: {product.shortcode}</span>}
                {product.barcode && <span>• BC: {product.barcode}</span>}
                {product.sku && <span>• SKU: {product.sku}</span>}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-200 hover:text-zinc-700 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
          {/* Media Gallery */}
          {images.length > 0 && (
            <div className="flex flex-wrap gap-3">
              {images.map((img, idx) => (
                <div
                  key={`${img.url}-${idx}`}
                  className="h-24 w-24 rounded-xl border border-zinc-200 overflow-hidden bg-zinc-50"
                >
                  <img src={img.url} alt={product.title} className="h-full w-full object-cover" />
                </div>
              ))}
            </div>
          )}

          {/* Core Summary Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3">
              <div className="text-[10px] font-semibold uppercase text-zinc-400">Category &amp; Brand</div>
              <div className="mt-1 font-semibold text-zinc-900 flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1">
                  <Tag className="h-3 w-3 text-zinc-400" />
                  <span>{product.categoryName || "General"}</span>
                </span>
                {product.brandName && (
                  <span className="rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.2 text-[10px] font-semibold text-[#107548]">
                    {product.brandName}
                  </span>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3">
              <div className="text-[10px] font-semibold uppercase text-zinc-400">Sale / List Price</div>
              <div className="mt-1 font-mono font-bold text-emerald-700">
                ₹{(product.salePrice ?? 0).toFixed(2)}
                {product.listPrice && product.listPrice > (product.salePrice ?? 0) && (
                  <span className="ml-1.5 text-[10px] text-zinc-400 line-through font-normal">
                    ₹{product.listPrice.toFixed(2)}
                  </span>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3">
              <div className="text-[10px] font-semibold uppercase text-zinc-400">Total Stock</div>
              <div
                className={`mt-1 font-mono font-bold ${
                  (product.totalStock ?? 0) > 0 ? "text-zinc-900" : "text-rose-600"
                }`}
              >
                {product.totalStock ?? 0} units
              </div>
            </div>

            <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3">
              <div className="text-[10px] font-semibold uppercase text-zinc-400">Tax & Status</div>
              <div className="mt-1 font-mono text-zinc-800">
                {product.gstRate ?? 0}% ({product.taxType || "inclusive"}) •{" "}
                <span className="font-semibold text-emerald-700">{product.status || "Active"}</span>
              </div>
            </div>
          </div>

          {product.description && (
            <div className="rounded-xl border border-zinc-200 bg-white p-3.5">
              <div className="text-[10px] font-semibold uppercase text-zinc-400 mb-1">Description</div>
              <p className="text-zinc-700 leading-relaxed">{product.description}</p>
            </div>
          )}

          {/* Variants Table */}
          {product.hasVariants && product.variants && product.variants.length > 0 && (
            <div className="rounded-xl border border-zinc-200 overflow-hidden">
              <div className="bg-zinc-50 border-b border-zinc-200 px-4 py-2.5 flex items-center justify-between">
                <span className="font-bold text-zinc-800 flex items-center gap-1.5">
                  <Sliders className="h-3.5 w-3.5 text-indigo-600" />
                  Product Variants ({product.variants.length})
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-zinc-50/80 border-b border-zinc-200 text-[10px] uppercase text-zinc-500">
                    <tr>
                      <th className="px-3 py-2">Variant</th>
                      <th className="px-3 py-2">Barcode</th>
                      <th className="px-3 py-2">Shortcode</th>
                      <th className="px-3 py-2 text-right">MRP</th>
                      <th className="px-3 py-2 text-right">Sale Price</th>
                      <th className="px-3 py-2 text-right">Stock</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 font-mono text-[11px]">
                    {product.variants.map((v) => (
                      <tr key={v.id}>
                        <td className="px-3 py-2 font-sans font-semibold text-zinc-900">{v.name}</td>
                        <td className="px-3 py-2 text-emerald-700">{v.barcode || "—"}</td>
                        <td className="px-3 py-2 text-zinc-600">{v.shortcode || "—"}</td>
                        <td className="px-3 py-2 text-right">₹{(v.listPrice ?? 0).toFixed(2)}</td>
                        <td className="px-3 py-2 text-right font-semibold text-emerald-700">
                          ₹{(v.salePrice ?? 0).toFixed(2)}
                        </td>
                        <td className="px-3 py-2 text-right">{v.totalStock ?? 0}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Simple Product Location Breakdown */}
          {!product.hasVariants && product.inventory && product.inventory.length > 0 && (
            <div className="rounded-xl border border-zinc-200 overflow-hidden">
              <div className="bg-zinc-50 border-b border-zinc-200 px-4 py-2 font-bold text-zinc-800 flex items-center gap-1.5">
                <Boxes className="h-3.5 w-3.5 text-emerald-600" />
                <span>Location Stock Allocation</span>
              </div>
              <div className="divide-y divide-zinc-100">
                {product.inventory.map((loc) => (
                  <div key={loc.locationId} className="px-4 py-2 flex items-center justify-between">
                    <span className="font-medium text-zinc-800">
                      {loc.locationName}{" "}
                      <span className="text-[10px] uppercase text-zinc-400">({loc.type})</span>
                    </span>
                    <span className="font-mono font-semibold text-zinc-900">{loc.quantity} units</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-zinc-200 bg-zinc-50 px-6 py-3.5 flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-zinc-200 bg-white px-4 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 cursor-pointer"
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
              className="flex items-center gap-1.5 rounded-lg bg-[#107548] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0d603a] cursor-pointer shadow-xs"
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

interface EditableVariant {
  id: string;
  name: string;
  color?: string;
  size?: string;
  barcode: string;
  shortcode: string;
  listPrice: string;
  salePrice: string;
  gstRate: string;
  taxType: string;
  totalStock: string;
}

export function EditProductModal({ product, onClose, onUpdated, onError }: EditProductModalProps) {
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
  const [brands, setBrands] = useState<Array<{ id: string; name: string }>>([]);

  const [title, setTitle] = useState(product.title || "");
  const [description, setDescription] = useState(product.description || "");
  const [categoryId, setCategoryId] = useState(product.categoryId || "");
  const [categoryName, setCategoryName] = useState(product.categoryName || "General");
  const [brandId, setBrandId] = useState(product.brandId || "");
  const [brandName, setBrandName] = useState(product.brandName || "");
  const [shortcode, setShortcode] = useState(product.shortcode || "");
  const [barcode, setBarcode] = useState(product.barcode || "");
  const [sku, setSku] = useState(product.sku || "");
  const [status, setStatus] = useState(product.status || "Active");

  const [listPrice, setListPrice] = useState(String(product.listPrice ?? 0));
  const [salePrice, setSalePrice] = useState(String(product.salePrice ?? 0));
  const [gstRate, setGstRate] = useState(String(product.gstRate ?? 18));
  const [taxType, setTaxType] = useState(product.taxType || "inclusive");
  const [totalStock, setTotalStock] = useState(String(product.totalStock ?? 0));

  const [variants, setVariants] = useState<EditableVariant[]>(() =>
    product.hasVariants && product.variants
      ? product.variants.map((v) => ({
          id: v.id,
          name: v.name,
          color: v.color,
          size: v.size,
          barcode: v.barcode || "",
          shortcode: v.shortcode || "",
          listPrice: String(v.listPrice ?? 0),
          salePrice: String(v.salePrice ?? 0),
          gstRate: String(v.gstRate ?? product.gstRate ?? 18),
          taxType: v.taxType || product.taxType || "inclusive",
          totalStock: String(v.totalStock ?? 0),
        }))
      : []
  );
  const [existingMedia, setExistingMedia] = useState<Array<{ url: string; sizeKB?: number }>>(
    () => product.media || []
  );
  const [newImages, setNewImages] = useState<Array<{ file: File; previewUrl: string; name: string }>>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function loadMeta() {
      try {
        const [catSnap, brandSnap] = await Promise.all([
          getDocs(collection(db, "categories")),
          getDocs(collection(db, "brands")),
        ]);
        const catList: Array<{ id: string; name: string }> = [];
        catSnap.forEach((d) => {
          catList.push({ id: d.id, name: d.data().name || "General" });
        });
        const brandList: Array<{ id: string; name: string }> = [];
        brandSnap.forEach((d) => {
          brandList.push({ id: d.id, name: d.data().name || "" });
        });
        if (!cancelled) {
          setCategories(catList);
          setBrands(brandList);
        }
      } catch {
        // Ignore fetch failures
      }
    }
    loadMeta();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const added = Array.from(files).map((file) => ({
      file,
      previewUrl: URL.createObjectURL(file),
      name: file.name,
    }));
    setNewImages((prev) => [...prev, ...added]);
    e.target.value = "";
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      onError("Product title is required.");
      return;
    }

    setSaving(true);
    try {
      const uploadedMedia = [...existingMedia];
      for (const item of newImages) {
        const compressed = await compressImageTo60KB(item.file, 60 * 1024);
        const fd = new FormData();
        fd.append("file", compressed.blob, compressed.fileName);
        fd.append("fileName", compressed.fileName);
        const res = await fetch("/api/upload", { method: "POST", body: fd });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || "Failed to upload product image");
        }
        uploadedMedia.push({ url: data.url, sizeKB: compressed.sizeKB });
        URL.revokeObjectURL(item.previewUrl);
      }

      const matchedCat = categories.find((c) => c.id === categoryId);
      const resolvedCategoryName = matchedCat?.name || categoryName || "General";
      const matchedBrand = brands.find((b) => b.id === brandId);
      const resolvedBrandName = brandId ? matchedBrand?.name || brandName || "" : "";

      const updatePayload: Record<string, unknown> = {
        title: title.trim(),
        description: description.trim(),
        categoryId,
        categoryName: resolvedCategoryName,
        brandId,
        brandName: resolvedBrandName,
        shortcode: shortcode.trim(),
        barcode: barcode.trim(),
        sku: sku.trim(),
        status,
        isActive: status === "Active",
        media: uploadedMedia,
        updatedAt: new Date().toISOString(),
      };

      let finalVariants = product.variants || [];
      let finalTotalStock = parseInt(totalStock, 10) || 0;
      let finalSalePrice = parseFloat(salePrice) || 0;
      let finalListPrice = parseFloat(listPrice) || 0;

      if (product.hasVariants && variants.length > 0) {
        finalVariants = variants.map((v) => ({
          id: v.id,
          name: v.name.trim() || "Variant",
          color: v.color || "",
          size: v.size || "",
          barcode: v.barcode.trim(),
          shortcode: v.shortcode.trim(),
          listPrice: parseFloat(v.listPrice) || 0,
          salePrice: parseFloat(v.salePrice) || 0,
          gstRate: parseFloat(v.gstRate) || 0,
          taxType: v.taxType || "inclusive",
          totalStock: parseInt(v.totalStock, 10) || 0,
        }));
        finalTotalStock = finalVariants.reduce((sum, v) => sum + (v.totalStock || 0), 0);
        finalSalePrice = finalVariants[0]?.salePrice ?? 0;
        finalListPrice = finalVariants[0]?.listPrice ?? 0;

        updatePayload.variants = finalVariants;
        updatePayload.totalStock = finalTotalStock;
        updatePayload.salePrice = finalSalePrice;
        updatePayload.listPrice = finalListPrice;
      } else {
        updatePayload.listPrice = finalListPrice;
        updatePayload.salePrice = finalSalePrice;
        updatePayload.gstRate = parseFloat(gstRate) || 0;
        updatePayload.taxType = taxType;
        updatePayload.totalStock = finalTotalStock;
      }

      await updateDoc(doc(db, "products", product.id), updatePayload);

      onUpdated({
        ...product,
        title: title.trim(),
        description: description.trim(),
        categoryId,
        categoryName: resolvedCategoryName,
        brandId,
        brandName: resolvedBrandName,
        shortcode: shortcode.trim(),
        barcode: barcode.trim(),
        sku: sku.trim(),
        status,
        media: uploadedMedia,
        listPrice: finalListPrice,
        salePrice: finalSalePrice,
        gstRate: parseFloat(gstRate) || 0,
        taxType,
        totalStock: finalTotalStock,
        variants: finalVariants,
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <form
        onSubmit={handleSave}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[90vh] rounded-2xl border border-zinc-200 bg-white shadow-2xl overflow-hidden flex flex-col text-zinc-900"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-200 bg-zinc-50 px-6 py-4 shrink-0">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200/60">
              <Edit3 className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-zinc-900">Edit Product</h3>
              <p className="text-xs text-zinc-500">Update product pricing, stock, images, and metadata</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-200 hover:text-zinc-700 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Form Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold text-zinc-700 mb-1">
                Product Title <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden"
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-zinc-700 mb-1">Category</label>
                <SearchableDropdown
                  value={categoryId}
                  onChange={(id) => {
                    setCategoryId(id);
                    const found = categories.find((c) => c.id === id);
                    if (found) setCategoryName(found.name);
                  }}
                  placeholder={categoryName || "General"}
                  searchPlaceholder="Search categories..."
                  options={[
                    { value: "", label: categoryName || "General" },
                    ...categories.map((cat) => ({ value: cat.id, label: cat.name })),
                  ]}
                />
              </div>

              <div>
                <label className="block font-semibold text-zinc-700 mb-1">Brand</label>
                <SearchableDropdown
                  allowClear
                  value={brandId}
                  onChange={(id) => {
                    setBrandId(id);
                    const found = brands.find((b) => b.id === id);
                    setBrandName(found ? found.name : "");
                  }}
                  placeholder={brandName || "Select Brand..."}
                  searchPlaceholder="Search brands..."
                  options={brands.map((b) => ({ value: b.id, label: b.name }))}
                />
              </div>

              <div>
                <label className="block font-semibold text-zinc-700 mb-1">Status</label>
                <SearchableDropdown
                  value={status}
                  onChange={(val) => setStatus(val)}
                  searchPlaceholder="Search status..."
                  options={[
                    { value: "Active", label: "Active" },
                    { value: "Inactive", label: "Inactive" },
                  ]}
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-zinc-700 mb-1">Barcode</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  className="flex-1 rounded-lg border border-zinc-300 px-3 py-2 text-xs font-mono text-zinc-900 focus:border-emerald-500 focus:outline-hidden"
                />
                <button
                  type="button"
                  onClick={() => setBarcode(generate8DigitBarcode())}
                  className="flex items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-100 px-2.5 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-200 cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Generate</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-zinc-700 mb-1">Shortcode</label>
                <input
                  type="text"
                  value={shortcode}
                  onChange={(e) => setShortcode(e.target.value)}
                  className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-xs font-mono text-zinc-900 focus:border-emerald-500 focus:outline-hidden"
                />
              </div>
              <div>
                <label className="block font-semibold text-zinc-700 mb-1">SKU</label>
                <input
                  type="text"
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                  className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-xs font-mono text-zinc-900 focus:border-emerald-500 focus:outline-hidden"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block font-semibold text-zinc-700 mb-1">Description</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-hidden"
            />
          </div>

          {/* Simple Product Pricing & Stock */}
          {!product.hasVariants ? (
            <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-zinc-700 mb-1">List Price (MRP)</label>
                <input
                  type="number"
                  step="0.01"
                  value={listPrice}
                  onChange={(e) => setListPrice(e.target.value)}
                  className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-zinc-700 mb-1">Sale Price</label>
                <input
                  type="number"
                  step="0.01"
                  value={salePrice}
                  onChange={(e) => setSalePrice(e.target.value)}
                  className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-zinc-700 mb-1">Stock Qty</label>
                <input
                  type="number"
                  value={totalStock}
                  onChange={(e) => setTotalStock(e.target.value)}
                  className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-zinc-700 mb-1">GST %</label>
                <SearchableDropdown
                  size="sm"
                  value={gstRate}
                  onChange={(val) => setGstRate(val)}
                  searchPlaceholder="Search GST rate..."
                  options={["0", "3", "5", "12", "18", "28"].map((g) => ({
                    value: g,
                    label: `${g}% GST`,
                  }))}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-zinc-700 mb-1">Tax Type</label>
                <SearchableDropdown
                  size="sm"
                  value={taxType}
                  onChange={(val) => setTaxType(val)}
                  searchPlaceholder="Search tax type..."
                  options={[
                    { value: "inclusive", label: "Inclusive" },
                    { value: "exclusive", label: "Exclusive" },
                  ]}
                />
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-zinc-200 overflow-hidden">
              <div className="bg-zinc-50 border-b border-zinc-200 px-4 py-2.5 font-bold text-zinc-800 flex items-center gap-1.5">
                <Sliders className="h-3.5 w-3.5 text-indigo-600" />
                <span>Variant Pricing & Stock ({variants.length})</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-zinc-50 border-b border-zinc-200 text-[10px] uppercase text-zinc-500">
                    <tr>
                      <th className="px-3 py-2">Variant</th>
                      <th className="px-3 py-2">Barcode</th>
                      <th className="px-3 py-2">Shortcode</th>
                      <th className="px-3 py-2">MRP</th>
                      <th className="px-3 py-2">Sale Price</th>
                      <th className="px-3 py-2">Stock</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {variants.map((v, idx) => (
                      <tr key={v.id}>
                        <td className="px-3 py-2 font-semibold text-zinc-800">{v.name}</td>
                        <td className="px-3 py-2">
                          <input
                            type="text"
                            value={v.barcode}
                            onChange={(e) =>
                              setVariants((prev) =>
                                prev.map((row, i) => (i === idx ? { ...row, barcode: e.target.value } : row))
                              )
                            }
                            className="w-28 rounded border border-zinc-300 px-2 py-1 font-mono text-[11px]"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="text"
                            value={v.shortcode}
                            onChange={(e) =>
                              setVariants((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, shortcode: e.target.value } : row
                                )
                              )
                            }
                            className="w-24 rounded border border-zinc-300 px-2 py-1 font-mono text-[11px]"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="number"
                            step="0.01"
                            value={v.listPrice}
                            onChange={(e) =>
                              setVariants((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, listPrice: e.target.value } : row
                                )
                              )
                            }
                            className="w-20 rounded border border-zinc-300 px-2 py-1 font-mono text-[11px]"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="number"
                            step="0.01"
                            value={v.salePrice}
                            onChange={(e) =>
                              setVariants((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, salePrice: e.target.value } : row
                                )
                              )
                            }
                            className="w-20 rounded border border-zinc-300 px-2 py-1 font-mono text-[11px]"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="number"
                            value={v.totalStock}
                            onChange={(e) =>
                              setVariants((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, totalStock: e.target.value } : row
                                )
                              )
                            }
                            className="w-20 rounded border border-zinc-300 px-2 py-1 font-mono text-[11px]"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Product Images */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="font-semibold text-zinc-700 flex items-center gap-1.5">
                <ImageIcon className="h-3.5 w-3.5 text-zinc-500" />
                <span>Product Images</span>
              </label>
              <label className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-700 cursor-pointer">
                <Upload className="h-3.5 w-3.5 text-emerald-600" />
                <span>Add Image</span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handleFileSelect}
                  className="hidden"
                />
              </label>
            </div>

            {(existingMedia.length > 0 || newImages.length > 0) && (
              <div className="flex flex-wrap gap-3">
                {existingMedia.map((img, idx) => (
                  <div
                    key={`${img.url}-${idx}`}
                    className="relative h-20 w-20 rounded-lg border border-zinc-200 overflow-hidden bg-zinc-50"
                  >
                    <img src={img.url} alt="Product" className="h-full w-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setExistingMedia((prev) => prev.filter((_, i) => i !== idx))}
                      className="absolute top-1 right-1 h-5 w-5 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-rose-600 cursor-pointer"
                      title="Remove image"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}

                {newImages.map((img, idx) => (
                  <div
                    key={`${img.name}-${idx}`}
                    className="relative h-20 w-20 rounded-lg border border-emerald-300 overflow-hidden bg-emerald-50"
                  >
                    <img src={img.previewUrl} alt={img.name} className="h-full w-full object-cover" />
                    <button
                      type="button"
                      onClick={() => {
                        URL.revokeObjectURL(img.previewUrl);
                        setNewImages((prev) => prev.filter((_, i) => i !== idx));
                      }}
                      className="absolute top-1 right-1 h-5 w-5 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-rose-600 cursor-pointer"
                      title="Remove new image"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="border-t border-zinc-200 bg-zinc-50 px-6 py-3.5 flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-zinc-200 bg-white px-4 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="flex items-center gap-1.5 rounded-lg bg-[#107548] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0d603a] disabled:opacity-50 cursor-pointer shadow-xs"
          >
            {saving ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            <span>{saving ? "Saving..." : "Save Changes"}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
