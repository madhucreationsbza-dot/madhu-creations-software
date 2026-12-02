"use client";

import { useState, useRef } from "react";
import {
  X,
  UploadCloud,
  FileSpreadsheet,
  Download,
  AlertCircle,
  Loader2,
  Package,
  Layers,
  FileText,
  Sparkles,
  Percent,
} from "lucide-react";
import * as XLSX from "xlsx";
import {
  collection,
  doc,
  writeBatch,
  getDocs,
  addDoc,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { download100SampleProductsExcel } from "@/lib/sampleProductsData";

interface ParsedProduct {
  sku: string;
  name: string;
  category: string;
  hsnCode: string;
  discountable: boolean;
}

interface BulkUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onUploadSuccess: (importedCount: number) => void;
}

function parseDiscountableValue(val: unknown): boolean {
  if (typeof val === "boolean") return val;
  if (typeof val === "number") return val !== 0;
  const normalized = String(val ?? "").trim().toLowerCase();
  if (!normalized) return false;
  if (["yes", "true", "1", "y", "discountable"].includes(normalized)) return true;
  if (["no", "false", "0", "n", "not discountable", "non-discountable"].includes(normalized)) return false;
  return false;
}

export default function BulkUploadModal({
  isOpen,
  onClose,
  onUploadSuccess,
}: BulkUploadModalProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [parsedProducts, setParsedProducts] = useState<ParsedProduct[]>([]);
  const [parsingError, setParsingError] = useState<string | null>(null);
  const [isParsing, setIsParsing] = useState<boolean>(false);
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [uploadProgress, setUploadProgress] = useState<{
    current: number;
    total: number;
    stage: string;
  }>({
    current: 0,
    total: 0,
    stage: "",
  });
  const [isDownloadingSample, setIsDownloadingSample] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const handleDownloadSample = async () => {
    try {
      setIsDownloadingSample(true);
      await download100SampleProductsExcel();
    } catch (err) {
      console.error("Failed to download sample excel:", err);
    } finally {
      setIsDownloadingSample(false);
    }
  };

  const processFile = async (file: File) => {
    setParsingError(null);
    setIsParsing(true);
    setSelectedFile(file);

    try {
      const data = await file.arrayBuffer();
      const workbook = XLSX.read(data, { type: "array" });
      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) {
        throw new Error("No worksheets found in this Excel file.");
      }

      const worksheet = workbook.Sheets[firstSheetName];
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, {
        defval: "",
      });

      if (rawRows.length === 0) {
        throw new Error("The selected file is empty. Please ensure your file has data rows.");
      }

      const getVal = (row: Record<string, unknown>, keys: string[]): unknown => {
        const rowKeys = Object.keys(row);
        for (const targetKey of keys) {
          const matched = rowKeys.find(
            (k) => k.trim().toLowerCase() === targetKey.trim().toLowerCase()
          );
          if (matched && row[matched] !== undefined && row[matched] !== "") {
            return row[matched];
          }
        }
        return undefined;
      };

      const normalized: ParsedProduct[] = [];
      rawRows.forEach((row, index) => {
        const skuVal = getVal(row, ["SKU", "sku", "Item Code", "Code"]);
        const nameVal = getVal(row, [
          "Name",
          "Product Name",
          "Product Title",
          "Title",
          "name",
          "title",
          "product_title",
        ]);
        const catVal = getVal(row, ["Category", "Category Name", "category"]);
        const hsnVal = getVal(row, [
          "HSN Code",
          "HSN",
          "HSNCode",
          "hsn_code",
          "hsn",
        ]);
        const discountableVal = getVal(row, [
          "Discountable",
          "Discountable or Not",
          "Discountableornot",
          "Is Discountable",
          "discountable",
        ]);

        const sku = String(skuVal ?? "").trim();
        const name = String(nameVal ?? "").trim();
        const category = String(catVal ?? "").trim() || "General";
        const hsnCode = String(hsnVal ?? "").trim();
        const discountable = parseDiscountableValue(discountableVal);

        if (!sku && !name) return;

        normalized.push({
          sku: sku || `SKU-${Date.now().toString().slice(-6)}-${index + 1}`,
          name: name || sku,
          category,
          hsnCode,
          discountable,
        });
      });

      if (normalized.length === 0) {
        throw new Error(
          "No valid product rows could be extracted. Ensure columns include SKU, Name, Category, HSN Code, and Discountable."
        );
      }

      setParsedProducts(normalized);
    } catch (err: unknown) {
      console.error("Error parsing Excel:", err);
      const msg = err instanceof Error ? err.message : "Failed to read Excel file";
      setParsingError(msg);
      setParsedProducts([]);
    } finally {
      setIsParsing(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      processFile(file);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const file = e.dataTransfer.files?.[0];
    if (
      file &&
      (file.name.endsWith(".xlsx") || file.name.endsWith(".xls") || file.name.endsWith(".csv"))
    ) {
      processFile(file);
    } else if (file) {
      setParsingError("Please drop an Excel (.xlsx, .xls) or CSV file.");
    }
  };

  const handleBulkUpload = async () => {
    if (parsedProducts.length === 0 || isUploading) return;

    try {
      setIsUploading(true);
      setUploadProgress({
        current: 0,
        total: parsedProducts.length,
        stage: "Syncing categories...",
      });

      const catSnap = await getDocs(collection(db, "categories"));
      const categoryMap = new Map<string, string>();
      catSnap.forEach((docSnap) => {
        const data = docSnap.data();
        if (data.name) {
          categoryMap.set(String(data.name).toLowerCase().trim(), docSnap.id);
        }
      });

      const missingCategories = new Set<string>();
      parsedProducts.forEach((p) => {
        const catKey = p.category.toLowerCase().trim();
        if (catKey && !categoryMap.has(catKey)) {
          missingCategories.add(p.category.trim());
        }
      });

      const baseTimestamp = Date.now();
      const baseIso = new Date(baseTimestamp).toISOString();

      for (const newCatName of Array.from(missingCategories)) {
        try {
          const newDoc = await addDoc(collection(db, "categories"), {
            name: newCatName,
            status: "Active",
            createdAt: baseIso,
          });
          categoryMap.set(newCatName.toLowerCase().trim(), newDoc.id);
        } catch (e) {
          console.warn("Could not auto-add category:", newCatName, e);
        }
      }

      const BATCH_SIZE = 350;
      const total = parsedProducts.length;
      let uploadedSoFar = 0;

      for (let i = 0; i < total; i += BATCH_SIZE) {
        const chunk = parsedProducts.slice(i, i + BATCH_SIZE);
        const batch = writeBatch(db);

        chunk.forEach((item, idx) => {
          const prodRef = doc(collection(db, "products"));
          const matchedCatId = categoryMap.get(item.category.toLowerCase().trim()) || "";
          const itemIso = new Date(baseTimestamp + i + idx).toISOString();

          batch.set(prodRef, {
            sku: item.sku,
            name: item.name,
            title: item.name,
            categoryId: matchedCatId,
            categoryName: item.category,
            hsnCode: item.hsnCode,
            discountable: item.discountable,
            createdAt: itemIso,
            updatedAt: itemIso,
          });
        });

        setUploadProgress({
          current: Math.min(uploadedSoFar + chunk.length, total),
          total,
          stage: `Writing batch (${Math.floor(i / BATCH_SIZE) + 1} of ${Math.ceil(total / BATCH_SIZE)})...`,
        });

        await batch.commit();
        uploadedSoFar += chunk.length;
      }

      onUploadSuccess(parsedProducts.length);
      onClose();
    } catch (err: unknown) {
      console.error("Bulk upload failed:", err);
      const msg = err instanceof Error ? err.message : "Bulk upload failed";
      setParsingError(msg);
    } finally {
      setIsUploading(false);
    }
  };

  const uniqueCategories = new Set(parsedProducts.map((p) => p.category)).size;
  const discountableCount = parsedProducts.filter((p) => p.discountable).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-150">
      <div
        className="w-full max-w-4xl max-h-[92vh] flex flex-col bg-white rounded-2xl shadow-2xl border border-zinc-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-zinc-200 bg-linear-to-r from-zinc-50 via-white to-emerald-50/40 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-100/80 border border-emerald-200 flex items-center justify-center text-emerald-800 shadow-2xs">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-zinc-900 tracking-tight">
                  Bulk Upload Products
                </h2>
                <span className="rounded-full bg-emerald-100 border border-emerald-200 px-2 py-0.2 text-[10px] font-semibold text-emerald-800">
                  Excel & CSV
                </span>
              </div>
              <p className="text-xs text-zinc-500 mt-0.5">
                Import products with SKU, Name, Category, HSN Code, and Discountable status
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            disabled={isUploading}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 transition-colors cursor-pointer disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Sample Template Download Callout */}
          <div className="rounded-xl border border-emerald-200 bg-gradient-to-r from-emerald-50/90 via-emerald-50/50 to-teal-50/70 p-4.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-2xs">
            <div className="flex items-start gap-3.5">
              <div className="p-2.5 rounded-lg bg-emerald-600 text-white shadow-2xs shrink-0 mt-0.5">
                <Sparkles className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-xs font-bold text-emerald-950 flex items-center gap-1.5">
                  Sample Products Excel Template
                  <span className="rounded bg-emerald-200/80 text-emerald-900 px-1.5 py-0.2 text-[9px] font-mono font-semibold">
                    5 COLUMNS ONLY
                  </span>
                </h3>
                <p className="text-xs text-emerald-900/80 mt-1 leading-relaxed max-w-xl">
                  Download the dummy Excel template containing only{" "}
                  <strong>SKU, Name, Category, HSN Code, and Discountable</strong> (Yes/No).
                </p>
              </div>
            </div>

            <button
              onClick={handleDownloadSample}
              disabled={isDownloadingSample}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2.5 text-xs font-semibold shadow-xs transition-colors cursor-pointer disabled:opacity-50 shrink-0"
            >
              {isDownloadingSample ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Generating Excel...</span>
                </>
              ) : (
                <>
                  <Download className="h-3.5 w-3.5" />
                  <span>Download Dummy Excel</span>
                </>
              )}
            </button>
          </div>

          {/* File Upload Drag & Drop Area */}
          <div>
            <label className="block text-xs font-bold text-zinc-800 uppercase tracking-wider mb-2">
              Select or Drop Excel / CSV File
            </label>
            <div
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`relative border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-all ${
                selectedFile
                  ? "border-emerald-500 bg-emerald-50/30"
                  : "border-zinc-300 hover:border-emerald-500 bg-zinc-50/50 hover:bg-zinc-50"
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx, .xls, .csv"
                onChange={handleFileChange}
                className="hidden"
              />

              <div className="flex flex-col items-center justify-center gap-2.5">
                <div
                  className={`w-12 h-12 rounded-xl flex items-center justify-center transition-colors ${
                    selectedFile
                      ? "bg-emerald-100 text-emerald-700"
                      : "bg-zinc-100 text-zinc-500"
                  }`}
                >
                  <UploadCloud className="h-6 w-6" />
                </div>

                {selectedFile ? (
                  <div>
                    <div className="flex items-center justify-center gap-2">
                      <span className="text-xs font-bold text-zinc-900">
                        {selectedFile.name}
                      </span>
                      <span className="text-[11px] font-mono text-zinc-500">
                        ({(selectedFile.size / 1024).toFixed(1)} KB)
                      </span>
                    </div>
                    <p className="text-[11px] text-emerald-700 font-medium mt-1">
                      Click to choose a different file or drag and drop here
                    </p>
                  </div>
                ) : (
                  <div>
                    <p className="text-xs font-semibold text-zinc-800">
                      Click to choose Excel file or drag & drop here
                    </p>
                    <p className="text-[11px] text-zinc-500 mt-1">
                      Supports <span className="font-mono text-zinc-700">.xlsx</span>,{" "}
                      <span className="font-mono text-zinc-700">.xls</span>, and{" "}
                      <span className="font-mono text-zinc-700">.csv</span> files
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Parsing State */}
          {isParsing && (
            <div className="flex items-center justify-center gap-2.5 py-4 text-xs text-zinc-600 font-medium bg-zinc-50 rounded-lg border border-zinc-200">
              <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
              <span>Inspecting sheets and normalizing product columns...</span>
            </div>
          )}

          {/* Error Banner */}
          {parsingError && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3.5 flex items-start gap-2.5 text-xs text-red-800">
              <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Import Warning / Error</p>
                <p className="text-red-700 mt-0.5">{parsingError}</p>
              </div>
            </div>
          )}

          {/* Parsed Summary and Preview Table */}
          {parsedProducts.length > 0 && !isParsing && (
            <div className="space-y-4">
              {/* Summary Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-emerald-100 text-emerald-700">
                    <Package className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-[10px] uppercase font-bold text-zinc-400">
                      Products Detected
                    </p>
                    <p className="text-base font-bold text-zinc-900 font-mono">
                      {parsedProducts.length}{" "}
                      <span className="text-xs font-normal text-emerald-700">
                        valid items
                      </span>
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-blue-100 text-blue-700">
                    <Layers className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-[10px] uppercase font-bold text-zinc-400">
                      Categories
                    </p>
                    <p className="text-base font-bold text-zinc-900 font-mono">
                      {uniqueCategories}{" "}
                      <span className="text-xs font-normal text-zinc-500">groups</span>
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-amber-100 text-amber-700">
                    <Percent className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-[10px] uppercase font-bold text-zinc-400">
                      Discountable
                    </p>
                    <p className="text-base font-bold text-zinc-900 font-mono">
                      {discountableCount}{" "}
                      <span className="text-xs font-normal text-zinc-500">
                        Yes / {parsedProducts.length - discountableCount} No
                      </span>
                    </p>
                  </div>
                </div>
              </div>

              {/* Data Preview Table */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-bold text-zinc-800 uppercase tracking-wider flex items-center gap-1.5">
                    <FileText className="h-3.5 w-3.5 text-zinc-500" />
                    <span>
                      Catalog Preview (First 8 of {parsedProducts.length} items)
                    </span>
                  </label>
                  <span className="text-[11px] text-zinc-500">
                    Click upload to import all {parsedProducts.length} items
                  </span>
                </div>

                <div className="border border-zinc-200 rounded-xl overflow-hidden shadow-2xs max-h-56 overflow-y-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-zinc-100/80 border-b border-zinc-200 text-[11px] font-semibold text-zinc-600">
                        <th className="py-2 px-3">#</th>
                        <th className="py-2 px-3 font-mono">SKU</th>
                        <th className="py-2 px-3">Name</th>
                        <th className="py-2 px-3">Category</th>
                        <th className="py-2 px-3 font-mono">HSN Code</th>
                        <th className="py-2 px-3 text-center">Discountable</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-200">
                      {parsedProducts.slice(0, 8).map((p, idx) => (
                        <tr key={idx} className="hover:bg-zinc-50 transition-colors">
                          <td className="py-2 px-3 text-zinc-400 font-mono text-[11px]">
                            {idx + 1}
                          </td>
                          <td className="py-2 px-3 font-mono text-[11px] text-emerald-700 font-semibold">
                            {p.sku}
                          </td>
                          <td
                            className="py-2 px-3 font-medium text-zinc-900 max-w-[260px] truncate"
                            title={p.name}
                          >
                            {p.name}
                          </td>
                          <td className="py-2 px-3 text-zinc-600">{p.category}</td>
                          <td className="py-2 px-3 font-mono text-[11px] text-zinc-700">
                            {p.hsnCode || "—"}
                          </td>
                          <td className="py-2 px-3 text-center">
                            <span
                              className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                p.discountable
                                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                  : "bg-zinc-100 text-zinc-600 border border-zinc-200"
                              }`}
                            >
                              {p.discountable ? "Yes" : "No"}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* Progress Bar during Firestore batch upload */}
          {isUploading && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-emerald-900 flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin text-emerald-700" />
                  {uploadProgress.stage}
                </span>
                <span className="font-mono font-bold text-emerald-800">
                  {uploadProgress.current} / {uploadProgress.total} Products
                </span>
              </div>
              <div className="w-full bg-emerald-200/70 h-2.5 rounded-full overflow-hidden">
                <div
                  className="bg-emerald-600 h-full transition-all duration-300 rounded-full"
                  style={{
                    width: `${
                      uploadProgress.total > 0
                        ? (uploadProgress.current / uploadProgress.total) * 100
                        : 0
                    }%`,
                  }}
                />
              </div>
              <p className="text-[11px] text-emerald-700">
                Please wait while products and category relationships are written to Firestore in optimized batches...
              </p>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-3.5 border-t border-zinc-200 bg-zinc-50 flex items-center justify-between">
          <button
            type="button"
            onClick={onClose}
            disabled={isUploading}
            className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 transition-colors cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>

          <div className="flex items-center gap-3">
            {parsedProducts.length > 0 && (
              <span className="text-xs text-zinc-600 font-mono hidden sm:inline">
                Ready: <strong>{parsedProducts.length} products</strong>
              </span>
            )}
            <button
              type="button"
              onClick={handleBulkUpload}
              disabled={parsedProducts.length === 0 || isUploading || isParsing}
              className="inline-flex items-center gap-2 rounded-lg bg-[#107548] hover:bg-[#0e633d] text-white px-5 py-2 text-xs font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {isUploading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>
                    Uploading {uploadProgress.current}/{uploadProgress.total}...
                  </span>
                </>
              ) : (
                <>
                  <UploadCloud className="h-4 w-4" />
                  <span>
                    Upload {parsedProducts.length > 0 ? `${parsedProducts.length} Items` : "Items"}{" "}
                    to Database
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
