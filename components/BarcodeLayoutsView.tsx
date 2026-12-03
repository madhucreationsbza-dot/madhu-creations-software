"use client";

import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  updateDoc,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/components/AuthContext";
import Toast, { type ToastMessage } from "@/components/Toast";
import SearchableDropdown from "@/components/SearchableDropdown";
import { encodeBarcode, type BarcodeSymbology } from "@/lib/barcodeEncoder";
import {
  DEFAULT_BARCODE_LAYOUT,
  mapBarcodeLayoutDoc,
  type BarcodeLayoutConfig,
} from "@/lib/barcodeLayouts";
import { DEFAULT_STORE_SETTINGS, getStoreSettings } from "@/lib/storeSettings";
import {
  ArrowLeft,
  Check,
  Edit3,
  LayoutTemplate,
  Plus,
  RefreshCw,
  Star,
  Trash2,
} from "lucide-react";

type LayoutToggleField =
  | "showBusinessName"
  | "showProductName"
  | "showShortCode"
  | "showBrand"
  | "showSize"
  | "showColor"
  | "showDesign"
  | "showCategory"
  | "showMrp"
  | "showDiscount"
  | "showSalePrice"
  | "showBarcodeDigits";

const LAYOUT_FIELD_OPTIONS: Array<{
  key: LayoutToggleField;
  label: string;
  sample: string;
}> = [
  { key: "showBusinessName", label: "Business Name", sample: "MADHU CREATIONS" },
  { key: "showProductName", label: "Product Name", sample: "Cotton Kurti" },
  { key: "showShortCode", label: "Short Code", sample: "SC:1101BG" },
  { key: "showBrand", label: "Brand", sample: "Madhu" },
  { key: "showSize", label: "Size", sample: "M" },
  { key: "showColor", label: "Color", sample: "Black" },
  { key: "showDesign", label: "Design", sample: "Floral" },
  { key: "showCategory", label: "Category", sample: "Apparel" },
  { key: "showMrp", label: "List Price (MRP)", sample: "MRP ₹599" },
  { key: "showDiscount", label: "Discount (₹)", sample: "Save ₹100" },
  { key: "showSalePrice", label: "Sale Price", sample: "₹499.00" },
  { key: "showBarcodeDigits", label: "Barcode Digits", sample: "89012373" },
];

interface LayoutFormState {
  name: string;
  showBusinessName: boolean;
  showProductName: boolean;
  showShortCode: boolean;
  showBrand: boolean;
  showSize: boolean;
  showColor: boolean;
  showDesign: boolean;
  showCategory: boolean;
  showMrp: boolean;
  showDiscount: boolean;
  showSalePrice: boolean;
  showBarcodeDigits: boolean;
  symbology: BarcodeSymbology;
  stickerWidthMm: number;
  stickerHeightMm: number;
  barcodeHeightPx: number;
  isDefault: boolean;
}

function getInitialFormState(): LayoutFormState {
  return {
    name: "",
    showBusinessName: DEFAULT_BARCODE_LAYOUT.showBusinessName,
    showProductName: DEFAULT_BARCODE_LAYOUT.showProductName,
    showShortCode: DEFAULT_BARCODE_LAYOUT.showShortCode,
    showBrand: DEFAULT_BARCODE_LAYOUT.showBrand,
    showSize: DEFAULT_BARCODE_LAYOUT.showSize,
    showColor: DEFAULT_BARCODE_LAYOUT.showColor,
    showDesign: DEFAULT_BARCODE_LAYOUT.showDesign,
    showCategory: DEFAULT_BARCODE_LAYOUT.showCategory,
    showMrp: DEFAULT_BARCODE_LAYOUT.showMrp,
    showDiscount: DEFAULT_BARCODE_LAYOUT.showDiscount,
    showSalePrice: DEFAULT_BARCODE_LAYOUT.showSalePrice,
    showBarcodeDigits: DEFAULT_BARCODE_LAYOUT.showBarcodeDigits,
    symbology: DEFAULT_BARCODE_LAYOUT.symbology,
    stickerWidthMm: DEFAULT_BARCODE_LAYOUT.stickerWidthMm,
    stickerHeightMm: DEFAULT_BARCODE_LAYOUT.stickerHeightMm,
    barcodeHeightPx: DEFAULT_BARCODE_LAYOUT.barcodeHeightPx,
    isDefault: false,
  };
}

export default function BarcodeLayoutsView() {
  const { canEdit } = useAuth();
  const isEditable = canEdit("/products/barcode");

  const [layouts, setLayouts] = useState<BarcodeLayoutConfig[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<LayoutFormState>(() => getInitialFormState());
  const [businessName, setBusinessName] = useState(
    DEFAULT_STORE_SETTINGS.profile.businessName
  );
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const loadLayouts = async () => {
    setLoading(true);
    try {
      let snap;
      try {
        snap = await getDocs(
          query(collection(db, "barcode_layouts"), orderBy("createdAt", "desc"))
        );
      } catch {
        snap = await getDocs(collection(db, "barcode_layouts"));
      }
      const list = snap.docs.map((d) => mapBarcodeLayoutDoc(d.id, d.data()));
      setLayouts(list);
    } catch (err) {
      console.error("Error loading barcode layouts:", err);
      setToast({ type: "error", message: "Failed to load barcode layouts." });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    const settings = getStoreSettings();
    if (settings.profile.businessName?.trim()) {
      queueMicrotask(() => setBusinessName(settings.profile.businessName.trim()));
    }

    async function init() {
      try {
        let snap;
        try {
          snap = await getDocs(
            query(collection(db, "barcode_layouts"), orderBy("createdAt", "desc"))
          );
        } catch {
          snap = await getDocs(collection(db, "barcode_layouts"));
        }
        if (!cancelled) {
          setLayouts(snap.docs.map((d) => mapBarcodeLayoutDoc(d.id, d.data())));
        }
      } catch (err) {
        if (!cancelled) {
          console.error("Failed loading layouts:", err);
          setToast({ type: "error", message: "Failed to load barcode layouts." });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void init();
    return () => {
      cancelled = true;
    };
  }, []);

  const previewEncoded = useMemo(
    () => encodeBarcode("89012373", form.symbology),
    [form.symbology]
  );

  const handleToggle = (key: LayoutToggleField) => {
    setForm((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const resetForm = () => {
    setEditingId(null);
    setForm(getInitialFormState());
  };

  const handleEditLayout = (layout: BarcodeLayoutConfig) => {
    setEditingId(layout.id);
    setForm({
      name: layout.name,
      showBusinessName: layout.showBusinessName,
      showProductName: layout.showProductName,
      showShortCode: layout.showShortCode,
      showBrand: layout.showBrand,
      showSize: layout.showSize,
      showColor: layout.showColor,
      showDesign: layout.showDesign,
      showCategory: layout.showCategory,
      showMrp: layout.showMrp,
      showDiscount: layout.showDiscount,
      showSalePrice: layout.showSalePrice,
      showBarcodeDigits: layout.showBarcodeDigits,
      symbology: layout.symbology,
      stickerWidthMm: layout.stickerWidthMm,
      stickerHeightMm: layout.stickerHeightMm,
      barcodeHeightPx: layout.barcodeHeightPx,
      isDefault: Boolean(layout.isDefault),
    });
  };

  const handleSaveLayout = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = form.name.trim();
    if (!trimmedName) {
      setToast({ type: "error", message: "Please enter a Layout Name." });
      return;
    }

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();

      // Clear previous default if this layout is marked default
      if (form.isDefault) {
        await Promise.all(
          layouts
            .filter((l) => l.isDefault && l.id !== editingId)
            .map((l) =>
              updateDoc(doc(db, "barcode_layouts", l.id), { isDefault: false })
            )
        );
      }

      const payload = {
        name: trimmedName,
        showBusinessName: form.showBusinessName,
        showProductName: form.showProductName,
        showShortCode: form.showShortCode,
        showBrand: form.showBrand,
        showSize: form.showSize,
        showColor: form.showColor,
        showDesign: form.showDesign,
        showCategory: form.showCategory,
        showMrp: form.showMrp,
        showDiscount: form.showDiscount,
        showSalePrice: form.showSalePrice,
        showBarcodeDigits: form.showBarcodeDigits,
        symbology: form.symbology,
        stickerWidthMm: Math.max(20, Math.min(120, Number(form.stickerWidthMm) || 50)),
        stickerHeightMm: Math.max(15, Math.min(100, Number(form.stickerHeightMm) || 25)),
        barcodeHeightPx: Math.max(20, Math.min(80, Number(form.barcodeHeightPx) || 40)),
        isDefault: form.isDefault,
        updatedAt: nowIso,
      };

      if (editingId) {
        await updateDoc(doc(db, "barcode_layouts", editingId), payload);
        setToast({ type: "success", message: `Layout "${trimmedName}" updated!` });
      } else {
        await addDoc(collection(db, "barcode_layouts"), {
          ...payload,
          createdAt: nowIso,
        });
        setToast({ type: "success", message: `Layout "${trimmedName}" saved!` });
      }

      resetForm();
      await loadLayouts();
    } catch (err) {
      console.error("Failed to save layout:", err);
      setToast({
        type: "error",
        message: err instanceof Error ? err.message : "Failed to save barcode layout.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteLayout = async (layout: BarcodeLayoutConfig) => {
    if (!confirm(`Delete barcode layout "${layout.name}"?`)) return;
    try {
      await deleteDoc(doc(db, "barcode_layouts", layout.id));
      setLayouts((prev) => prev.filter((l) => l.id !== layout.id));
      if (editingId === layout.id) resetForm();
      setToast({ type: "success", message: `Deleted layout "${layout.name}".` });
    } catch (err) {
      console.error("Delete layout failed:", err);
      setToast({ type: "error", message: "Failed to delete layout." });
    }
  };

  const handleSetDefault = async (layout: BarcodeLayoutConfig) => {
    try {
      await Promise.all(
        layouts.map((l) =>
          updateDoc(doc(db, "barcode_layouts", l.id), {
            isDefault: l.id === layout.id,
          })
        )
      );
      setLayouts((prev) =>
        prev.map((l) => ({ ...l, isDefault: l.id === layout.id }))
      );
      setToast({ type: "success", message: `"${layout.name}" set as default sticker layout.` });
    } catch {
      setToast({ type: "error", message: "Failed to set default layout." });
    }
  };

  const previewSubParts = [
    form.showBrand ? "Madhu" : "",
    form.showSize ? "Sz:M" : "",
    form.showColor ? "Black" : "",
    form.showDesign ? "Floral" : "",
    form.showCategory ? "Apparel" : "",
  ].filter(Boolean);

  return (
    <div className="flex-1 flex flex-col h-full overflow-y-auto bg-zinc-50/40 font-sans select-none">
      <Toast toast={toast} onClose={() => setToast(null)} />

      {/* Header */}
      <div className="border-b border-zinc-200 bg-white px-6 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            href="/products/barcode"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 transition-colors cursor-pointer"
            title="Back to Barcode Generator"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2 text-xs text-zinc-500">
              <Link href="/products/barcode" className="hover:underline">
                Barcode Generator
              </Link>
              <span className="text-zinc-300">/</span>
              <span className="font-semibold text-zinc-800">Barcode Layouts</span>
            </div>
            <h1 className="text-base font-bold text-zinc-900 tracking-tight">
              Barcode Sticker Layouts
            </h1>
            <p className="text-xs text-zinc-500">
              Create reusable sticker layouts and select which values print on your barcode stickers
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadLayouts()}
          className="flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="p-6 max-w-6xl w-full mx-auto space-y-6">
        {/* Add / Edit Layout Form + Live Preview */}
        {isEditable && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={handleSaveLayout}
              className="lg:col-span-7 rounded-xl border border-zinc-200 bg-white p-5 shadow-2xs space-y-5"
            >
              <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-[#107548] border border-emerald-200">
                    {editingId ? <Edit3 className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-zinc-900">
                      {editingId ? "Edit Barcode Layout" : "Add Barcode Layout"}
                    </h2>
                    <p className="text-[11px] text-zinc-500">
                      Name your layout and choose which fields appear on the sticker
                    </p>
                  </div>
                </div>
                {editingId && (
                  <button
                    type="button"
                    onClick={resetForm}
                    className="rounded-lg border border-zinc-200 px-2.5 py-1 text-xs font-medium text-zinc-600 hover:bg-zinc-50 cursor-pointer"
                  >
                    Cancel Edit
                  </button>
                )}
              </div>

              {/* Layout Name */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-zinc-700">
                  Name of the Layout <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. Standard Garment Sticker, Shortcode + Price Only"
                  value={form.name}
                  onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                  className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-[#107548] focus:outline-hidden focus:ring-1 focus:ring-[#107548]"
                  required
                />
              </div>

              {/* Fields to Print */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-zinc-700">
                  Select Values to Print on Barcode Sticker
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                  {LAYOUT_FIELD_OPTIONS.map((opt) => {
                    const checked = form[opt.key];
                    return (
                      <label
                        key={opt.key}
                        className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 cursor-pointer transition-colors ${
                          checked
                            ? "border-emerald-200 bg-emerald-50/50"
                            : "border-zinc-200 bg-white hover:bg-zinc-50"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => handleToggle(opt.key)}
                          className="mt-0.5 h-3.5 w-3.5 rounded border-zinc-300 text-[#107548] cursor-pointer"
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-zinc-800 truncate">{opt.label}</div>
                          <div className="text-[10px] text-zinc-400 font-mono truncate">
                            {opt.sample}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Dimensions & Barcode Type */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                <div>
                  <label className="block text-[11px] font-semibold text-zinc-700 mb-1">
                    Barcode Type
                  </label>
                  <SearchableDropdown
                    size="sm"
                    value={form.symbology}
                    onChange={(val) =>
                      setForm((p) => ({ ...p, symbology: val as BarcodeSymbology }))
                    }
                    options={[
                      { value: "code128", label: "Code 128" },
                      { value: "code39", label: "Code 39" },
                    ]}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-zinc-700 mb-1">
                    Width (mm)
                  </label>
                  <input
                    type="number"
                    min={20}
                    max={120}
                    value={form.stickerWidthMm}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        stickerWidthMm: parseInt(e.target.value, 10) || 50,
                      }))
                    }
                    className="w-full rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs font-mono text-zinc-900 focus:border-[#107548] focus:outline-hidden"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-zinc-700 mb-1">
                    Height (mm)
                  </label>
                  <input
                    type="number"
                    min={15}
                    max={100}
                    value={form.stickerHeightMm}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        stickerHeightMm: parseInt(e.target.value, 10) || 25,
                      }))
                    }
                    className="w-full rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs font-mono text-zinc-900 focus:border-[#107548] focus:outline-hidden"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-zinc-700 mb-1">
                    Bar Height (px)
                  </label>
                  <input
                    type="number"
                    min={20}
                    max={80}
                    value={form.barcodeHeightPx}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        barcodeHeightPx: parseInt(e.target.value, 10) || 40,
                      }))
                    }
                    className="w-full rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs font-mono text-zinc-900 focus:border-[#107548] focus:outline-hidden"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-zinc-100 pt-4">
                <label className="flex items-center gap-2 text-xs font-medium text-zinc-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.isDefault}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, isDefault: e.target.checked }))
                    }
                    className="h-3.5 w-3.5 rounded border-zinc-300 text-[#107548] cursor-pointer"
                  />
                  <span>Set as default layout for purchases</span>
                </label>

                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#107548] hover:bg-[#0d603a] px-4 py-2 text-xs font-semibold text-white shadow-xs disabled:opacity-50 cursor-pointer"
                >
                  {saving ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Check className="h-3.5 w-3.5" />
                  )}
                  <span>{editingId ? "Update Layout" : "Save Layout"}</span>
                </button>
              </div>
            </form>

            {/* Live Preview Card */}
            <div className="lg:col-span-5 rounded-xl border border-zinc-200 bg-white p-5 shadow-2xs flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between border-b border-zinc-100 pb-3 mb-4">
                  <div>
                    <h3 className="text-xs font-bold text-zinc-900">Layout Sticker Preview</h3>
                    <p className="text-[11px] text-zinc-500">
                      {form.stickerWidthMm} × {form.stickerHeightMm} mm •{" "}
                      {form.symbology.toUpperCase()}
                    </p>
                  </div>
                  <span className="rounded bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-mono font-semibold text-[#107548]">
                    LIVE PREVIEW
                  </span>
                </div>

                <div className="flex items-center justify-center py-8 px-4 bg-zinc-50/70 rounded-xl border border-zinc-200/70">
                  <div className="w-72 rounded-lg bg-white px-5 py-4 flex flex-col items-center justify-center text-center shadow-sm border border-dashed border-zinc-300">
                    {form.showBusinessName && (
                      <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#107548] truncate max-w-full">
                        {businessName}
                      </div>
                    )}
                    {form.showProductName && (
                      <div className="text-xs font-bold text-zinc-900 truncate max-w-full mt-0.5">
                        Cotton Kurti Set
                      </div>
                    )}
                    {previewSubParts.length > 0 && (
                      <div className="text-[11px] font-semibold text-zinc-500 truncate max-w-full">
                        {previewSubParts.join(" / ")}
                      </div>
                    )}

                    <div className="w-full my-2 px-1">
                      <svg
                        viewBox={`0 0 ${previewEncoded.totalWidth} ${form.barcodeHeightPx}`}
                        preserveAspectRatio="none"
                        style={{
                          width: "100%",
                          height: `${form.barcodeHeightPx}px`,
                          display: "block",
                          shapeRendering: "crispEdges",
                        }}
                      >
                        {previewEncoded.bars.map((bar, idx) => (
                          <rect
                            key={idx}
                            x={bar.x}
                            y={0}
                            width={bar.w}
                            height={form.barcodeHeightPx}
                            fill="#09090b"
                          />
                        ))}
                      </svg>
                    </div>

                    {form.showBarcodeDigits && (
                      <div className="text-xs font-mono font-bold tracking-[0.14em] text-zinc-900">
                        89012373
                      </div>
                    )}

                    {(form.showShortCode ||
                      form.showMrp ||
                      form.showDiscount ||
                      form.showSalePrice) && (
                      <div className="mt-1.5 flex flex-wrap items-center justify-center gap-2 text-xs">
                        {form.showShortCode && (
                          <span className="font-mono text-[11px] font-semibold text-zinc-500">
                            SC: 1101BG
                          </span>
                        )}
                        {form.showMrp && (
                          <span className="font-mono text-[11px] line-through text-zinc-400">
                            MRP ₹599
                          </span>
                        )}
                        {form.showDiscount && (
                          <span className="font-mono text-[10px] font-semibold text-emerald-700">
                            Save ₹100
                          </span>
                        )}
                        {form.showSalePrice && (
                          <span className="font-mono font-extrabold text-zinc-900">
                            ₹499.00
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Saved Layouts List */}
        <div className="rounded-xl border border-zinc-200 bg-white shadow-2xs overflow-hidden">
          <div className="border-b border-zinc-200 bg-zinc-50/70 px-5 py-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <LayoutTemplate className="h-4 w-4 text-[#107548]" />
              <h2 className="text-xs font-bold text-zinc-900 uppercase tracking-wider">
                Saved Barcode Layouts ({layouts.length})
              </h2>
            </div>
          </div>

          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-zinc-500">
              <RefreshCw className="h-4 w-4 animate-spin text-[#107548]" />
              <span>Loading saved layouts...</span>
            </div>
          ) : layouts.length === 0 ? (
            <div className="py-12 text-center text-xs text-zinc-500">
              No custom layouts saved yet. Use the form above to add your first barcode sticker layout.
            </div>
          ) : (
            <div className="divide-y divide-zinc-100">
              {layouts.map((layout) => {
                const enabledLabels = LAYOUT_FIELD_OPTIONS.filter(
                  (f) => layout[f.key]
                ).map((f) => f.label);

                return (
                  <div
                    key={layout.id}
                    className="px-5 py-4 flex flex-wrap items-center justify-between gap-4 hover:bg-zinc-50/60 transition-colors"
                  >
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-zinc-900">{layout.name}</span>
                        {layout.isDefault && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-[#107548]">
                            <Star className="h-2.5 w-2.5 fill-current" />
                            <span>Default</span>
                          </span>
                        )}
                        <span className="rounded bg-zinc-100 px-2 py-0.5 text-[10px] font-mono text-zinc-600">
                          {layout.stickerWidthMm}×{layout.stickerHeightMm}mm •{" "}
                          {layout.symbology.toUpperCase()}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {enabledLabels.map((lbl) => (
                          <span
                            key={lbl}
                            className="rounded border border-zinc-200 bg-white px-2 py-0.5 text-[10px] font-medium text-zinc-700"
                          >
                            {lbl}
                          </span>
                        ))}
                      </div>
                    </div>

                    {isEditable && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        {!layout.isDefault && (
                          <button
                            type="button"
                            onClick={() => void handleSetDefault(layout)}
                            className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                          >
                            Set Default
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleEditLayout(layout)}
                          className="rounded-lg border border-zinc-200 bg-white p-1.5 text-zinc-500 hover:text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                          title="Edit layout"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteLayout(layout)}
                          className="rounded-lg border border-zinc-200 bg-white p-1.5 text-zinc-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                          title="Delete layout"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
