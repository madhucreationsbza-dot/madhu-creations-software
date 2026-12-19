"use client";

import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  updateDoc,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/components/AuthContext";
import Toast, { type ToastMessage } from "@/components/Toast";
import SearchableDropdown from "@/components/SearchableDropdown";
import { encodeBarcode, type BarcodeSymbology } from "@/lib/barcodeEncoder";
import {
  DEFAULT_BARCODE_LAYOUT,
  STATIC_DEFAULT_LAYOUTS,
  getBusinessInitials,
  loadAllBarcodeLayouts,
  saveDefaultBarcodeLayoutId,
  type BarcodeLayoutConfig,
} from "@/lib/barcodeLayouts";
import { DEFAULT_STORE_SETTINGS, getStoreSettings } from "@/lib/storeSettings";
import {
  ArrowLeft,
  Check,
  Edit3,
  LayoutTemplate,
  Lock,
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

  const [staticLayouts, setStaticLayouts] = useState<BarcodeLayoutConfig[]>(STATIC_DEFAULT_LAYOUTS);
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
      const res = await loadAllBarcodeLayouts();
      setStaticLayouts(res.staticLayouts);
      setLayouts(res.customLayouts);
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
        const res = await loadAllBarcodeLayouts();
        if (!cancelled) {
          setStaticLayouts(res.staticLayouts);
          setLayouts(res.customLayouts);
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

  const staticPreviewBarcodes = useMemo(
    () => ({
      default: encodeBarcode("11508695", "code128"),
      size: encodeBarcode("11507018", "code128"),
      offer: encodeBarcode("11509539", "code128"),
    }),
    []
  );

  const storeInitials = useMemo(
    () => getBusinessInitials(businessName),
    [businessName]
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
        if (form.isDefault) {
          await saveDefaultBarcodeLayoutId(editingId);
        }
        setToast({ type: "success", message: `Layout "${trimmedName}" updated!` });
      } else {
        const createdRef = await addDoc(collection(db, "barcode_layouts"), {
          ...payload,
          createdAt: nowIso,
        });
        if (form.isDefault) {
          await saveDefaultBarcodeLayoutId(createdRef.id);
        }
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
      await saveDefaultBarcodeLayoutId(layout.id);
      await Promise.all(
        layouts.map((l) =>
          updateDoc(doc(db, "barcode_layouts", l.id), {
            isDefault: l.id === layout.id,
          })
        )
      );
      setStaticLayouts((prev) =>
        prev.map((l) => ({ ...l, isDefault: l.id === layout.id }))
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
    <div className="flex-1 flex flex-col min-h-0 md:h-full md:overflow-y-auto bg-[#f3f5f8] text-[#0f172a] font-sans select-none">
      <Toast toast={toast} onClose={() => setToast(null)} />

      {/* Header */}
      <div className="border-b border-[#96410f] bg-[#b85418] text-white px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            href="/products/barcode"
            className="flex h-8 w-8 items-center justify-center rounded-[3px] border border-[#cbd5e1] bg-white text-[#b85418] hover:bg-white hover:text-[#b85418] transition-colors cursor-pointer"
            title="Back to Barcode Generator"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2 text-xs text-white/85">
              <Link href="/products/barcode" className="hover:underline">
                Barcode Generator
              </Link>
              <span className="text-[#88a7cb]">/</span>
              <span className="font-medium text-white">Barcode Layouts</span>
            </div>
            <h1 className="text-base font-medium text-white tracking-tight">
              Barcode Sticker Layouts
            </h1>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadLayouts()}
          className="flex items-center gap-1.5 rounded-[3px] border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs font-medium text-[#0f172a] hover:bg-[#f1f5f9] cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 text-[#456891] ${loading ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="p-3 sm:p-6 w-full space-y-6">
        {/* Add / Edit Layout Form + Live Preview */}
        {isEditable && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={handleSaveLayout}
              className="lg:col-span-7 rounded-[3px] border border-[#cbd5e1] bg-white shadow-xs overflow-hidden"
            >
              <div className="flex items-center justify-between border-b border-[#cbd5e1] bg-[#83c7ed] text-[#0f172a] px-5 py-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 items-center justify-center rounded bg-white/85 text-[#0e6b4c] border border-[#99d8b5]">
                    {editingId ? <Edit3 className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                  </div>
                  <div>
                    <h2 className="text-sm font-medium text-[#0f172a]">
                      {editingId ? "Edit Barcode Layout" : "Add Barcode Layout"}
                    </h2>
                    <p className="text-[11px] text-[#475569]">
                      Name your layout and choose which fields appear on the sticker
                    </p>
                  </div>
                </div>
                {editingId && (
                  <button
                    type="button"
                    onClick={resetForm}
                    className="rounded-[3px] border border-[#cbd5e1] bg-white px-2.5 py-1 text-xs font-medium text-[#334155] hover:bg-[#eef7fc] cursor-pointer"
                  >
                    Cancel Edit
                  </button>
                )}
              </div>

              <div className="p-5 space-y-5">
                {/* Layout Name */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#991b1b]">
                    Name of the Layout <span className="text-[#8b1e2b]">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Standard Garment Sticker, Shortcode + Price Only"
                    value={form.name}
                    onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                    className="w-full rounded border border-[#cbd5e1] bg-white px-3 py-2 text-sm text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden focus:ring-1 focus:ring-[#0284c7]"
                    required
                  />
                </div>

                {/* Fields to Print */}
                <div className="space-y-2">
                  <label className="block text-xs font-medium text-[#991b1b]">
                    Select Values to Print on Barcode Sticker
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                    {LAYOUT_FIELD_OPTIONS.map((opt) => {
                      const checked = form[opt.key];
                      return (
                        <label
                          key={opt.key}
                          className={`flex items-start gap-2 rounded border px-2.5 py-2 cursor-pointer transition-colors ${
                            checked
                              ? "border-[#99d8b5] bg-[#ddf7ec]"
                              : "border-[#cbd5e1] bg-[#f4f5f7] hover:bg-[#eef7fc]"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => handleToggle(opt.key)}
                            className="mt-0.5 h-3.5 w-3.5 rounded border-[#9fb9d4] accent-[#2e6f52] cursor-pointer"
                          />
                          <div className="min-w-0">
                            <div className="font-medium text-[#0f172a] truncate">{opt.label}</div>
                            <div className="text-[10px] text-[#475569] font-mono truncate">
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
                    <label className="block text-[11px] font-medium text-[#991b1b] mb-1">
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
                    <label className="block text-[11px] font-medium text-[#991b1b] mb-1">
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
                      className="w-full rounded border border-[#cbd5e1] bg-white px-2.5 py-1.5 text-xs font-mono text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#991b1b] mb-1">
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
                      className="w-full rounded border border-[#cbd5e1] bg-white px-2.5 py-1.5 text-xs font-mono text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#991b1b] mb-1">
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
                      className="w-full rounded border border-[#cbd5e1] bg-white px-2.5 py-1.5 text-xs font-mono text-[#0f172a] focus:border-[#0284c7] focus:outline-hidden"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-[#dbe6f0] pt-4">
                  <label className="flex items-center gap-2 text-xs font-medium text-[#991b1b] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.isDefault}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, isDefault: e.target.checked }))
                      }
                      className="h-3.5 w-3.5 rounded border-[#9fb9d4] accent-[#2e6f52] cursor-pointer"
                    />
                    <span>Set as default layout for purchases</span>
                  </label>

                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 rounded-[3px] border border-[#14532d] bg-[#15803d] hover:bg-[#166534] px-4 py-2 text-xs font-medium text-white shadow-xs disabled:opacity-50 cursor-pointer"
                  >
                    {saving ? (
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Check className="h-3.5 w-3.5" />
                    )}
                    <span>{editingId ? "Update Layout" : "Save Layout"}</span>
                  </button>
                </div>
              </div>
            </form>

            {/* Live Preview Card */}
            <div className="lg:col-span-5 rounded-[3px] border border-[#cbd5e1] bg-white shadow-xs overflow-hidden flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between border-b border-[#cbd5e1] bg-[#83c7ed] text-[#0f172a] px-5 py-3">
                  <div>
                    <h3 className="text-xs font-medium text-[#0f172a]">Layout Sticker Preview</h3>
                    <p className="text-[11px] text-[#475569]">
                      {form.stickerWidthMm} × {form.stickerHeightMm} mm •{" "}
                      {form.symbology.toUpperCase()}
                    </p>
                  </div>
                  <span className="rounded bg-white/85 border border-[#cbd5e1] px-2 py-0.5 text-[10px] font-mono font-medium text-[#b85418]">
                    LIVE PREVIEW
                  </span>
                </div>

                <div className="p-5">
                  <div className="flex items-center justify-center py-8 px-4 bg-[#f4f5f7] rounded-[3px] border border-[#cbd5e1]">
                    <div className="w-72 rounded-[3px] bg-white px-5 py-4 flex flex-col items-center justify-center text-center shadow-sm border border-dashed border-zinc-400">
                      {form.showBusinessName && (
                        <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-900 truncate max-w-full">
                          {businessName}
                        </div>
                      )}
                      {form.showProductName && (
                        <div className="text-xs font-medium text-zinc-900 truncate max-w-full mt-0.5">
                          Cotton Kurti Set
                        </div>
                      )}
                      {previewSubParts.length > 0 && (
                        <div className="text-[11px] font-medium text-zinc-700 truncate max-w-full">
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
                        <div className="text-xs font-mono font-medium tracking-[0.14em] text-zinc-900">
                          89012373
                        </div>
                      )}

                      {(form.showShortCode ||
                        form.showMrp ||
                        form.showDiscount ||
                        form.showSalePrice) && (
                        <div className="mt-1.5 flex flex-wrap items-center justify-center gap-2 text-xs">
                          {form.showShortCode && (
                            <span className="font-mono text-[11px] font-medium text-zinc-700">
                              SC: 1101BG
                            </span>
                          )}
                          {form.showMrp && (
                            <span className="font-mono text-[11px] line-through text-zinc-500">
                              MRP ₹599
                            </span>
                          )}
                          {form.showDiscount && (
                            <span className="font-mono text-[10px] font-medium text-zinc-800">
                              Save ₹100
                            </span>
                          )}
                          {form.showSalePrice && (
                            <span className="font-mono font-medium text-zinc-900">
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
          </div>
        )}

        {/* Default Static Layouts */}
        <div className="rounded-[3px] border border-[#cbd5e1] bg-white shadow-xs overflow-hidden">
          <div className="border-b border-[#cbd5e1] bg-[#83c7ed] text-[#0f172a] px-5 py-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Lock className="h-4 w-4 text-[#0f172a]" />
              <h2 className="text-xs font-medium text-[#0f172a] uppercase tracking-wider">
                Default Static Layouts ({staticLayouts.length})
              </h2>
            </div>
            <span className="text-[11px] text-[#475569]">
              Built-in fixed sticker templates available in Purchases
            </span>
          </div>

          <div className="p-5 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {staticLayouts.map((layout) => (
              <div
                key={layout.id}
                className={`rounded-[3px] border p-4 flex flex-col justify-between gap-4 transition-colors ${
                  layout.isDefault
                    ? "border-[#99d8b5] bg-[#ddf7ec]"
                    : "border-[#cbd5e1] bg-[#f4f5f7]"
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-sm font-medium text-[#0f172a]">{layout.name}</span>
                        <span className="rounded bg-[#eef7fc] border border-[#cbd5e1] px-1.5 py-0.5 text-[9px] font-medium uppercase text-[#b85418]">
                          Static
                        </span>
                        {layout.isDefault && (
                          <span className="inline-flex items-center gap-1 rounded bg-[#ddf7ec] border border-[#99d8b5] px-2 py-0.5 text-[10px] font-medium text-[#0e6b4c]">
                            <Star className="h-2.5 w-2.5 fill-current" />
                            <span>Default</span>
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] font-mono text-[#475569] mt-0.5">
                        {layout.stickerWidthMm}×{layout.stickerHeightMm}mm •{" "}
                        {layout.symbology.toUpperCase()}
                      </div>
                    </div>

                    {isEditable && !layout.isDefault && (
                      <button
                        type="button"
                        onClick={() => void handleSetDefault(layout)}
                        className="rounded border border-[#cbd5e1] bg-[#eef7fc] px-2.5 py-1 text-[11px] font-medium text-[#b85418] hover:bg-[#eef7fc] cursor-pointer shrink-0"
                      >
                        Set Default
                      </button>
                    )}
                  </div>

                  {/* Default / Size / Offer Layout Realistic Sticker Preview */}
                  {(layout.templateStyle === "default" ||
                    layout.templateStyle === "size" ||
                    layout.templateStyle === "offer") && (
                    <div className="rounded-[3px] border border-zinc-300 bg-white px-2.5 py-2 shadow-2xs text-zinc-950 font-sans">
                      {/* Row 1: ITEM + MC */}
                      <div className="flex items-center justify-between text-[11px] font-medium leading-tight">
                        <span className="truncate">
                          {layout.templateStyle === "default"
                            ? "ITEM: BRAS"
                            : layout.templateStyle === "size"
                            ? "ITEM: LEGGING"
                            : "ITEM: NIGHTY"}
                        </span>
                        <span className="shrink-0 pl-2">{storeInitials}</span>
                      </div>

                      {/* Row 2 / Row 3 for Default Layout */}
                      {layout.templateStyle === "default" && (
                        <div className="mt-0.5 space-y-0.5 text-[9px] font-medium leading-tight text-zinc-900">
                          <div className="grid grid-cols-2 gap-2">
                            <div className="flex items-center gap-3">
                              <span className="w-11 shrink-0">SIZE:</span>
                              <span>36</span>
                            </div>
                            <div className="flex items-center gap-3">
                              <span className="w-12 shrink-0">COLOUR:</span>
                              <span>WHITE</span>
                            </div>
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="w-11 shrink-0">DESIGN:</span>
                            <span>LORA</span>
                          </div>
                        </div>
                      )}

                      {/* Row 2 (Size Layout only): SIZE + DESIGN + C */}
                      {layout.templateStyle === "size" && (
                        <div className="mt-0.5 grid grid-cols-3 items-center text-[8.5px] font-medium leading-tight text-zinc-900">
                          <span className="truncate text-left">SIZE: XXX LARGE</span>
                          <span className="truncate text-center">DESIGN: ANKLE</span>
                          <span className="truncate text-right">C: 22</span>
                        </div>
                      )}

                      {/* Barcode + Digits */}
                      <div className="mt-1.5 px-0.5">
                        {(() => {
                          const encoded =
                            layout.templateStyle === "default"
                              ? staticPreviewBarcodes.default
                              : layout.templateStyle === "size"
                              ? staticPreviewBarcodes.size
                              : staticPreviewBarcodes.offer;
                          return (
                            <svg
                              viewBox={`0 0 ${encoded.totalWidth} 32`}
                              preserveAspectRatio="none"
                              style={{
                                width: "100%",
                                height: layout.templateStyle === "offer" ? "36px" : "32px",
                                display: "block",
                                shapeRendering: "crispEdges",
                              }}
                            >
                              {encoded.bars.map((bar, idx) => (
                                <rect
                                  key={idx}
                                  x={bar.x}
                                  y={0}
                                  width={bar.w}
                                  height={32}
                                  fill="#09090b"
                                />
                              ))}
                            </svg>
                          );
                        })()}
                        <div className="text-center text-[11px] font-medium tracking-[0.14em] mt-0.5 leading-none">
                          {layout.templateStyle === "default"
                            ? "11508695"
                            : layout.templateStyle === "size"
                            ? "11507018"
                            : "11509539"}
                        </div>
                      </div>

                      {/* Bottom Price Section */}
                      {layout.templateStyle === "default" ? (
                        <div className="mt-2 flex items-baseline justify-center gap-3">
                          <span className="text-[11px] font-medium">MRP:</span>
                          <span className="text-base font-medium leading-none">230</span>
                        </div>
                      ) : (
                        <div className="mt-1.5 flex justify-center">
                          <div className="inline-grid grid-cols-[auto_auto] items-center gap-x-2.5 gap-y-1">
                            <span className="text-right text-[10px] font-medium leading-none">MRP:</span>
                            <div className="relative flex h-7 min-w-[68px] items-center justify-center border-[1.5px] border-zinc-900 px-3 text-[13px] font-medium">
                              <span className="leading-none">{layout.templateStyle === "size" ? "524" : "450"}</span>
                              <svg
                                viewBox="0 0 100 100"
                                preserveAspectRatio="none"
                                className="pointer-events-none absolute inset-0 h-full w-full"
                              >
                                <line
                                  x1="0"
                                  y1="0"
                                  x2="100"
                                  y2="100"
                                  stroke="#09090b"
                                  strokeWidth="4.5"
                                />
                              </svg>
                            </div>
                            <span className="text-right text-[10px] font-medium tracking-tight leading-none">
                              {layout.templateStyle === "size" ? "OFFER PRICE" : "OFFER PRICE:"}
                            </span>
                            <span className="min-w-[68px] text-center text-base font-medium leading-none">
                              {layout.templateStyle === "size" ? "300" : "350"}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap gap-1">
                    {(layout.templateStyle === "default"
                      ? ["Item Name", "Store Code", "Size", "Colour", "Design", "MRP"]
                      : layout.templateStyle === "size"
                      ? [
                          "Item Name",
                          "Store Code",
                          "Size",
                          "Design",
                          "Color (C:)",
                          "MRP (Slashed Box)",
                          "Offer Price",
                        ]
                      : ["Item Name", "Store Code", "MRP (Slashed Box)", "Offer Price"]
                    ).map((tag) => (
                      <span
                        key={tag}
                        className="rounded border border-[#cbd5e1] bg-white px-1.5 py-0.5 text-[9.5px] font-medium text-[#355170]"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Saved Layouts List */}
        <div className="rounded-[3px] border border-[#cbd5e1] bg-white shadow-xs overflow-hidden">
          <div className="border-b border-[#cbd5e1] bg-[#83c7ed] text-[#0f172a] px-5 py-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <LayoutTemplate className="h-4 w-4 text-[#0f172a]" />
              <h2 className="text-xs font-medium text-[#0f172a] uppercase tracking-wider">
                Saved Barcode Layouts ({layouts.length})
              </h2>
            </div>
          </div>

          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-[#475569]">
              <RefreshCw className="h-4 w-4 animate-spin text-[#2e6f52]" />
              <span>Loading saved layouts...</span>
            </div>
          ) : layouts.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#475569]">
              No custom layouts saved yet. Use the form above to add your first barcode sticker layout.
            </div>
          ) : (
            <div className="divide-y divide-[#dbe6f0]">
              {layouts.map((layout, idx) => {
                const enabledLabels = LAYOUT_FIELD_OPTIONS.filter(
                  (f) => layout[f.key]
                ).map((f) => f.label);

                return (
                  <div
                    key={layout.id}
                    className={`px-5 py-4 flex flex-wrap items-center justify-between gap-4 ${idx % 2 === 0 ? "bg-white" : "bg-[#f7fbfe]"} hover:bg-[#eef7fc] transition-colors`}
                  >
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-medium text-[#0f172a]">{layout.name}</span>
                        {layout.isDefault && (
                          <span className="inline-flex items-center gap-1 rounded bg-[#ddf7ec] border border-[#99d8b5] px-2 py-0.5 text-[10px] font-medium text-[#0e6b4c]">
                            <Star className="h-2.5 w-2.5 fill-current" />
                            <span>Default</span>
                          </span>
                        )}
                        <span className="rounded border border-[#cbd5e1] bg-[#eef7fc] px-2 py-0.5 text-[10px] font-mono text-[#b85418]">
                          {layout.stickerWidthMm}×{layout.stickerHeightMm}mm •{" "}
                          {layout.symbology.toUpperCase()}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {enabledLabels.map((lbl) => (
                          <span
                            key={lbl}
                            className="rounded border border-[#cbd5e1] bg-white px-2 py-0.5 text-[10px] font-medium text-[#355170]"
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
                            className="rounded border border-[#cbd5e1] bg-[#eef7fc] px-2.5 py-1.5 text-[11px] font-medium text-[#b85418] hover:bg-[#eef7fc] cursor-pointer"
                          >
                            Set Default
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleEditLayout(layout)}
                          className="rounded border border-[#99d8b5] bg-[#ddf7ec] p-1.5 text-[#0e6b4c] hover:bg-[#ddf7ec] cursor-pointer"
                          title="Edit layout"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteLayout(layout)}
                          className="rounded border border-[#e2b4b4] bg-[#f6dfe1] p-1.5 text-[#8b1e2b] hover:bg-[#f6dfe1] cursor-pointer"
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
